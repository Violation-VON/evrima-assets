"""Extract Gateway perimeter walls, gate frames and broken sections."""
import itertools
import json

import numpy as np
from scipy.spatial import ConvexHull, cKDTree
from scipy.spatial.transform import Rotation
from scipy.sparse.csgraph import minimum_spanning_tree

JOIN_TOLERANCE = 1  # cm

def xyz(p):
    return np.array([p[k] for k in "XYZ"])

def matrix(p):
    from math import radians,cos,sin
    a,b,c = [radians(p.get("RelativeRotation",{}).get(k,0)) for k in ("Yaw","Pitch","Roll")]
    z = np.array([[cos(a),-sin(a),0],[sin(a),cos(a),0],[0,0,1]])
    y = np.array([[cos(b),0,-sin(b)],[0,1,0],[sin(b),0,cos(b)]])
    x = np.array([[1,0,0],[0,cos(c),sin(c)],[0,-sin(c),cos(c)]])
    m = np.eye(4)
    m[:3,:3] = z@y@x
    if "RelativeScale3D" in p:
        m[:3,:3] *= xyz(p["RelativeScale3D"])
    if "RelativeLocation" in p:
        m[:3,3] = xyz(p["RelativeLocation"])
    return m

def world(name, objects):
    p = objects[name]
    m = matrix(p)
    if p.get("AttachParent"):
        parent = p["AttachParent"]["ObjectName"].split("PersistentLevel.")[-1].rstrip("'")
        m = world(parent, objects)@m
    return m

def curve(p,steps):
    t = np.linspace(0,1,steps+1)[:,None]
    return (1-t)**2*((1+2*t)*xyz(p['StartPos'])+t*xyz(p['StartTangent'])) + t**2*((3-2*t)*xyz(p['EndPos'])+(t-1)*xyz(p['EndTangent']))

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


def hull(points):
    return points[ConvexHull(points).vertices]


def overlaps(a, b):
    """Test convex footprints using their separating axes."""
    for polygon in (a, b):
        edges = np.roll(polygon, 1, axis=0) - polygon
        axes = edges[:, ::-1] * [-1, 1]
        axes /= np.maximum(np.linalg.norm(axes, axis=1)[:, None], 1e-12)
        u, v = a @ axes.T, b @ axes.T
        if np.any(u.max(0) + JOIN_TOLERANCE < v.min(0)) or np.any(v.max(0) + JOIN_TOLERANCE < u.min(0)):
            return False
    return True


def shape(parts, z):
    points = np.vstack(parts)
    return parts, z.min(), z.max(), points.min(0), points.max(0)


def connected(a, b):
    if a[1] > b[2] + JOIN_TOLERANCE or b[1] > a[2] + JOIN_TOLERANCE:
        return False
    if np.any(a[3] > b[4] + JOIN_TOLERANCE) or np.any(b[3] > a[4] + JOIN_TOLERANCE):
        return False
    return any(overlaps(p, q) for p in a[0] for q in b[0])


def footprint(item):
    bounds = item["LocalBounds"]
    transform = item["WorldTransform"]
    q = transform["Rotation"]
    rotation = Rotation.from_quat([q[k] for k in "XYZW"])
    corners = xyz(bounds["Origin"]) + xyz(bounds["BoxExtent"]) * np.array(list(itertools.product((-1, 1), repeat=3)))
    corners = rotation.apply(corners * xyz(transform["Scale3D"])) + xyz(transform["Translation"])
    return shape([hull(corners[:, :2])], corners[:, 2])

def axis(item):
    centre = xyz(item["WorldBounds"]["Origin"])[:2]
    extent = xyz(item["LocalBounds"]["BoxExtent"])
    transform = item["WorldTransform"]
    q = transform["Rotation"]
    direction = Rotation.from_quat([q[k] for k in "XYZW"]).apply(
        extent * np.eye(3)[np.argmax(extent[:2])] * xyz(transform["Scale3D"])
    )[:2]
    return np.array([centre-direction, centre+direction])

