"""Publish a verified binary snapshot and two npm packages as a GitHub release."""
from __future__ import annotations

import argparse
import base64
import gzip
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import tarfile

from generate_packages import generate, read

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / "release.json"
ARCHIVE = "characters.tar.gz"
TAG_PREFIX = "v"
PACKAGE_NAMES = ("data", "models")


def run(*args, cwd=ROOT, capture=False):
    result = subprocess.run(args, cwd=cwd, check=True, text=True,
                            stdout=subprocess.PIPE if capture else None,
                            shell=False)
    return result.stdout.strip() if capture else None


NPM = "npm.cmd" if os.name == "nt" else "npm"


def npm(*args, **kwargs):
    return run(NPM, *args, **kwargs)


def write(path, value):
    path.write_text(json.dumps(value, indent=2, sort_keys=True, ensure_ascii=False) + "\n",
                    encoding="utf-8", newline="\n")


def digest(path, algorithm="sha256"):
    hasher = hashlib.new(algorithm)
    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            hasher.update(chunk)
    return hasher


def inventory(stage, manifest):
    expected = {}
    for entry in manifest["files"]:
        path = PurePosixPath(entry["path"])
        if path.is_absolute() or ".." in path.parts or path.as_posix() != entry["path"]:
            raise ValueError(f"Invalid asset path: {path}")
        if path.as_posix() in expected:
            raise ValueError(f"Duplicate asset path: {path}")
        expected[path.as_posix()] = entry["bytes"]
    actual = {p.relative_to(stage).as_posix(): p for p in stage.rglob("*") if p.is_file()}
    if expected.keys() != actual.keys():
        raise ValueError(f"Snapshot inventory mismatch: missing {sorted(expected.keys() - actual.keys())[:5]}, extra {sorted(actual.keys() - expected.keys())[:5]}")
    for path, file in actual.items():
        if file.stat().st_size != expected[path] or file.is_symlink():
            raise ValueError(f"Invalid asset size or symlink: {path}")
    if not any(path.startswith("characters/") for path in actual):
        raise ValueError("No character assets")
    return actual


