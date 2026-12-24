"""Generate map positions and areas from the lossless gastrolith collision grid."""
import argparse
import gzip
import json
from pathlib import Path
from math import ceil, floor

import contourpy
import numpy as np
from scipy import ndimage

# Map generalisation parameters, not game rules.
FINE_SIGMA_M = 1.5
FINE_DENSITY = 0.20
BROAD_SIGMA_M = 5
BROAD_DENSITY = 0.35
MIN_AREA_M2 = 100
CLOSING_RADIUS_M = 10
SMALL_PATCH_EXPANSION_M = 3
MIN_CLUSTER_DEPOSITS = 3
MARKER_CLUSTER_DIAMETER_M = 100
SMOOTHING_M = 3
SIMPLIFY_M = 2
CORNER_RADIUS_M = 3
CONTOUR_MARGIN_M = 1.125


def simplify_open(points, tolerance):
    keep = {0, len(points) - 1}
    work = [(0, len(points) - 1)]
    while work:
        a, b = work.pop()
        if b - a < 2:
            continue
        vector = points[b] - points[a]
        delta = points[a + 1:b] - points[a]
        norm = vector @ vector
        fraction = np.clip(delta @ vector / norm, 0, 1) if norm else np.zeros(len(delta))
        distances = np.sum((delta - fraction[:, None] * vector) ** 2, axis=1)
        j = int(np.argmax(distances))
        if distances[j] > tolerance ** 2:
            k = a + j + 1
            keep.add(k)
            work.extend([(a, k), (k, b)])
    return points[sorted(keep)]


def rounded_ring(points, tolerance, corner_radius):
    opposite = int(np.argmax(np.sum((points - points[0]) ** 2, axis=1)))
    reduced = np.concatenate((
        simplify_open(points[:opposite + 1], tolerance)[:-1],
        simplify_open(np.concatenate((points[opposite:], points[:1])), tolerance)[:-1],
    ))
    if len(reduced) < 3:
        reduced = points
    next_points = np.roll(reduced, -1, axis=0)
    lengths = np.linalg.norm(next_points - reduced, axis=1)
    fraction = np.minimum(.25, corner_radius / np.maximum(lengths, 1e-12))[:, None]
    return np.stack((
        reduced + (next_points - reduced) * fraction,
        next_points - (next_points - reduced) * fraction,
    ), axis=1).reshape(-1, 2)


def stringify(data):
    entries = lambda values: ",\n".join("    " + json.dumps(value, separators=(",", ":")) for value in values)
    return '{\n  "positions": [\n' + entries(data["positions"]) + '\n  ],\n  "areas": [\n' + entries(data["areas"]) + '\n  ]\n}\n'


def rasterize(rings, shape):
    """Rasterise polygon rings at cell centres using even-odd filling."""
    h, w = shape
    crossings = [[] for _ in range(h)]
    boundary = []
    epsilon = 1e-8
    for ring in rings:
        for a, b in zip(ring, np.roll(ring, -1, axis=0)):
            if a[1] > b[1]:
                a, b = b, a
            if abs(a[1] - .5 - round(a[1] - .5)) < epsilon:
                y = round(a[1] - .5)
                if 0 <= y < h:
                    if a[1] == b[1]:
                        boundary.append((y, ceil(min(a[0], b[0]) - .5 - epsilon), floor(max(a[0], b[0]) - .5 + epsilon) + 1))
                    elif abs(a[0] - .5 - round(a[0] - .5)) < epsilon:
                        x = round(a[0] - .5)
                        boundary.append((y, x, x + 1))
            if a[1] == b[1]:
                continue
            for y in range(max(0, ceil(a[1] - .5)), min(h, ceil(b[1] - .5))):
                crossings[y].append(a[0] + (y + .5 - a[1]) * (b[0] - a[0]) / (b[1] - a[1]))
    out = np.zeros(shape, bool)
    for y, row in enumerate(crossings):
        row.sort()
        if len(row) % 2:
            raise ValueError("Unpaired ring crossings")
        for a, b in zip(row[::2], row[1::2]):
            lo = max(0, min(w, floor(a - .5 + epsilon) + 1))
            hi = max(0, min(w, ceil(b - .5 - epsilon)))
            out[y, lo:hi] = True
    # A boundary-only contact is not sufficient to suppress a marker.
    for y, lo, hi in boundary:
        out[y, max(0, min(w, lo)):max(0, min(w, hi))] = False
    return out


