"""Extract Gateway gastrolith geometry from the current server archives."""
import json
from pathlib import Path
import os
import shutil
from decode_gateway_gravel import extract
from gastrolith_patches import write_patches

def extract_gastroliths(work, paks, mappings, keys, run, cfg):
    cli = Path(os.environ["EVRIMA_CLI"])
    base = [cli, "-i", paks, "-g", cfg["engine"], "-m", mappings]
    for key in keys:
        base.extend(["-k", key])
    logs = work / "logs"
    listing = run([*base, "-l", "-p", "*.umap"], cwd=cli.parent, timeout=300,
                  log=logs / "gateway-packages.log", quiet=True)
    maps = sorted(set(line.strip() for line in listing.splitlines()
                      if line.strip().lower().endswith(".umap") and "/gateway/" in line.lower()))
    if not maps:
        raise ValueError("No Gateway map packages discovered")
    print(f"Discovered {len(maps)} Gateway map packages", flush=True)
    package_list = work / "gateway-packages.txt"
    package_list.write_text("\n".join(maps) + "\n", encoding="utf-8")
    out = work / "collision-evidence"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir()
    run([*base, "-c", package_list, "-o", out, "-y", "-f", "evrima-collision"],
        cwd=cli.parent, timeout=900, log=logs / "gateway-collision.log", quiet=True)
    cooked = {}
    for path in out.rglob("*.json"):
        for row in json.loads(path.read_text(encoding="utf-8-sig")):
            name = row["component"]
            if name in cooked:
                raise ValueError(f"Duplicate cooked collision component: {name}")
            cooked[name] = row
    records = json.loads((work / "game-data.json").read_text(encoding="utf-8"))["collision"]
    runtime = {row["name"].split(" ", 1)[1]: row for row in records}
    if len(runtime) != len(records):
        raise ValueError("Duplicate runtime collision component")
    grid = extract(runtime, cooked)
    folder = work / "gastroliths"
    shutil.rmtree(folder, ignore_errors=True)
    folder.mkdir()
    grid_path = folder / "grid.json"
    header = {k:v for k,v in grid.items() if k != "rows"}
    grid_path.write_text(json.dumps(header, indent=2)[:-2] + ',\n  "rows": [\n' +
        ",\n".join("    " + json.dumps(row, separators=(",", ":")) for row in grid["rows"]) +
        "\n  ]\n}\n", encoding="utf-8", newline="\n")
    write_patches(grid, folder / "patches.json")
    return folder


def add_gastrolith_data(folder, stage, manifest):
    shutil.copytree(folder, stage / "gastroliths")
    for key, filename in (("gastrolithGrid", "grid.json"), ("gastrolithPatches", "patches.json")):
        relative = "gastroliths/" + filename
        manifest["data"][key] = relative
        manifest["files"].append({"path": relative, "bytes": (stage / relative).stat().st_size,
                                  "source_path": "Gateway cooked landscape collision"})
    manifest["counts"][".json"] += 2
