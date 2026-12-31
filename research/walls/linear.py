"""Sample native spline meshes and join coincident endpoints."""
import numpy as np
from scipy.spatial import cKDTree
from objects import rows, world, curve

# Accommodate cooked float rounding, keeping distinct endpoints separate.
JOIN_TOLERANCE = 1  # cm

def segments(prefix):
    for kind, name, p in rows:
        if kind != "SplineMeshComponent":
            continue
        mesh = (p.get("StaticMesh") or {}).get("ObjectName", "")
        if not mesh.startswith("StaticMesh'" + prefix):
            continue
        m = world(name)
        points = curve(p["SplineParams"], 8) @ m[:3, :3].T + m[:3, 3]
        yield points[:, :2]

def join(segments):
    """Trace maximal chains through degree-two nodes, retaining junctions and loops."""
    edges = [np.array(s, dtype=float) for s in segments]
    if not edges:
        return
    ends = np.array([p for edge in edges for p in (edge[0], edge[-1])])
    parents = list(range(len(ends)))

    def root(i):
        while parents[i] != i:
            parents[i] = parents[parents[i]]
            i = parents[i]
        return i

    for a, b in sorted(cKDTree(ends).query_pairs(JOIN_TOLERANCE)):
        parents[root(b)] = root(a)

    members = {}
    for i, p in enumerate(ends):
        members.setdefault(root(i), []).append(p)
    centres = {i: np.mean(p, axis=0) for i, p in members.items()}
    for i, p in enumerate(ends):
        if np.linalg.norm(p-centres[root(i)]) > JOIN_TOLERANCE:
            raise ValueError("Endpoint cluster exceeds join tolerance")

    nodes = [(root(2*i), root(2*i+1)) for i in range(len(edges))]
    incidence = {i: [] for i in centres}
    unique = {}
    duplicates = set()
    for i, (a, b) in enumerate(nodes):
        key = tuple(sorted((a, b)))
        points = edges[i] if a <= b else edges[i][::-1]
        previous = unique.setdefault(key, [])
        if any(points.shape == p.shape and np.max(np.linalg.norm(points-p, axis=1)) <= JOIN_TOLERANCE for p in previous):
            duplicates.add(i)
            continue
        previous.append(points)
        incidence[a].append((i, 0))
        incidence[b].append((i, 1))
        edges[i][0], edges[i][-1] = centres[a], centres[b]

    used = set()
    print(f"Native segments: {len(edges)}, coincident duplicates: {len(duplicates)}")

    def trace(i, side):
        points = []
        while i not in used:
            used.add(i)
            p = edges[i] if side == 0 else edges[i][::-1]
            points.extend(p if not points else p[1:])
            target = nodes[i][1-side]
            if len(incidence[target]) != 2:
                break
            candidates = [(j,s) for j,s in incidence[target] if j not in used]
            if not candidates:
                break
            i, side = candidates[0]
        return np.array(points)

    for node, links in incidence.items():
        if len(links) != 2:
            for i, side in links:
                if i not in used:
                    yield trace(i, side)
    for i in range(len(edges)):
        if i not in used and i not in duplicates:
            yield trace(i, 0)
    assert len(used) + len(duplicates) == len(edges)

def lines(prefix, category, colour, width):
    for points in join(segments(prefix)):
        yield category, [points], colour, width, "LineString"
