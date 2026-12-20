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

from generate_packages import read

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / "release.json"
ARCHIVE = "characters.tar.gz"
TAG_PREFIX = "assets-v"
PACKAGE_NAMES = ("data", "models")


def run(*args, cwd=ROOT, capture=False):
    result = subprocess.run(args, cwd=cwd, check=True, text=True,
                            stdout=subprocess.PIPE if capture else None,
                            shell=False)
    return result.stdout.strip() if capture else None


def npm(*args, **kwargs):
    return run("npm.cmd" if os.name == "nt" else "npm", *args, **kwargs)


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
    h.update(json.dumps({key: manifest[key] for key in ("species", "shared", "data")},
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


def restore(work):
    state = read(STATE)
    staged = work / "staged-assets"
    shutil.rmtree(staged, ignore_errors=True)
    shutil.copytree(ROOT / "assets", staged, ignore=shutil.ignore_patterns("characters"))
    download_release(state["tag"], ARCHIVE, work)
    archive = work / ARCHIVE
    validate_archive(archive, state["archive"])
    with tarfile.open(archive, "r:gz") as tar:
        for member in tar:
            if not member.isfile() or not member.name.startswith("characters/"):
                raise ValueError(f"Unexpected archive member: {member.name}")
            tar.extract(member, staged, filter="data")
    manifest = read(ROOT / "manifest.json")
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
            # Keep const enum in source, but publish a non-ambient-const declaration
            # alongside the preserved runtime enum for isolatedModules consumers.
            declaration = source / "dist/characters.d.ts"
            declaration.write_text(declaration.read_text(encoding="utf-8").replace("const enum Diet", "enum Diet"),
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


def release(work, repo, target):
    stage, manifest_path = work / "staged-assets", work / "export-manifest.json"
    manifest = read(manifest_path)
    files = inventory(stage, manifest)
    packaging = os.environ["EVRIMA_PACKAGING_FINGERPRINT"]
    snapshot = snapshot_id(files, manifest, packaging)
    state = read(STATE) if STATE.exists() else None
    if state and state["snapshot"] == snapshot:
        print(f"Release {state['tag']} already contains this snapshot.", flush=True)
        return state
    releases = json.loads(run("gh", "release", "list", "--limit", "1000", "--json", "tagName,name,isDraft", capture=True))
    existing = [r for r in releases if re.fullmatch(r"assets-v\d+\.\d+\.\d+", r["tagName"])]
    matching = None
    for candidate in existing:
        if state and tuple(map(int, candidate["tagName"].removeprefix(TAG_PREFIX).split("."))) <= tuple(map(int, state["version"].split("."))):
            continue
        description = json.loads(run("gh", "release", "view", candidate["tagName"], "--json", "body", capture=True))
        if f"<!-- snapshot:{snapshot} -->" in description.get("body", ""):
            matching = candidate
            break
    if matching:
        tag = matching["tagName"]
        version = tag.removeprefix(TAG_PREFIX)
        if not matching["isDraft"]:
            download_release(tag, "release.json", work)
            record = read(work / "release.json")
            if record["snapshot"] != snapshot or record["tag"] != tag:
                raise ValueError("Release descriptor mismatch")
            return record
    else:
        versions = [tuple(map(int, r["tagName"].removeprefix(TAG_PREFIX).split("."))) for r in existing]
        if state:
            versions.append(tuple(map(int, state["version"].split("."))))
        major, minor, patch = max(versions, default=(0, 1, -1))
        version = f"{major}.{minor}.{patch + 1}"
        tag = TAG_PREFIX + version

    output = work / "release-output"
    shutil.rmtree(output, ignore_errors=True)
    output.mkdir()
    binary = output / ARCHIVE
    archive_files(files, binary)
    if binary.stat().st_size >= 2 * 1024**3:
        raise ValueError("Binary archive exceeds GitHub's per-release-asset limit")
    archive = {"version": version, "url": f"https://github.com/{repo}/releases/download/{tag}/{ARCHIVE}",
               "sha256": digest(binary).hexdigest()}
    packages = build_packages(stage, manifest_path, output, version, archive)
    record = {"version": version, "tag": tag, "snapshot": snapshot,
              "packaging_fingerprint": packaging, "archive": archive, "packages": packages}
    write(output / "release.json", record)
    if not matching:
        run("gh", "release", "create", tag, "--draft", "--target", target,
            "--title", f"Evrima assets {version}",
            "--notes", f"Client build {manifest['build_id']}; server build {manifest['server_build_id']}.\n\n<!-- snapshot:{snapshot} -->")
    run("gh", "release", "upload", tag, str(binary), str(output / "release.json"),
        *(str(output / value["file"]) for value in packages.values()), "--clobber")
    run("gh", "release", "edit", tag, "--draft=false")
    return record


def commit_metadata(work, repo, target):
    record = release(work, repo, target)
    stage, manifest_path = work / "staged-assets", work / "export-manifest.json"
    manifest = read(manifest_path)
    for path in manifest["data"].values():
        destination = ROOT / "assets" / path
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(stage / path, destination)
    shutil.copyfile(manifest_path, ROOT / "manifest.json")
    write(STATE, record)
    # The complete verified binary archive exists before removing anything from the checkout.
    shutil.rmtree(ROOT / "assets/characters", ignore_errors=True)
    print(f"Ready to commit game data for {record['tag']}", flush=True)


def publish_npm(work):
    state = read(STATE)
    for name in PACKAGE_NAMES:
        record = state["packages"][name]
        download_release(state["tag"], record["file"], work)
        file = work / record["file"]
        integrity = "sha512-" + base64.b64encode(digest(file, "sha512").digest()).decode()
        if integrity != record["integrity"]:
            raise ValueError(f"Package integrity mismatch: {name}")
        spec = f"@evrima-assets/{name}@{state['version']}"
        command = ["npm.cmd" if os.name == "nt" else "npm", "view", spec, "dist.integrity", "--json"]
        result = subprocess.run(command, cwd=ROOT, text=True, capture_output=True)
        if result.returncode == 0:
            published = json.loads(result.stdout) if result.stdout.strip() else None
            if published != integrity:
                raise ValueError(f"Registry contains different content at {spec}")
        elif "E404" in result.stderr or "E404" in result.stdout:
            npm("publish", str(file), "--access", "public", "--tag", "candidate", "--ignore-scripts")
        else:
            raise RuntimeError(f"Cannot inspect {spec}: {result.stderr}")
    for name in PACKAGE_NAMES:
        latest = json.loads(npm("view", f"@evrima-assets/{name}@{state['version']}", "dist-tags.latest", "--json", capture=True) or "null")
        if latest != state["version"]:
            if latest and re.fullmatch(r"\d+\.\d+\.\d+", latest) and tuple(map(int, latest.split("."))) > tuple(map(int, state["version"].split("."))):
                raise ValueError(f"Refusing to downgrade latest tag: {name}")
            npm("dist-tag", "add", f"@evrima-assets/{name}@{state['version']}", "latest")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("phase", choices=("restore", "release", "npm"))
    parser.add_argument("--work", type=Path, required=True)
    parser.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", "Violation-VON/evrima-assets"))
    parser.add_argument("--target", default=os.environ.get("GITHUB_SHA", "main"))
    args = parser.parse_args()
    args.work = args.work.resolve()
    args.work.mkdir(parents=True, exist_ok=True)
    if args.phase == "restore":
        restore(args.work)
    elif args.phase == "release":
        commit_metadata(args.work, args.repo, args.target)
    else:
        publish_npm(args.work)
