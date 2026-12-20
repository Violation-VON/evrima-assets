"""Normalize resolved export names, without changing geometry or animation samples."""
from __future__ import annotations

import argparse
from collections import Counter, defaultdict
from copy import deepcopy
import hashlib
import json
from pathlib import Path, PurePosixPath
import posixpath
import re
import shutil
import struct
from urllib.parse import unquote, urlsplit

VERSION = 1
PARAMETER_MAPS = ("skinBindings", "skinScalars", "skinColors", "eyeTextures", "eyeScalars", "eyeColors")


def words(value):
    return re.findall(r"[A-Z]+(?=[A-Z][a-z]|[0-9]|$)|[A-Z]?[a-z]+|[0-9]+|[A-Z]+", value)


def parameter_name(value):
    tokens = words(value)
    if not tokens:
        raise ValueError(f"Empty parameter name: {value!r}")
    return tokens[0].lower() + "".join(token.capitalize() for token in tokens[1:])


def resource_name(value):
    # Unreal object identity is case-insensitive. Keep the token boundaries
    # already present in native animation names so the viewer groups them alike.
    name = re.sub(r"[^a-z0-9]+", "-", value.casefold()).strip("-")
    if not name:
        raise ValueError(f"Empty resource name: {value!r}")
    return name


def clip_name(value):
    # Preserve internal case boundaries used by the viewer's directional
    # suffix parser while replacing native underscore separators.
    tokens = re.findall(r"[A-Za-z0-9]+", value)
    if not tokens:
        raise ValueError(f"Empty animation name: {value!r}")
    return "-".join(token.lower() if token.isupper() else token[0].lower() + token[1:] for token in tokens)


def morph_name(value):
    return resource_name(re.sub(r"([a-z0-9])([A-Z])", r"\1-\2", value))


def rename_keys(mapping, rename):
    output = {}
    originals = {}
    for key, value in mapping.items():
        name = rename(key)
        if name in output:
            raise ValueError(f"Name collision: {key!r} and {originals[name]!r} -> {name!r}")
        originals[name] = key
        output[name] = value
    return output


def native_texture_roles(manifest):
    roles = defaultdict(set)
    for entry in manifest["species"]:
        for name, binding in entry["skinBindings"].items():
            if binding.get("path"):
                role = resource_name(re.sub(r"([a-z0-9])([A-Z])", r"\1-\2", name))
                if role != resource_name(PurePosixPath(binding["path"]).stem):
                    roles[binding["path"]].add(role)
        for name, path in entry["eyeTextures"].items():
            if path:
                role = resource_name(re.sub(r"([a-z0-9])([A-Z])", r"\1-\2", name))
                if role != resource_name(PurePosixPath(path).stem):
                    roles[path].add(role)
    return roles


def path_mapping(manifest):
    roles = native_texture_roles(manifest)
    clips = {clip["path"]: clip["name"] for bank in manifest["shared"]["animationBanks"].values() for clip in bank}
    candidates = {}
    for item in manifest["files"]:
        path = item["path"]
        original = PurePosixPath(path)
        if original.parts[0] != "characters":
            candidates[path] = path
            continue
        parent = PurePosixPath(*(resource_name(part) for part in original.parts[:-1]))
        stem = resource_name(original.stem)
        if path in clips:
            stem = resource_name(clips[path])
        elif original.suffix.lower() in (".webp", ".png"):
            # Only use a semantic role when the native material binding is unique.
            if len(roles[path]) == 1:
                stem = next(iter(roles[path]))
            else:
                stem = stem.removeprefix("t-")
        candidates[path] = (parent / (stem + original.suffix.lower())).as_posix()
    counts = Counter(candidates.values())
    output = {}
    for source, target in sorted(candidates.items()):
        if counts[target] > 1:
            path = PurePosixPath(target)
            # Original identity (not an inferred role or a sequential counter).
            suffix = hashlib.sha256(source.encode()).hexdigest()[:12]
            target = str(path.with_name(path.stem + "-" + suffix + path.suffix))
        output[source] = target
    if len(set(output.values())) != len(output):
        raise ValueError("Renamed file paths are not unique")
    return output