def generate(data):
    density_scales = [[FINE_SIGMA_M, FINE_DENSITY], [BROAD_SIGMA_M, BROAD_DENSITY]]
    origin = np.array(data["origin"])
    cell = np.array(data["cellSize"], dtype=float)
    if not np.all(np.isfinite(cell)) or np.any(cell <= 0):
        raise ValueError("Invalid cell dimensions")
    cell_metres = cell / 100
    cell_area = float(np.prod(cell_metres))
    # Distance fields use the smaller cell dimension as their length unit.
    metres = float(min(cell_metres))
    axis_scale = cell_metres / metres
    sampling = axis_scale[::-1]
    width, height = data["size"]
    native = np.zeros((height, width), dtype=bool)
    for y, spans in data["rows"]:
        for a, b in spans:
            native[y, a:b] = True

    if not native.any():
        return {"positions": [], "areas": []}, {"nativeCells": 0, "positions": 0, "areas": 0}

    # Aggregate at both local and neighbourhood scales before labelling patches.
    aggregate = native.copy()
    for sigma, threshold in density_scales:
        density = ndimage.gaussian_filter(native.astype(np.float32), sigma / cell_metres[::-1])
        aggregate |= density >= threshold
        del density
    # Expand only small native deposits before closing gaps between neighbours.
    native_labels, native_count = ndimage.label(native)
    sizes = np.bincount(native_labels[native], minlength=native_count + 1)
    small = (sizes * cell_area < MIN_AREA_M2)
    small[0] = False
    aggregate |= ndimage.distance_transform_edt(~small[native_labels], sampling=sampling) <= SMALL_PATCH_EXPANSION_M / metres
    # Close short gaps between nearby deposits, without dilating the outer boundary.
    dilated = ndimage.distance_transform_edt(~aggregate, sampling=sampling) <= CLOSING_RADIUS_M / metres
    aggregate |= ndimage.distance_transform_edt(dilated, sampling=sampling) > CLOSING_RADIUS_M / metres
    del dilated
    regions, region_count = ndimage.label(aggregate)
    source_counts = np.bincount(regions[native], minlength=region_count + 1)
    footprint_counts = np.bincount(regions[aggregate], minlength=region_count + 1)
    region_for_deposit = np.zeros(native_count + 1, dtype=np.int32)
    region_for_deposit[native_labels[native]] = regions[native]
    deposit_counts = np.bincount(region_for_deposit[1:], minlength=region_count + 1)
    area_regions = (source_counts * cell_area >= MIN_AREA_M2) | (
        (deposit_counts >= MIN_CLUSTER_DEPOSITS) & (footprint_counts * cell_area >= MIN_AREA_M2)
    )
    area_regions[0] = False
    boxes = ndimage.find_objects(regions)
    ny, nx = np.nonzero(native)
    source_ids = native_labels[ny, nx]
    counts = np.bincount(source_ids, minlength=native_count + 1)
    sums_x = np.bincount(source_ids, weights=nx + .5, minlength=native_count + 1)
    sums_y = np.bincount(source_ids, weights=ny + .5, minlength=native_count + 1)

    covered = np.zeros(native.shape, dtype=bool)
    areas = []
    padding = int(4 * SMOOTHING_M / metres) + 8
    for i, box in enumerate(boxes, 1):
        if not area_regions[i]:
            continue
        ys, xs = box
        y0, y1 = max(0, ys.start-padding), min(height, ys.stop+padding)
        x0, x1 = max(0, xs.start-padding), min(width, xs.stop+padding)
        region = regions[y0:y1, x0:x1] == i
        source = region & native[y0:y1, x0:x1]
        # Smooth signed distances, adjusting the contour level to protect
        # thin or fragmented deposits instead of deleting them.
        distance = ndimage.distance_transform_edt(region, sampling=sampling) - ndimage.distance_transform_edt(~region, sampling=sampling)
        field = ndimage.gaussian_filter(distance, SMOOTHING_M / cell_metres[::-1])
        # Preserve small source deposits as well as overall coverage.
        ids = native_labels[y0:y1, x0:x1]
        source_ids_in_region = ids[source]
        maxima = np.full(native_count + 1, -np.inf)
        np.maximum.at(maxima, source_ids_in_region, field[source])
        level = min(0., float(np.min(maxima[np.unique(source_ids_in_region)])) - CONTOUR_MARGIN_M / metres)
        contours = contourpy.contour_generator(z=field, fill_type="OuterOffset", corner_mask=False)
        points, offsets = contours.filled(level, float("inf"))
        for coords, starts in zip(points, offsets):
            rings = []
            grid_rings = []
            for a, b in zip(starts[:-1], starts[1:]):
                ring = coords[a:b - 1]
                if len(ring) < 3:
                    continue
                ring = rounded_ring(ring * axis_scale, SIMPLIFY_M / metres, CORNER_RADIUS_M / metres) / axis_scale
                # The contour grid describes cell centres; store native UE coordinates.
                world = np.rint((ring + [x0 + .5, y0 + .5]) * cell + origin).astype(np.int64)
                # Remove consecutive vertices collapsed by centimetre quantisation.
                world = world[np.any(world != np.roll(world, 1, axis=0), axis=1)]
                if len(world) < 3:
                    continue
                rings.append(world.tolist())
                grid_rings.append((world-origin)/cell-[x0,y0])
            if not rings:
                continue
            footprint = rasterize(grid_rings, region.shape)
            # Do not export density artefacts that represent no native gravel at all.
            if not np.any(footprint & source):
                continue
            areas.append(rings)
            covered[y0:y1, x0:x1] |= footprint

    # Cluster only deposits not represented by an area. Complete linkage
    # bounds the distance between all constituent centroids.
    represented = np.bincount(native_labels[covered & native], minlength=native_count + 1) > 0
    represented[0] = True
    marker_ids = np.flatnonzero(~represented)
    centroids = origin + cell * np.column_stack((
        sums_x[marker_ids] / counts[marker_ids],
        sums_y[marker_ids] / counts[marker_ids],
    ))
    # Resolve equal-distance merges by source order for reproducible clusters.
    points = np.round(centroids, 6)
    delta = points[:, None, :] - points[None, :, :]
    distances = delta[:, :, 0] ** 2 + delta[:, :, 1] ** 2
    groups = [[i] for i in range(len(marker_ids))]
    while len(groups) > 1:
        best = float("inf")
        pair = None
        for i, a in enumerate(groups):
            for j in range(i + 1, len(groups)):
                distance = max(distances[u, v] for u in a for v in groups[j])
                if distance < best:
                    best, pair = distance, (i, j)
        if best > (MARKER_CLUSTER_DIAMETER_M * 100) ** 2:
            break
        i, j = pair
        groups[i].extend(groups.pop(j))
    clusters = {i: marker_ids[group].tolist() for i, group in enumerate(groups)}
    positions = []
    max_displacement = 0.
    max_snap = 0.
    snapped = 0
    for members in clusters.values():
        weight = counts[members].sum()
        centroid = origin + cell * np.array([
            sums_x[members].sum() / weight,
            sums_y[members].sum() / weight,
        ])
        # Preserve on-gravel centroids; otherwise snap to the nearest cell
        # centre belonging to this cluster. Equal distances use row-major order.
        position = np.rint(centroid).astype(np.int64)
        x, y = np.floor((position - origin) / cell).astype(int)
        if not (0 <= x < width and 0 <= y < height and native_labels[y, x] in members):
            selected = np.isin(source_ids, members)
            candidates = origin + cell * np.column_stack((nx[selected] + .5, ny[selected] + .5))
            position = np.rint(candidates[np.argmin(np.sum((candidates - centroid) ** 2, axis=1))]).astype(np.int64)
            x, y = np.floor((position - origin) / cell).astype(int)
            if not (0 <= x < width and 0 <= y < height and native_labels[y, x] in members):
                raise ValueError("Rounded marker is outside constituent gravel")
            snapped += 1
            max_snap = max(max_snap, float(np.linalg.norm(position - centroid)))
        positions.append(position.tolist())
        member_centroids = origin + cell * np.column_stack((
            sums_x[members] / counts[members],
            sums_y[members] / counts[members],
        ))
        max_displacement = max(max_displacement, float(np.max(
            np.linalg.norm(member_centroids - position, axis=1)
        )))
    assert sorted(member for members in clusters.values() for member in members) == marker_ids.tolist()
    assert len(marker_ids) + np.count_nonzero(represented[1:]) == native_count
    represented_cells = int(counts[represented].sum())
    marker_cells = int(counts[marker_ids].sum())
    assert represented_cells + marker_cells == int(native.sum())
    result = {"positions": positions, "areas": areas}
    raw = stringify(result).encode()
    report = {
        "scales": density_scales, "minArea": MIN_AREA_M2, "simplify": SIMPLIFY_M, "closingRadius": CLOSING_RADIUS_M,
        "nativeCells": int(native.sum()), "nativeDeposits": native_count,
        "areaDeposits": int(np.count_nonzero(represented[1:])),
        "positions": len(positions), "areas": len(areas),
        "positionDeposits": len(marker_ids),
        "mergedPositionClusters": sum(len(members) > 1 for members in clusters.values()),
        "maxMarkerDisplacementM": max_displacement / 100,
        "snappedPositions": snapped,
        "maxSnapDistanceM": max_snap / 100,
        "vertices": sum(len(r) for p in areas for r in p),
        "holes": sum(len(p)-1 for p in areas),
        "nativeCellsInsideAreas": int(np.count_nonzero(covered & native)),
        "nativeCellsRepresentedByAreas": represented_cells,
        "nativeCellsRepresentedByPositions": marker_cells,
        "additionalAreaCells": int(np.count_nonzero(covered & ~native)),
        "areaCells": int(np.count_nonzero(covered)),
        "bytes": len(raw), "gzipBytes": len(gzip.compress(raw, mtime=0)),
    }
    return result, report


def write_patches(data, path):
    result, report = generate(data)
    path.write_text(stringify(result), encoding="utf-8", newline="\n")
    print(json.dumps(report), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("grid")
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    write_patches(json.loads(Path(args.grid).read_text(encoding="utf-8")), args.out)
