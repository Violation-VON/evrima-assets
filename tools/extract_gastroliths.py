"""Extract Gateway gastrolith geometry from the current server archives."""
import json
from pathlib import Path
import os
import subprocess
import sys
from decode_gateway_gravel import extract

def extract_gastroliths(work, paks, mappings, keys, stage, manifest, run, cfg):
    cli = Path(os.environ["EVRIMA_CLI"])
    base = [cli, "-i", paks, "-g", cfg["engine"], "-m", mappings]
    for key in keys:
        base.extend(["-k", key])
    listing = run([*base, "-l", "-p", "*.umap"], cwd=cli.parent, timeout=300, quiet=True)
    maps = sorted(set(line.strip() for line in listing.splitlines()
                      if line.strip().lower().endswith(".umap") and "/gateway/" in line.lower()))
    package_list = work / "gateway-packages.txt"
    package_list.write_text("\n".join(maps) + "\n", encoding="utf-8")
    out = work / "collision-evidence"
    import shutil
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir()
    run([*base, "-c", package_list, "-o", out, "-y", "-f", "evrima-collision", "-v"],
        cwd=cli.parent, timeout=900, quiet=True)
    cooked = {}
    for path in out.rglob("*.json"):
        for row in json.loads(path.read_text(encoding="utf-8-sig")):
            cooked[row["component"]] = row
    runtime = {}
    for row in json.loads((work / "game-data.json").read_text(encoding="utf-8"))["collision"]:
        name = row["name"]
        runtime[name.split(" ", 1)[1]] = ["collision", name, json.dumps(row["position"]),
            json.dumps(row["scale"]), str(row["quads"]), str(row["collisionScale"]), ";".join(row["materials"])]
    grid = extract(runtime, cooked)
    folder = stage / "gastroliths"
    folder.mkdir(parents=True, exist_ok=True)
    grid_path = folder / "grid.json"
    header = {k:v for k,v in grid.items() if k != "rows"}
    grid_path.write_text(json.dumps(header, indent=2)[:-2] + ',\n  "rows": [\n' +
        ",\n".join("    " + json.dumps(row, separators=(",", ":")) for row in grid["rows"]) +
        "\n  ]\n}\n", encoding="utf-8", newline="\n")
    subprocess.run([sys.executable, Path(__file__).with_name("gastrolith-patches.py"), grid_path,
                    "--out", folder / "patches.json"], check=True)
    for key, filename in (("gastrolithGrid", "grid.json"), ("gastrolithPatches", "patches.json")):
        relative = "gastroliths/" + filename
        manifest["data"][key] = relative
        manifest["files"].append({"path": relative, "bytes": (stage / relative).stat().st_size,
                                  "source_path": "Gateway cooked landscape collision"})
    manifest["counts"][".json"] += 2
