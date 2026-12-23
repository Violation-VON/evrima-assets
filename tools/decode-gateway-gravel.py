"""Decode the native Gateway gravel collision cells for the investigated UE 5.6 format."""
from __future__ import annotations

import argparse
import base64
import collections
import json
import math
from pathlib import Path
import struct
import zipfile

GRAVEL = "/Game/TheIsle/MaterialLibrary/PhysicalMaterials/PM_Gravel.PM_Gravel"
# Verified across every candidate component on server build 27525464.
# This is a versioned serialization prefix, not a search for byte patterns.
HEADER = bytes.fromhex("0000000001000000000000000c00000000010000000c0800000002000000")


def decode(component, quads):
    data = base64.b64decode(component["data"], validate=True)
    if not data.startswith(HEADER):
        raise ValueError(f"Unknown Chaos heightfield serialization: {component['component']}")
    offset = len(HEADER)
    count, = struct.unpack_from("<I", data, offset)
    if count != (quads + 1) ** 2:
        raise ValueError("Unexpected height vertex count")
    offset += 4 + 2 * count
    sx, sy, sz, minimum, maximum, cols, rows, extent, unit = struct.unpack_from("<fffddHHdd", data, offset)
    if (cols, rows) != (quads + 1, quads + 1) or (sx, sy, sz) != (1, 1, 1):
        raise ValueError("Unexpected collision dimensions or local scale")
    if not math.isclose(maximum - minimum, extent) or not math.isclose(extent / 65535, unit):
        raise ValueError("Inconsistent compressed height range")
    offset += struct.calcsize("<fffddHHdd")
    count, = struct.unpack_from("<I", data, offset)
    if count != quads ** 2:
        raise ValueError("Unexpected material index count")
    offset += 4
    indices = data[offset:offset+count]
    if len(indices) != count or any(i >= len(component["materials"]) and i != 255 for i in indices):
        raise ValueError("Invalid material index")
    return indices


def read_evidence(archive):
    with zipfile.ZipFile(archive) as source:
        native = [line.split("\t") for line in source.read("gastrolith-evidence.tsv").decode().splitlines()]
        runtime = {line[1].split(" ", 1)[1]: line for line in native if line[0] == "collision"}
        components = []
        for name in source.namelist():
            if name.startswith("collision-evidence/") and name.endswith(".json"):
                components.extend(json.loads(source.read(name)))
    cooked = {row["component"]: row for row in components}
    if len(runtime) != len(cooked) or len(components) != len(cooked) or set(runtime) != set(cooked):
        raise ValueError("Cooked and world collision components differ")
    return runtime, cooked


def extract(archive):
    runtime, cooked = read_evidence(archive)
    xs, ys, cell_sizes, dimensions = set(), set(), set(), set()
    for name, row in runtime.items():
        p = json.loads(row[2])
        scale = json.loads(row[3])
        quads = int(row[4])
        cell = (scale[0] * float(row[5]), scale[1] * float(row[5]))
        xs.add(round(p[0], 6))
        ys.add(round(p[1], 6))
        cell_sizes.add(cell)
        dimensions.add(quads)
    if len(cell_sizes) != 1 or len(dimensions) != 1:
        raise ValueError("Heterogeneous native landscape collision grid")
    sx, sy = cell_sizes.pop()
    quads = dimensions.pop()
    origin = [min(xs), min(ys)]
    if (len(xs) * len(ys) != len(runtime) or
        any(not math.isclose(x, origin[0] + i*quads*sx) for i,x in enumerate(sorted(xs))) or
        any(not math.isclose(y, origin[1] + i*quads*sy) for i,y in enumerate(sorted(ys)))):
        raise ValueError("Incomplete or nonuniform gateway grid")

    # Run-length encoding of every positive cell, without downsampling or filtering.
    # Row y contains [first column, exclusive end column] pairs, relative to origin.
    spans = collections.defaultdict(list)
    marked = set()
    candidates = 0
    for name, native in runtime.items():
        component = cooked[name]
        materials = [m.split(" ", 1)[1] for m in native[6].split(";")]
        if component["materials"] != materials:
            raise ValueError(f"Physical material order differs: {name}")
        p = json.loads(native[2])
        bx = round((p[0] - origin[0]) / sx)
        by = round((p[1] - origin[1]) / sy)
        if (bx, by) in marked or bx % quads or by % quads:
            raise ValueError("Invalid collision tile coordinate")
        marked.add((bx, by))
        if GRAVEL not in materials:
            if component["gravelIndex"] != -1:
                raise ValueError("Inconsistent gravel material record")
            continue
        candidates += 1
        index = materials.index(GRAVEL)
        if component["gravelIndex"] != index:
            raise ValueError("Incorrect gravel material index")
        cells = decode(component, quads)
        if index not in cells:
            raise ValueError("Listed physical material has no collision cell")
        for y in range(quads):
            row = cells[y*quads:(y+1)*quads]
            start = None
            for x, value in enumerate(row):
                if value == index:
                    if start is None:
                        start = x
                elif start is not None:
                    spans[by+y].append([bx+start, bx+x])
                    start = None
            if start is not None:
                spans[by+y].append([bx+start, bx+quads])
    if len(marked) != len(xs)*len(ys):
        raise ValueError("Duplicate or missing tiles")
    result = []
    count = 0
    for y, intervals in sorted(spans.items()):
        merged = []
        for start, end in sorted(intervals):
            if merged and start == merged[-1][1]:
                merged[-1][1] = end
            elif merged and start < merged[-1][1]:
                raise ValueError("Overlapping collision cells")
            else:
                merged.append([start, end])
        result.append([y, merged])
        count += sum(b-a for a,b in merged)
    print(f"{len(runtime)} native collision components; {candidates} gravel components; {count} gravel cells")
    return {
        "material": GRAVEL,
        "origin": origin,
        "cellSize": [sx, sy],
        "size": [len(xs)*quads, len(ys)*quads],
        "rows": result,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    data = extract(args.archive)
    # One row per line for inspection and diffability.
    header = {k:v for k,v in data.items() if k != "rows"}
    text = json.dumps(header, indent=2)[:-2] + ',\n  "rows": [\n'
    text += ",\n".join("    " + json.dumps(row, separators=(",", ":")) for row in data["rows"])
    args.output.write_text(text + "\n  ]\n}\n", encoding="utf-8")


if __name__ == "__main__":
    main()
