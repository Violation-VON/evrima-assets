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
import time

from generate_packages import read

ROOT = Path(__file__).resolve().parents[1]
CHECKSUM = ROOT / "packages/models/characters.sha256"
SNAPSHOT = "chore(assets): prepare game snapshot"
BOT = "41898282+github-actions[bot]@users.noreply.github.com"
ARCHIVE = "characters.tar.gz"
TAG_PREFIX = "v"
PACKAGE_NAMES = ("data", "models")


def run(*args, cwd=ROOT, capture=False):
    result = subprocess.run(args, cwd=cwd, check=True, text=True, encoding="utf-8", errors="strict",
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


def archive_files(files, output):
    with output.open("wb") as target, gzip.GzipFile(filename="", mode="wb", fileobj=target, mtime=0, compresslevel=6) as compressed:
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


def api(path):
    return json.loads(run("gh", "api", f"repos/{os.environ['GITHUB_REPOSITORY']}/{path}", capture=True))


def npm_marker(integrities):
    value = json.dumps(integrities, sort_keys=True).encode()
    return f"<!-- npm:{hashlib.sha256(value).hexdigest()} -->"


def require_complete(state, *, wait=False):
    version = state["version"]
    actual = {}
    for delay in ((0, 5, 15, 30) if wait else (0,)):
        if delay:
            time.sleep(delay)
        for name in PACKAGE_NAMES:
            if not actual.get(name):
                actual[name] = registry_integrity(f"@evrima-assets/{name}@{version}")
        missing = [name for name, value in actual.items() if not value]
        if not missing:
            break
    if missing:
        raise RuntimeError(f"Release v{version} is missing {missing} on npm. Retry its original publish job.")
    # Releases made before the coordinated check have no npm marker.
    if "<!-- npm:" in state["body"] and npm_marker(actual) not in state["body"]:
        raise ValueError(f"Registry integrity mismatch for v{version}")


def latest():
    release = api("releases/latest")
    tag = release["tag_name"]
    version = tagged_version(tag, None)
    checksum = next((asset.get("digest") for asset in release["assets"] if asset["name"] == ARCHIVE), None)
    return {"version": version, "tag": tag, "digest": checksum, "body": release.get("body") or ""}


def artifact_run(checksum):
    artifacts = api(f"actions/artifacts?name=characters-{checksum}")["artifacts"]
    return next((a["workflow_run"]["id"] for a in artifacts if not a["expired"]), None)


def archive_missing():
    checksum = CHECKSUM.read_text(encoding="ascii").strip()
    return latest()["digest"] != "sha256:" + checksum and not artifact_run(checksum)


def obtain_archive(work, state):
    checksum = CHECKSUM.read_text(encoding="ascii").strip()
    if not re.fullmatch("[0-9a-f]{64}", checksum):
        raise ValueError("Invalid character archive checksum")
    path = work / ARCHIVE
    if not path.exists():
        if state["digest"] == "sha256:" + checksum:
            download_release(state["tag"], ARCHIVE, work)
        else:
            run_id = artifact_run(checksum)
            if not run_id:
                raise ArchiveUnavailable("No matching prepared character archive")
            run("gh", "run", "download", str(run_id), "--name", "characters-" + checksum, "--dir", str(work))
    validate_archive(path, {"sha256": checksum})
    return checksum


def restore(work):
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
        obtain_archive(work, latest())
        with tarfile.open(archive, "r:gz") as tar:
            for member in tar:
                if not member.isfile() or not member.name.startswith("characters/"):
                    raise ValueError(f"Unexpected archive member: {member.name}")
                tar.extract(member, staged, filter="data")
    except (ArchiveUnavailable, subprocess.CalledProcessError, FileNotFoundError, ValueError, tarfile.TarError,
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
        shutil.copyfile(source / "README.md", package / "README.md")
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


def public_keys(manifest, load):
    keys = set()
    for collection in ("characters", "mutations", "migration", "patrol", "sanctuaries"):
        entries = load(manifest["data"][collection])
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


def next_version(state, previous, manifest):
    def committed(path):
        return json.loads(run("git", "show", f"{previous}:{path}", capture=True))

    before = public_keys(committed("manifest.json"), lambda path: committed("assets/" + path))
    after = public_keys(manifest, lambda path: read(ROOT / "assets" / path))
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


def scheduled_base(state, target):
    comparison = api(f"compare/{state['tag']}...{target}")
    commits = comparison["commits"]
    if comparison["status"] != "ahead" or len(commits) != comparison["total_commits"]:
        return None
    if any(len(c["parents"]) != 1 or c["commit"]["committer"]["email"] != BOT
           or c["commit"]["message"] != SNAPSHOT for c in commits):
        print("Unreleased developer commits. Waiting for a version tag.")
        return None
    base = comparison["base_commit"]["sha"]
    run("git", "fetch", "--no-tags", "--depth=1", "origin", base)
    if not run("git", "diff", "--name-only", base, target, "--", "assets", "packages", capture=True):
        print("Only game build provenance changed.")
        return None
    return base


def version_taken(version):
    return bool(run("git", "ls-remote", "--tags", "origin", f"refs/tags/{TAG_PREFIX}{version}", capture=True)) or any(
        registry_integrity(f"@evrima-assets/{name}@{version}") is not None for name in PACKAGE_NAMES)


def output(name, value):
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as file:
        print(f"{name}={value}", file=file)


def stage_snapshot(work):
    stage = work / "staged-assets"
    manifest = read(work / "export-manifest.json")
    files = inventory(stage, manifest)
    archive = work / ARCHIVE
    archive_files(files, archive)
    checksum = digest(archive).hexdigest()
    if latest()["digest"] != "sha256:" + checksum and not artifact_run(checksum):
        output("upload", checksum)
    CHECKSUM.write_text(checksum + "\n", encoding="ascii", newline="\n")
    previous = read(ROOT / "manifest.json")
    for obsolete in set(previous["data"].values()) - set(manifest["data"].values()):
        data_path(ROOT / "assets", obsolete).unlink(missing_ok=True)
    for path in manifest["data"].values():
        destination = data_path(ROOT / "assets", path)
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(stage / path, destination)
    shutil.copyfile(work / "export-manifest.json", ROOT / "manifest.json")


def commit_snapshot(branch):
    run("git", "add", "--", "assets", "packages/data", "packages/models", "manifest.json")
    if run("git", "diff", "--cached", "--name-only", capture=True):
        run("git", "-c", "user.name=github-actions[bot]", "-c", f"user.email={BOT}", "commit", "-m", SNAPSHOT)
        run("git", "push", "origin", f"HEAD:refs/heads/{branch}")


def prepare(work):
    target = run("git", "rev-parse", "HEAD", capture=True)
    manifest_path = ROOT / "manifest.json"
    manifest = read(manifest_path)
    state = latest()
    require_complete(state)
    requested = os.environ.get("RELEASE_TAG")
    if requested:
        version = tagged_version(requested, state)
        if remote_tag(requested) != target:
            raise ValueError("Release tag moved or disappeared after the push")
        if manifest.get("extraction_fingerprint") != os.environ["EVRIMA_EXTRACT_FINGERPRINT"]:
            raise ValueError("Extractor changes must be prepared before tagging")
    else:
        previous = scheduled_base(state, target)
        if not previous:
            return
        version = next_version(state, previous, manifest)
    checksum = obtain_archive(work, state)
    tag = TAG_PREFIX + version
    output_dir = work / "release-output"
    shutil.rmtree(output_dir, ignore_errors=True)
    output_dir.mkdir()
    binary = output_dir / ARCHIVE
    shutil.copyfile(work / ARCHIVE, binary)
    if binary.stat().st_size >= 2 * 1024**3:
        raise ValueError("Binary archive exceeds GitHub's per-release-asset limit")
    archive = {"sha256": checksum}
    packages = build_packages(ROOT / "assets", manifest_path, output_dir, version, archive)
    record = {"version": version, "tag": tag, "archive": archive,
              "packages": packages, "target": target, "previous_version": state["version"],
              "developer_tag": bool(requested)}
    record["snapshot"] = hashlib.sha256(json.dumps(record, sort_keys=True).encode()).hexdigest()
    write(output_dir / "release.json", record)
    for name in PACKAGE_NAMES:
        shutil.rmtree(output_dir / name)
    output("ready", "true")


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
    current = latest()
    if current["version"] not in (state["previous_version"], state["version"]):
        raise ValueError("Release state advanced; refusing to publish an older snapshot")
    if current["version"] == state["version"] and not existing:
        raise ValueError("Published version has no matching release")
    if not state["developer_tag"] and not commit:
        branch = os.environ["BRANCH"]
        head = run("git", "ls-remote", "--exit-code", "origin", f"refs/heads/{branch}", capture=True)
        if head.split()[0] != state["target"]:
            raise ValueError("Main advanced after automatic preparation")
    verify_packages(work, state)
    if not existing:
        marker = npm_marker({name: state["packages"][name]["integrity"] for name in PACKAGE_NAMES})
        existing = json.loads(run("gh", "api", "--method", "POST", f"repos/{repo}/releases",
                                  "-f", f"tag_name={tag}", "-f", f"target_commitish={state['target']}",
                                  "-f", f"name=Evrima assets {state['version']}",
                                  "-f", f"body=<!-- snapshot:{state['snapshot']} -->\n{marker}",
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


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=("viewer", "check-archive", "stage", "commit", "restore", "prepare", "publish"))
    parser.add_argument("--work", type=Path, required=True)
    parser.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", "Violation-VON/evrima-assets"))
    args = parser.parse_args()
    args.work = args.work.resolve()
    args.work.mkdir(parents=True, exist_ok=True)
    if args.phase == "viewer":
        release = latest()
        require_complete(release, wait=True)
        if not re.fullmatch(r"sha256:[0-9a-f]{64}", release["digest"] or ""):
            raise ValueError("Missing or invalid release archive digest")
        print(release["tag"], release["digest"].removeprefix("sha256:"))
    elif args.phase == "check-archive":
        print("true" if archive_missing() else "false")
    elif args.phase == "stage":
        stage_snapshot(args.work)
    elif args.phase == "commit":
        commit_snapshot(os.environ["BRANCH"])
    elif args.phase == "restore":
        restore(args.work)
    elif args.phase == "prepare":
        prepare(args.work)
    else:
        publish(args.work, args.repo)