def snapshot_id(files, manifest, packaging_fingerprint):
    h = hashlib.sha256()
    # Ignore build provenance and viewer metadata, but include all exported data and binary bytes.
    metadata = {key: manifest[key] for key in ("species", "shared", "data")}
    if "sea_level" in manifest:
        metadata["sea_level"] = manifest["sea_level"]
    h.update(json.dumps(metadata,
                        sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode())
    h.update(packaging_fingerprint.encode())
    for name in sorted(files):
        h.update(name.encode() + b"\0" + digest(files[name]).digest())
    return h.hexdigest()


def archive_files(files, output):
    with output.open("wb") as target, gzip.GzipFile(filename="", fileobj=target, mtime=0, compresslevel=6) as compressed:
        with tarfile.open(fileobj=compressed, mode="w|", format=tarfile.PAX_FORMAT) as tar:
            for name in sorted(files):
                if not name.startswith("characters/"):
                    continue
                path = files[name]
                info = tarfile.TarInfo(name)
                info.size = path.stat().st_size
                info.mode = 0o644
                with path.open("rb") as source:
                    tar.addfile(info, source)


def download_release(tag, pattern, directory):
    directory.mkdir(parents=True, exist_ok=True)
    run("gh", "release", "download", tag, "--pattern", pattern, "--dir", str(directory), "--clobber")


def validate_archive(path, record):
    if digest(path).hexdigest() != record["sha256"]:
        raise ValueError("Released binary archive failed verification")


class ArchiveUnavailable(RuntimeError):
    """Published character archive could not be downloaded or verified."""


def data_path(root, relative):
    path = root / relative
    if path.is_symlink() or not path.resolve().is_relative_to(root.resolve()) or path.resolve() == root.resolve():
        raise ValueError(f"Invalid dataset path: {relative}")
    return path


def restore(work):
    state = read(STATE)
    manifest = read(ROOT / "manifest.json")
    staged = work / "staged-assets"
    shutil.rmtree(staged, ignore_errors=True)
    staged.mkdir(parents=True)
    for relative in manifest["data"].values():
        target = data_path(staged, relative)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(data_path(ROOT / "assets", relative), target)
    archive = work / ARCHIVE
    try:
        download_release(state["tag"], ARCHIVE, work)
        validate_archive(archive, state["archive"])
        with tarfile.open(archive, "r:gz") as tar:
            for member in tar:
                if not member.isfile() or not member.name.startswith("characters/"):
                    raise ValueError(f"Unexpected archive member: {member.name}")
                tar.extract(member, staged, filter="data")
    except (subprocess.CalledProcessError, FileNotFoundError, ValueError, tarfile.TarError,
            gzip.BadGzipFile, EOFError) as exc:
        shutil.rmtree(staged, ignore_errors=True)
        archive.unlink(missing_ok=True)
        raise ArchiveUnavailable(str(exc)) from exc
    inventory(staged, manifest)
    shutil.copyfile(ROOT / "manifest.json", work / "export-manifest.json")


def build_packages(stage, manifest_path, output, version, archive):
    npm("ci", "--ignore-scripts", "--no-audit", "--no-fund")
    manifest = read(manifest_path)
    tsc = ROOT / "node_modules/typescript/bin/tsc"
    for name in PACKAGE_NAMES:
        source = ROOT / "packages" / name
        shutil.rmtree(source / "dist", ignore_errors=True)
        run("node", str(tsc), "-p", str(source / "tsconfig.json"))
        package = output / name
        package.mkdir()
        if name == "data":
            # Keep const enums in source and runtime enums in the package declarations
            # for isolatedModules consumers.
            for declaration in (source / "dist").glob("*.d.ts"):
                declaration.write_text(declaration.read_text(encoding="utf-8").replace("const enum ", "enum "),
                                       encoding="utf-8", newline="\n")
            shutil.copyfile(source / "zones.json", package / "zones.json")
            for key, path in manifest["data"].items():
                destination = package / path
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(stage / path, destination)
            for declaration in source.rglob("*.json.d.ts"):
                destination = package / declaration.relative_to(source)
                destination.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(declaration, destination)
        shutil.copytree(source / "dist", package / "dist")
        metadata = read(source / "package.json")
        metadata["version"] = version
        write(package / "package.json", metadata)
        if name == "models":
            (package / "characters.sha256").write_text(archive["sha256"] + "\n", encoding="ascii", newline="\n")
        npm("pack", "--ignore-scripts", "--pack-destination", str(output), cwd=package)
    packages = {}
    for name in PACKAGE_NAMES:
        path = output / f"evrima-assets-{name}-{version}.tgz"
        packages[name] = {"file": path.name, "integrity": "sha512-" + base64.b64encode(digest(path, "sha512").digest()).decode()}
    return packages


def public_keys(root, manifest):
    keys = set()
    for collection in ("characters", "mutations", "migration", "patrol", "sanctuaries"):
        entries = read(root / manifest["data"][collection])
        if not isinstance(entries, dict):
            raise ValueError(f"Expected named entries in {collection}")
        keys.update((collection, key) for key in entries)
    keys.update(("models", entry["id"]) for entry in manifest["species"])
    keys.update(("animationBanks", key) for key in manifest["shared"]["animationBanks"])
    return keys


def tagged_version(tag, state):
    if not re.fullmatch(r"v(?:0|[1-9][0-9]*)(?:[.](?:0|[1-9][0-9]*)){2}", tag):
        raise ValueError("Expected a stable vMAJOR.MINOR.PATCH tag")
    version = tag[1:]
    if state and tuple(map(int, version.split("."))) <= tuple(map(int, state["version"].split("."))):
        raise ValueError("Tag must advance the published version")
    return version


def next_version(state, stage, manifest):
    before = public_keys(ROOT / "assets", read(ROOT / "manifest.json"))
    after = public_keys(stage, manifest)
    major, minor, patch = map(int, state["version"].split("."))
    if before - after:
        major, minor, patch = major + 1, 0, 0
    elif after - before:
        minor, patch = minor + 1, 0
    else:
        patch += 1
    while version_taken(f"{major}.{minor}.{patch}"):
        patch += 1
    return f"{major}.{minor}.{patch}"


def remote_tag(tag):
    ref = f"refs/tags/{tag}"
    refs = run("git", "ls-remote", "--tags", "origin", ref, ref + "^{}", capture=True)
    commits = {name: sha for sha, name in (line.split() for line in refs.splitlines())}
    return commits.get(ref + "^{}", commits.get(ref))


def check_source():
    state = read(STATE) if STATE.exists() else None
    if os.environ["GITHUB_EVENT_NAME"] == "push":
        tag = os.environ["GITHUB_REF_NAME"]
        tagged_version(tag, state)
        if remote_tag(tag) != run("git", "rev-parse", "HEAD", capture=True):
            raise ValueError("Push a release tag at the current main commit")
        return True
    if not state:
        return False
    # Only the workflow's snapshot commit may follow the published source.
    parent = state.get("snapshot_parent", state["target"])
    head = run("git", "log", "-1", "--format=%P%n%ce%n%s", capture=True).splitlines()
    subject = ("chore(assets): record unchanged upstream snapshot" if "snapshot_parent" in state
               else "chore(assets): record coordinated release")
    return head == [parent, "41898282+github-actions[bot]@users.noreply.github.com", subject]


def version_taken(version):
    return bool(run("git", "ls-remote", "--tags", "origin", f"refs/tags/{TAG_PREFIX}{version}", capture=True)) or any(
        registry_integrity(f"@evrima-assets/{name}@{version}") is not None for name in PACKAGE_NAMES)


def prepare(work, repo, target):
    stage, manifest_path = work / "staged-assets", work / "export-manifest.json"
    manifest = read(manifest_path)
    files = inventory(stage, manifest)
    packaging = os.environ["EVRIMA_PACKAGING_FINGERPRINT"]
    snapshot = snapshot_id(files, manifest, packaging)
    state = read(STATE) if STATE.exists() else None
    requested = os.environ.get("RELEASE_TAG")
    unchanged = False
    if state and not requested:
        old_fingerprint = state.get("snapshot_fingerprint", state["packaging_fingerprint"])
        if snapshot_id(files, manifest, old_fingerprint) == state["snapshot"]:
            unchanged = state["packaging_fingerprint"] == packaging
            if not unchanged:
                # A tooling change is not a new release if the actual published bytes are identical.
                check = work / "release-check"
                shutil.rmtree(check, ignore_errors=True)
                check.mkdir()
                try:
                    archive_files(files, check / ARCHIVE)
                    if digest(check / ARCHIVE).hexdigest() == state["archive"]["sha256"]:
                        unchanged = build_packages(stage, manifest_path, check, state["version"], state["archive"]) == state["packages"]
                finally:
                    shutil.rmtree(check, ignore_errors=True)
                if unchanged:
                    # Preserve the snapshot marker on the immutable GitHub release.
                    state["snapshot_fingerprint"] = old_fingerprint
                    state["packaging_fingerprint"] = packaging
                    write(STATE, state)
    if unchanged:
        print("Snapshot already published.")
        # Identical asset bytes may accompany a new upstream build. Record the
        # new provenance without allocating another package version or tag.
        state["snapshot_parent"] = target
        write(STATE, state)
        shutil.copyfile(manifest_path, ROOT / "manifest.json")
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as file:
            file.write("unchanged=true\n")
        return
    version = tagged_version(requested, state) if requested else next_version(state, stage, manifest)
    tag = TAG_PREFIX + version
    output = work / "release-output"
    shutil.rmtree(output, ignore_errors=True)
    output.mkdir()
    binary = output / ARCHIVE
    archive_files(files, binary)
    if binary.stat().st_size >= 2 * 1024**3:
        raise ValueError("Binary archive exceeds GitHub's per-release-asset limit")
    archive = {"sha256": digest(binary).hexdigest(),
               "url": f"https://github.com/{repo}/releases/download/{tag}/{ARCHIVE}"}
    packages = build_packages(stage, manifest_path, output, version, archive)
    record = {"version": version, "tag": tag, "snapshot": snapshot,
              "packaging_fingerprint": packaging, "archive": archive,
              "packages": packages, "target": target,
              "previous_version": state["version"] if state else None}
    if requested:
        record["developer_tag"] = True
    write(output / "release.json", record)
    shutil.copyfile(manifest_path, output / "manifest.json")
    for path in manifest["data"].values():
        destination = output / "assets" / path
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(stage / path, destination)
    # Package tarballs are only a private-to-the-workflow handoff, not release assets.
    for name in PACKAGE_NAMES:
        shutil.rmtree(output / name)
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as file:
        file.write("ready=true\n")


def registry_value(output):
    """Read one npm view field across CLI versions, rejecting ambiguous results."""
    value = json.loads(output) if output.strip() else None
    if isinstance(value, list):
        if len(value) > 1:
            raise ValueError(f"Expected a single npm registry value, got {value!r}")
        value = value[0] if value else None
    if value is not None and not isinstance(value, str):
        raise ValueError(f"Unexpected npm registry value: {value!r}")
    return value


def registry_integrity(spec):
    result = subprocess.run([NPM, "view", spec, "dist.integrity", "--json", "--prefer-online"],
                            cwd=ROOT, text=True, capture_output=True)
    if result.returncode == 0:
        return registry_value(result.stdout)
    if "E404" in result.stderr or "E404" in result.stdout:
        return None
    raise RuntimeError(f"Cannot inspect {spec}: {result.stderr}")


def verify_packages(work, state):
    for name in PACKAGE_NAMES:
        package = state["packages"][name]
        file = work / package["file"]
        integrity = "sha512-" + base64.b64encode(digest(file, "sha512").digest()).decode()
        if integrity != package["integrity"]:
            raise ValueError(f"Package integrity mismatch: {name}")
        spec = f"@evrima-assets/{name}@{state['version']}"
        existing = registry_integrity(spec)
        if existing is not None and existing != integrity:
            raise ValueError(f"Registry contains different content at {spec}: expected {integrity}, got {existing}; retry the original release workflow")


def publish_packages(work, state):
    verify_packages(work, state)
    for name in PACKAGE_NAMES:
        package = state["packages"][name]
        spec = f"@evrima-assets/{name}@{state['version']}"
        if registry_integrity(spec) is None:
            npm("publish", str(work / package["file"]), "--access", "public", "--ignore-scripts")


def get_release(repo, state):
    releases = json.loads(run("gh", "api", "--paginate", "--slurp",
                              f"repos/{repo}/releases?per_page=100", capture=True))
    marker = f"<!-- snapshot:{state['snapshot']} -->"
    matches = [item for page in releases for item in page
               if item["tag_name"] == state["tag"] or
               (item["draft"] and item["tag_name"].startswith("untagged-") and
                marker in (item.get("body") or ""))]
    if len(matches) > 1:
        raise ValueError(f"Duplicate releases for {state['tag']}")
    return matches[0] if matches else None


def refresh_release(repo, release):
    return json.loads(run("gh", "api", f"repos/{repo}/releases/{release['id']}", capture=True))


def verify_release(release, state):
    if release["tag_name"] != state["tag"] and not (release["draft"] and release["tag_name"].startswith("untagged-")):
        raise ValueError("Existing release belongs to a different tag")
    if f"<!-- snapshot:{state['snapshot']} -->" not in (release.get("body") or ""):
        raise ValueError("Existing release belongs to a different snapshot")
    if release["target_commitish"] != state["target"]:
        raise ValueError("Existing release belongs to a different source commit")
    assets = release["assets"]
    if any(asset["name"] != ARCHIVE for asset in assets) or len(assets) > 1:
        raise ValueError("Unexpected release assets; refusing to replace them")
    if assets and (assets[0]["state"] != "uploaded" or assets[0].get("digest") != "sha256:" + state["archive"]["sha256"]):
        raise ValueError("Existing archive differs from the verified package checksum")
    return bool(assets)


def publish(work, repo):
    state = read(work / "release.json")
    tag = state["tag"]
    validate_archive(work / ARCHIVE, state["archive"])
    commit = remote_tag(tag)
    if commit != state["target"] and (commit or state.get("developer_tag")):
        raise ValueError(f"Missing or mismatched release tag: {tag}")
    existing = get_release(repo, state)
    if existing:
        verify_release(existing, state)
    elif commit and not state.get("developer_tag"):
        raise ValueError(f"Tag {tag} already exists without a matching release")
    current = read(STATE) if STATE.exists() else None
    if current and current["version"] not in (state["previous_version"], state["version"]):
        raise ValueError("Release state advanced; refusing to publish an older snapshot")
    if current and current["version"] == state["version"]:
        if current["snapshot"] != state["snapshot"]:
            raise ValueError("Release state contains different content")
        print("Release already recorded.")
        return
    if run("git", "rev-parse", "HEAD", capture=True) != state["target"]:
        raise ValueError("Main advanced after preparation. Refusing to publish stale output.")
    generate(work / "assets", work / "manifest.json")
    verify_packages(work, state)
    if not existing:
        existing = json.loads(run("gh", "api", "--method", "POST", f"repos/{repo}/releases",
                                  "-f", f"tag_name={tag}", "-f", f"target_commitish={state['target']}",
                                  "-f", f"name=Evrima assets {state['version']}",
                                  "-f", f"body=<!-- snapshot:{state['snapshot']} -->",
                                  "-F", "draft=true", capture=True))
    if not verify_release(existing, state):
        if not existing["draft"]:
            raise ValueError("Published release is missing its archive; refusing to mutate it")
        run("gh", "release", "upload", existing["tag_name"], str(work / ARCHIVE))
        existing = refresh_release(repo, existing)
        if not verify_release(existing, state):
            raise ValueError("Archive upload failed")
    if existing["draft"]:
        published = json.loads(run("gh", "api", "--method", "PATCH",
                                   f"repos/{repo}/releases/{existing['id']}",
                                   "-f", f"tag_name={tag}", "-f", f"target_commitish={state['target']}",
                                   "-F", "draft=false", capture=True))
    else:
        published = existing
    if not published or published["draft"] or not verify_release(published, state):
        raise ValueError("GitHub release is not published")
    if remote_tag(tag) != state["target"]:
        raise ValueError("Published tag points to a different source commit")
    publish_packages(work, state)
    manifest = read(work / "manifest.json")
    published = ROOT / "manifest.json"
    if published.exists():
        previous = read(published).get("data", {})
        for obsolete in set(previous.values()) - set(manifest["data"].values()):
            data_path(ROOT / "assets", obsolete).unlink(missing_ok=True)
    for path in manifest["data"].values():
        destination = data_path(ROOT / "assets", path)
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(work / "assets" / path, destination)
    shutil.copyfile(work / "manifest.json", ROOT / "manifest.json")
    write(STATE, state)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=("check-source", "restore", "prepare", "publish"))
    parser.add_argument("--work", type=Path, required=True)
    parser.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", "Violation-VON/evrima-assets"))
    args = parser.parse_args()
    args.work = args.work.resolve()
    args.work.mkdir(parents=True, exist_ok=True)
    if args.phase == "check-source":
        print("true" if check_source() else "false")
    elif args.phase == "restore":
        restore(args.work)
    elif args.phase == "prepare":
        prepare(args.work, args.repo, run("git", "rev-parse", "HEAD", capture=True))
    else:
        publish(args.work, args.repo)
