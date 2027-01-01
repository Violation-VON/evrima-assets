"""Track the inputs of each published extraction stage."""
import hashlib
import json
import os
from pathlib import Path
import sys

TOOLS = Path(__file__).resolve().parent
ROOT = TOOLS.parent
SURFACES = ("roads", "contours", "freshwater", "mud")
GATEWAY = (*SURFACES, "walls", "gastroliths")
OUTPUTS = {
    "gameplay": ("characters", "mutations", "migration", "patrol", "sanctuaries"),
    "gastroliths": ("gastrolithGrid", "gastrolithPatches"),
    **{name: (name,) for name in (*SURFACES, "walls")},
}


def digest(*values):
    return hashlib.sha256(json.dumps(values, sort_keys=True).encode()).hexdigest()


def sources():
    def files(*names):
        return digest(*[hashlib.sha256((TOOLS / name).read_bytes()).hexdigest() for name in names])

    config = json.loads((TOOLS / "config.json").read_text(encoding="utf-8"))
    client_config = {key: config.pop(key) for key in
                     ("package_patterns", "metadata_patterns", "batch_size", "downloader_revision")}
    # Scheduling and reuse decisions do not change extracted bytes.
    shared = digest(files("pipeline.py", "extraction_io.py"),
                    config["branch"], config["engine"])
    common = digest(shared, config, files("extract-native-data.lua"))
    exporter = digest(shared, config["exporter_revision"], config["scanner_revision"],
                      files("build-exporter.ps1", "build-scanner.ps1"))
    gateway = digest(common, exporter, files("extract_gateway.py", "gastrolith-requirements.txt"))
    terrain = digest(gateway, files("extract_surfaces.py", "decode_gateway_gravel.py"))
    polygons = digest(terrain, files("simplify_coverage.py"))
    return {
        "gameplay": digest(common, files("generate_packages.py")),
        "models": digest(exporter, client_config, files("export_names.py", "build-models.ps1", "native-discovery.cs",
                                        "extract_models.py", "asset_metadata.py", "web_catalog.py", "web_codecs.py",
                                        "meshopt.mjs", "animations.mjs", "build-downloader.ps1"),
                         os.getenv("THREE_VERSION"), os.getenv("MESHOPT_VERSION")),
        "gastroliths": digest(gateway, files("extract_gastroliths.py", "decode_gateway_gravel.py", "gastrolith_patches.py")),
        "walls": digest(gateway, files("extract_walls.py", "gateway_lines.py")),
        "roads": digest(terrain, files("extract_roads.py", "road_corridors.py", "gateway_lines.py")),
        "contours": digest(terrain, files("extract_contours.py")),
        "freshwater": polygons,
        "mud": polygons,
    }


def fingerprints(server, client, depot):
    stages = sources()
    return {name: digest(source, client, depot) if name == "models" else digest(source, server)
            for name, source in stages.items()}


def changed(previous, current, force=False):
    old = previous.get("stage_fingerprints", {})
    if force or not old or "sea_level" not in previous:
        return set(current)
    dirty = {name for name, value in current.items() if old.get(name) != value}
    for name, keys in OUTPUTS.items():
        if not all(key in previous["data"] for key in keys):
            dirty.add(name)
    return dirty


def restore_or_rebuild(work, dirty):
    if "models" in dirty:
        return
    from release_assets import ArchiveUnavailable, restore
    try:
        restore(work)
    except ArchiveUnavailable as exc:
        print(f"::warning::Character archive unavailable ({exc}). Rebuilding models.")
        dirty.add("models")


if __name__ == "__main__":
    if sys.argv[1] == "fingerprint":
        print(digest(sources()))
    else:
        path = ROOT / "manifest.json"
        previous = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
        current = fingerprints(os.environ["SERVER_BUILD"], os.environ["CLIENT_BUILD_ID"], os.environ["CLIENT_MANIFEST"])
        force = os.environ["FORCE"].lower() == "true"
        dirty = changed(previous, current, force)
        restore_or_rebuild(Path(sys.argv[2]), dirty)
        print("Rebuild:", sorted(dirty), "Reuse:", sorted(current.keys() - dirty))
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
            print("stages=" + ",".join(sorted(dirty)), file=output)
            print("models=" + str("models" in dirty).lower(), file=output)
            print("surfaces=" + str(bool(dirty.intersection(SURFACES))).lower(), file=output)