def spline_wall_geometry(bounds, openings, objects):
    for name,p in objects.items():
        mesh = (p.get("StaticMesh") or {}).get("ObjectName","")
        if not mesh.startswith("StaticMesh'SM_Perimeter_Wall"):
            continue
        local = curve(p["SplineParams"], 8)
        m = world(name, objects)
        points = local @ m[:3,:3].T + m[:3,3]
        if "_NDW_Broken_" in mesh:
            openings.append(points[len(points)//2,:2])
        # Expand the spline by the actual transverse bounds where the same
        # mesh is present in the static placement survey.
        b = bounds.get(mesh.split("'")[1])
        if b is None:
            # Centreline alone is conservative if the mesh bounds are absent.
            print("No matching static bounds",mesh,name)
            yield points[:,:2], shape([points[i:i+2,:2] for i in range(len(points)-1)], points[:,2])
            continue
        params = p["SplineParams"]
        alpha = np.linspace(0, 1, len(local))
        if p.get("bSmoothInterpRollScale", False):
            alpha = alpha**2*(3-2*alpha)
        def value(key, axis=None, default=0):
            a,b = (params.get(k+key) for k in ("Start", "End"))
            if axis is not None:
                a = a.get(axis, default) if a is not None else default
                b = b.get(axis, default) if b is not None else default
            a = default if a is None else a
            b = default if b is None else b
            return a+(b-a)*alpha
        lateral_scale = value("Scale","X",1)
        vertical_scale = value("Scale","Y",1)
        tangent = np.gradient(local, axis=0)
        tangent /= np.linalg.norm(tangent, axis=1)[:,None]
        up = xyz(p.get("SplineUpDir", {"X":0,"Y":0,"Z":1}))
        side = np.cross(up,tangent)
        side /= np.linalg.norm(side,axis=1)[:,None]
        up = np.cross(tangent,side)
        roll = value("Roll")
        rolled_side = side*np.cos(roll)[:,None]+up*np.sin(roll)[:,None]
        rolled_up = -side*np.sin(roll)[:,None]+up*np.cos(roll)[:,None]
        offset = side*value("Offset","X")[:,None]+up*value("Offset","Y")[:,None]
        lo = xyz(b["Origin"]) - xyz(b["BoxExtent"])
        hi = xyz(b["Origin"]) + xyz(b["BoxExtent"])
        projected = []
        for y,z in itertools.product((lo[1],hi[1]),(lo[2],hi[2])):
            shift = rolled_side*(y*lateral_scale)[:,None]+rolled_up*(z*vertical_scale)[:,None]+offset
            projected.append((local+shift)@m[:3,:3].T+m[:3,3])
        corners = np.array(projected)
        parts = []
        for i in range(len(local)-1):
            section = corners[:,i:i+2,:].reshape(-1,3)
            parts.append(hull(section[:,:2]))
        yield points[:,:2], shape(parts, corners[:,:,2])

def geometry(items, objects):
    bounds = {item["id"]:item["LocalBounds"] for item in items}
    openings = []
    splines = list(spline_wall_geometry(bounds, openings, objects))
    candidates = [i for i in items if i["id"].startswith("SM_Perimeter_Wall") or i["id"]=="SM_Perimeter_Door_Frame"]
    footprints = [footprint(i) for i in candidates]
    pending = set(range(len(candidates)))
    selected = {i for i,f in enumerate(footprints) if any(connected(f,s) for _,s in splines)}
    pending -= selected
    active = list(selected)
    while active:
        i = active.pop()
        adjacent = {j for j in pending if connected(footprints[i],footprints[j])}
        pending -= adjacent
        selected |= adjacent
        active.extend(adjacent)
    walls = [p for p,s in splines]
    frames = []
    for i,item in enumerate(candidates):
        if item["id"] == "SM_Perimeter_Door_Frame":
            if i in selected:
                frames.append(xyz(item["WorldBounds"]["Origin"])[:2])
        elif i in selected:
            if "_NDW_Broken_" in item["id"]:
                openings.append(axis(item).mean(axis=0))
    # Connect contiguous module centres to the ends of the native splines.
    chains=list(join(walls))
    centres=[xyz(candidates[i]["WorldBounds"]["Origin"])[:2] for i in sorted(selected)]
    shapes=[footprints[i] for i in sorted(selected)]
    count=len(centres)
    ends=[p for chain in chains for p in (chain[0],chain[-1])]
    centres.extend(ends)
    weights=np.zeros((len(centres),len(centres)))
    for i,shape in enumerate(shapes):
        for j in range(i):
            if connected(shape,shapes[j]):
                weights[i,j]=max(1,np.linalg.norm(centres[i]-centres[j]))
    for k,end in enumerate(ends):
        matches=[i for i,shape in enumerate(shapes) if overlaps(shape[0][0], end[None,:])]
        if matches:
            i=min(matches,key=lambda j:np.linalg.norm(centres[j]-end))
            weights[count+k,i]=max(1,np.linalg.norm(centres[i]-end))
    links=minimum_spanning_tree(weights).tocoo()
    attached=set(links.row)|set(links.col)
    for i,j in zip(links.row,links.col):
        if weights[i,j]>1 or weights[j,i]>1:
            chains.append(np.array([centres[i],centres[j]]))
    for k,i in enumerate(sorted(selected)):
        if k not in attached and candidates[i]["id"]!="SM_Perimeter_Door_Frame":
            chains.append(axis(candidates[i]))

    def coordinates(points):
        return np.rint(points).astype(int).tolist()

    if not splines or not frames or not openings:
        raise ValueError("Incomplete Gateway perimeter geometry")
    return {
        "walls": [coordinates(reduce_line(points, 125)) for points in join(chains)],
        "gates": coordinates(frames),
        "breaks": coordinates(openings),
    }


def extract_walls(records, stage, manifest):
    items = []
    objects = {}
    for entry in records:
        if "id" in entry:
            items.append(entry)
        else:
            name = entry["path"].split("PersistentLevel.")[-1]
            objects[name] = {v["Name"]: v["Tag"] for v in entry["props"]}
    result = geometry(items, objects)
    path = stage / "walls.json"
    lines = []
    for key, values in result.items():
        rows = ",\n".join("    " + json.dumps(row, separators=(",", ":")) for row in values)
        lines.append(f'  "{key}": [\n{rows}\n  ]')
    path.write_text("{\n" + ",\n".join(lines) + "\n}\n", encoding="utf-8", newline="\n")
    manifest["data"]["walls"] = path.name
    manifest["files"].append({"path": path.name, "bytes": path.stat().st_size,
                              "source_path": "Gateway perimeter spline meshes and FastGeo placements"})
    manifest["counts"][".json"] += 1