def normalized_manifest(manifest, paths):
    result = deepcopy(manifest)
    for item in result["files"]:
        item["path"] = paths[item["path"]]
    for texture in result["shared"]["textures"]:
        texture["path"] = paths[texture["path"]]
        texture["name"] = PurePosixPath(texture["path"]).name
    for bank, clips in result["shared"]["animationBanks"].items():
        checked_names([clip["name"] for clip in clips], clip_name, f"Animation bank {bank}")
        for clip in clips:
            clip["name"] = clip_name(clip["name"])
            clip["path"] = paths[clip["path"]]
            # refPosePath is an unresolved native object reference, not a local
            # asset path. Do not invent a link to a potentially ambiguous clip.
    for entry in result["species"]:
        entry["model"] = paths[entry["model"]]
        for field in PARAMETER_MAPS:
            entry[field] = rename_keys(entry[field], parameter_name)
        for binding in entry["skinBindings"].values():
            if binding.get("path"):
                binding["path"] = paths[binding["path"]]
        entry["eyeTextures"] = {name: paths[path] if path else None for name, path in entry["eyeTextures"].items()}
        entry["materialRoles"] = rename_keys(entry["materialRoles"], resource_name)
        entry["morphTargets"] = [morph_name(name) for name in entry["morphTargets"]]
        if len(set(entry["morphTargets"])) != len(entry["morphTargets"]):
            raise ValueError(f"Duplicate morph targets after normalization: {entry['id']}")
        growth = entry.get("nativeGrowth")
        if growth:
            growth["morphs"] = {name: morph_name(value) for name, value in growth.get("morphs", {}).items()}
            growth["flags"] = rename_keys(growth.get("flags", {}), parameter_name)
        for texture in entry["textures"]:
            texture["path"] = paths[texture["path"]]
            texture["name"] = PurePosixPath(texture["path"]).name
        for pattern in entry["skinPatterns"]:
            pattern["textures"] = {name: paths[path] if path else None for name, path in pattern["textures"].items()}
            for theme in pattern["themes"]:
                for section in theme["Value"]["ColorsBySection"]:
                    if section["texture"]:
                        section["texture"] = paths[section["texture"]]
        graph = entry["animationGraph"]
        for space in graph["blendSpaces"]:
            space["name"] = resource_name(space["name"])
            for sample in space["samples"]:
                sample["clip"] = clip_name(sample["clip"])
        for edge in graph.get("transitions", []):
            for field in ("from", "to"):
                if edge.get(field):
                    edge[field] = resource_name(edge[field])
    result["assetNamingVersion"] = VERSION
    return result


def checked_names(names, transform, context):
    seen = {}
    for native in names:
        if not native:
            continue
        name = transform(native)
        previous = seen.setdefault(name, native)
        if previous.casefold() != native.casefold():
            raise ValueError(f"{context}: {previous!r} and {native!r} -> {name!r}")


def rewrite_document(doc, source, paths):
    # The glTF indices and binary buffers remain exactly as exported. Nodes in
    # animation banks and meshes use the same deterministic name function.
    for category in ("nodes", "meshes", "materials", "animations", "skins", "textures", "images", "scenes", "cameras"):
        items = doc.get(category, [])
        rename = clip_name if category == "animations" else resource_name
        checked_names([item.get("name") for item in items], rename, f"{source}: {category}")
        for item in items:
            if item.get("name"):
                item["name"] = rename(item["name"])
    for mesh in doc.get("meshes", []):
        names = mesh.get("extras", {}).get("targetNames", [])
        checked_names(names, morph_name, f"{source}: morph targets")
        if names:
            mesh["extras"]["targetNames"] = [morph_name(name) for name in names]
    for item in [*doc.get("images", []), *doc.get("buffers", [])]:
        uri = item.get("uri")
        if not uri or urlsplit(uri).scheme or uri.startswith("//"):
            continue
        native = posixpath.normpath(posixpath.join(posixpath.dirname(source), unquote(uri)))
        if native not in paths:
            raise ValueError(f"{source}: unresolved external glTF URI {uri}")
        item["uri"] = posixpath.relpath(paths[native], posixpath.dirname(paths[source]))
    return doc


