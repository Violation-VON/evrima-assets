"""Extract Gateway gastrolith geometry from the current server archives."""
import json
import shutil
from decode_gateway_gravel import extract
from gastrolith_patches import write_patches

def extract_gastroliths(work, cooked):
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
