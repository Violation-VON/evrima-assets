"""Extract Gateway collision and perimeter data from the current server archives."""
import json
from pathlib import Path
import os
import shutil

def extract_gateway(work, paks, mappings, keys, run, cfg):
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
    walls = []
    for path in sorted(out.rglob("*.json")):
        for row in json.loads(path.read_text(encoding="utf-8-sig")):
            if "component" not in row:
                walls.append(row)
                continue
            name = row["component"]
            if name in cooked:
                raise ValueError(f"Duplicate cooked collision component: {name}")
            cooked[name] = row
    return cooked, walls