def rewrite_glb(source, target, original_path, paths):
    with source.open("rb") as reader:
        magic, version, original_length = struct.unpack("<4sII", reader.read(12))
        size, kind = struct.unpack("<I4s", reader.read(8))
        if magic != b"glTF" or version != 2 or kind != b"JSON" or original_length != source.stat().st_size:
            raise ValueError(f"Invalid GLB: {source}")
        doc = json.loads(reader.read(size))
        native_nodes = [node.get("name", "") for node in doc.get("nodes", [])]
        rewrite_document(doc, original_path, paths)
        raw = json.dumps(doc, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf-8")
        raw += b" " * (-len(raw) % 4)
        with target.open("wb") as writer:
            writer.write(struct.pack("<4sIII4s", magic, version, original_length - size + len(raw), len(raw), kind))
            writer.write(raw)
            shutil.copyfileobj(reader, writer)
    return doc, native_nodes


def check_model(entry, model_doc, banks):
    morphs = {name for mesh in model_doc.get("meshes", []) for name in mesh.get("extras", {}).get("targetNames", [])}
    if set(entry["morphTargets"]) != morphs:
        raise ValueError(f"{entry['id']}: manifest and GLB morph names differ")
    if not set((entry.get("nativeGrowth") or {}).get("morphs", {}).values()) <= morphs:
        raise ValueError(f"{entry['id']}: unresolved native morph reference")
    if entry["animationBank"] is not None and entry["animationBank"] not in banks:
        raise ValueError(f"{entry['id']}: unresolved animation bank")


def normalize(stage, manifest_path):
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if manifest.get("assetNamingVersion") == VERSION:
        return
    paths = path_mapping(manifest)
    result = normalized_manifest(manifest, paths)
    expected = set(paths)
    if {p.relative_to(stage).as_posix() for p in stage.rglob("*") if p.is_file()} != expected:
        raise ValueError("Snapshot files differ from the manifest")
    temporary = stage.with_name(stage.name + "-renamed")
    shutil.rmtree(temporary, ignore_errors=True)
    temporary.mkdir()
    entries = defaultdict(list)
    for entry in result["species"]:
        entries[entry["model"]].append(entry)
    clips = {clip["path"]: (bank, clip["name"]) for bank, items in result["shared"]["animationBanks"].items() for clip in items}
    model_nodes = defaultdict(list)
    bank_targets = defaultdict(set)
    for source, target in paths.items():
        before, after = stage / source, temporary / target
        after.parent.mkdir(parents=True, exist_ok=True)
        if before.suffix.lower() == ".glb":
            doc, native_nodes = rewrite_glb(before, after, source, paths)
            exported_nodes = [node.get("name", "") for node in doc.get("nodes", [])]
            if target in clips:
                bank, name = clips[target]
                if [clip.get("name") for clip in doc.get("animations", [])] != [name]:
                    raise ValueError(f"Animation descriptor and GLB name differ: {target}")
                for animation in doc["animations"]:
                    for channel in animation["channels"]:
                        index = channel["target"].get("node")
                        if index is not None:
                            bank_targets[bank].add((native_nodes[index].casefold(), exported_nodes[index]))
            for entry in entries[target]:
                check_model(entry, doc, result["shared"]["animationBanks"])
                if entry["animationBank"]:
                    model_nodes[entry["animationBank"]].append((
                        entry["id"], {name.casefold() for name in native_nodes}, set(exported_nodes)
                    ))
        else:
            shutil.copyfile(before, after)
    for bank, targets in bank_targets.items():
        for character, native, exported in model_nodes[bank]:
            for old, new in targets:
                if (old in native) != (new in exported):
                    raise ValueError(f"{character}: animation binding changed for {old!r} -> {new!r}")
    for item in result["files"]:
        item["bytes"] = (temporary / item["path"]).stat().st_size
    sizes = {item["path"]: item["bytes"] for item in result["files"]}
    for entry in result["species"]:
        entry["bytes"] = sizes[entry["model"]]
    manifest_path.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    shutil.rmtree(stage)
    temporary.rename(stage)
    print(f"Normalized {len(paths)} files and {len(clips)} animation descriptors", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", type=Path)
    parser.add_argument("manifest", type=Path)
    args = parser.parse_args()
    normalize(args.stage, args.manifest)
