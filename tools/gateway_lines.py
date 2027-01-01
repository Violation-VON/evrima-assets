"""Join and simplify Gateway splines."""
import numpy as np
from scipy.spatial import cKDTree

JOIN_TOLERANCE = 1  # cm

def join(segments, with_sources=False, junctions=frozenset()):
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
    duplicates = {}
    for i, (a, b) in enumerate(nodes):
        key = tuple(sorted((a, b)))
        points = edges[i] if a <= b else edges[i][::-1]
        previous = unique.setdefault(key, [])
        match = next((idx for idx,p in previous if points.shape == p.shape and np.max(np.linalg.norm(points-p, axis=1)) <= JOIN_TOLERANCE), None)
        if match is not None:
            duplicates[i] = match
            continue
        previous.append((i,points))
        incidence[a].append((i, 0))
        incidence[b].append((i, 1))
        edges[i][0], edges[i][-1] = centres[a], centres[b]

    used = set()
    print(f"Native segments: {len(edges)}, coincident duplicates: {len(duplicates)}")

    def trace(i, side):
        points = []
        sources = []
        while i not in used:
            used.add(i)
            sources.append(i)
            p = edges[i] if side == 0 else edges[i][::-1]
            points.extend(p if not points else p[1:])
            target = nodes[i][1-side]
            if len(incidence[target]) != 2 or tuple(centres[target]) in junctions:
                break
            candidates = [(j,s) for j,s in incidence[target] if j not in used]
            if not candidates:
                break
            i, side = candidates[0]
        if with_sources:
            selected = set(sources)
            sources.extend(i for i,j in duplicates.items() if j in selected)
            return np.array(points), sources
        return np.array(points)

    for node, links in incidence.items():
        if len(links) != 2 or tuple(centres[node]) in junctions:
            for i, side in links:
                if i not in used:
                    yield trace(i, side)
    for i in range(len(edges)):
        if i not in used and i not in duplicates:
            yield trace(i, 0)
    assert len(used) + len(duplicates) == len(edges)

def reduce_line(points, tolerance):
    points=np.asarray(points)
    keep={0,len(points)-1}
    todo=[(0,len(points)-1)]
    while todo:
        a,b=todo.pop()
        if b-a<2:continue
        v=points[b]-points[a]
        delta=points[a+1:b]-points[a]
        errors=np.linalg.norm(delta-np.clip(delta@v/max(v@v,1),0,1)[:,None]*v,axis=1)
        j=int(errors.argmax())
        if errors[j]>tolerance:
            k=a+1+j
            keep.add(k)
            todo.extend([(a,k),(k,b)])
    if len(keep)==2 and np.array_equal(points[0],points[-1]):
        return points
    return points[sorted(keep)]
