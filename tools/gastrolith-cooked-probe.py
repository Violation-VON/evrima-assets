"""Inspect the actual serialized terrain collision material data, without publishing assets."""
import json
import os
from pathlib import Path
import sys
import shutil
import re
from pipeline import CONFIG, get_keys, run

work = Path(sys.argv[1]).resolve()
logs = work / "logs"
shipping = work / "server/TheIsle/Binaries/Win64/TheIsleServer-Win64-Shipping.exe"
paks = work / "server/TheIsle/Content/Paks"
cli = Path(os.environ["EVRIMA_CLI"])
keys, _ = get_keys(shipping, work)
base = [cli, "-i", paks, "-g", CONFIG["engine"], "-m", work / "Mappings.usmap"]
for key in keys:
    base.extend(["-k", key])

# Enumerate all mounted map packages rather than assuming a generated cell name.
listing = run([*base, "-l", "-p", "*.umap"], cwd=cli.parent, timeout=300, quiet=True)
maps = sorted(set(line.strip() for line in listing.splitlines()
                  if line.strip().lower().endswith(".umap") and "/gateway/" in line.lower()))
if not maps:
    raise RuntimeError("No Gateway packages discovered")
print(f"Discovered {len(maps)} Gateway map packages", flush=True)
package_list = work / "gateway-packages.txt"
package_list.write_text("\n".join(maps) + "\n", encoding="utf-8")
out = work / "collision-evidence"
out.mkdir(exist_ok=True)
output = run([*base, "-c", package_list, "-o", out, "-y", "-f", "evrima-collision", "-v"],
             cwd=cli.parent, timeout=900, quiet=True)
for line in output.splitlines():
    if line.startswith("COLLISION_PACKAGE "):
        print(line)
rows = []
for path in out.rglob("*.json"):
    data = json.loads(path.read_text(encoding="utf-8-sig"))
    rows.extend(data)
print(f"Cooked components: {len(rows)}; gravel components: {sum(row['gravelIndex'] >= 0 for row in rows)}", flush=True)
if not rows or not any(row["gravelIndex"] >= 0 and row["cookedBytes"] for row in rows):
    raise RuntimeError("No cooked gravel collision payloads")
