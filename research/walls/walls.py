"""Trace the perimeter wall system and its connected static placements."""
from pathlib import Path
import itertools
import json
import sys
import numpy as np
from osgeo import ogr
from scipy.spatial.transform import Rotation
from draw import save
from linear import join, JOIN_TOLERANCE
from objects import xyz, rows, world, curve

def line(points):
    g = ogr.Geometry(ogr.wkbLineString)
    for x, y in points:
        g.AddPoint_2D(float(x), float(y))
    return g

def footprint(item):
    bounds = item["LocalBounds"]
    transform = item["WorldTransform"]
    q = transform["Rotation"]
    rotation = Rotation.from_quat([q[k] for k in "XYZW"])
    corners = xyz(bounds["Origin"]) + xyz(bounds["BoxExtent"]) * np.array(list(itertools.product((-1, 1), repeat=3)))
    corners = rotation.apply(corners * xyz(transform["Scale3D"])) + xyz(transform["Translation"])
    return line(corners[:, :2]).ConvexHull(), corners[:, 2].min(), corners[:, 2].max()

def axis(item):
    centre = xyz(item["WorldBounds"]["Origin"])[:2]
    extent = xyz(item["LocalBounds"]["BoxExtent"])
    transform = item["WorldTransform"]
    q = transform["Rotation"]
    direction = Rotation.from_quat([q[k] for k in "XYZW"]).apply(
        extent * np.eye(3)[np.argmax(extent[:2])] * xyz(transform["Scale3D"])
    )[:2]
    return np.array([centre-direction, centre+direction])

def placements(root):
    for path in sorted(Path(root,"collision-evidence").rglob("*.json")):
        yield from json.loads(path.read_text(encoding="utf-8-sig"))

def connected(a,b):
    # Test placement bounds in world coordinates, including vertical overlap.
    return (a[1] <= b[2] + JOIN_TOLERANCE and b[1] <= a[2] + JOIN_TOLERANCE
            and a[0].Distance(b[0]) <= JOIN_TOLERANCE)

def spline_wall_geometry(bounds, openings):
    for kind,name,p in rows:
        if kind != "SplineMeshComponent":
            continue
        mesh = (p.get("StaticMesh") or {}).get("ObjectName","")
        if not mesh.startswith("StaticMesh'SM_Perimeter_Wall"):
            continue
        local = curve(p["SplineParams"], 8)
        m = world(name)
        points = local @ m[:3,:3].T + m[:3,3]
        if "_NDW_Broken_" in mesh:
            openings.append(points[len(points)//2,:2])
        # Expand the spline by the actual transverse bounds where the same
        # mesh is present in the static placement survey.
        b = bounds.get(mesh.split("'")[1])
        if b is None:
            # Centreline alone is conservative if the mesh bounds are absent.
            print("No matching static bounds",mesh,name)
            yield points[:,:2], (line(points[:,:2]), points[:,2].min(), points[:,2].max())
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
        g = ogr.Geometry(ogr.wkbMultiPolygon)
        for i in range(len(local)-1):
            section = corners[:,i:i+2,:].reshape(-1,3)
            g.AddGeometry(line(section[:,:2]).ConvexHull())
        yield points[:,:2], (g.UnionCascaded(), corners[:,:,2].min(),corners[:,:,2].max())

def features():
    items = list(placements(sys.argv[1]))
    bounds = {item["id"]:item["LocalBounds"] for item in items}
    openings = []
    splines = list(spline_wall_geometry(bounds, openings))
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
    frames, all_frames = [], []
    for i,item in enumerate(candidates):
        if item["id"] == "SM_Perimeter_Door_Frame":
            all_frames.append(xyz(item["WorldBounds"]["Origin"])[:2])
            if i in selected:
                frames.append(xyz(item["WorldBounds"]["Origin"])[:2])
        elif i in selected:
            if "_NDW_Broken_" in item["id"]:
                openings.append(axis(item).mean(axis=0))
    leaves = [xyz(i["WorldBounds"]["Origin"])[:2] for i in items if i["id"]=="SM_Perimeter_Door_Gate"]
    distances = np.linalg.norm(np.array(all_frames)[:,None]-leaves,axis=2)
    assert np.all(np.bincount(distances.argmin(0),minlength=len(all_frames))==2)
    # Keep disconnected placements available for inspection, separate from the
    # perimeter system. The native mesh name alone cannot classify their use.
    def disconnected():
        for i in sorted(pending):
            item=candidates[i]
            if item["id"]=="SM_Perimeter_Door_Frame":
                yield "unassociated gate",[[xyz(item["WorldBounds"]["Origin"])[:2]]],"#66dfff",27,"Point"
            else:
                yield "unassociated wall module",[axis(item)],"#ffc376",8,"LineString"
    save("unassociated",disconnected())
    print("Selected static wall modules:",len(selected)-len(frames),"of",len(candidates)-len(all_frames))
    print("Selected wall-connected gate frames:",len(frames),"of",len(all_frames))
    # Connect contiguous module centres to the ends of the native splines.
    from scipy.sparse.csgraph import minimum_spanning_tree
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
        matches=[i for i,shape in enumerate(shapes) if shape[0].Distance(line([end,end]))<=JOIN_TOLERANCE]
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
    from generalize import reduce_line
    for points in join(chains):
        yield "perimeter wall",[reduce_line(points,125)],"#ffc376",8,"LineString"
    for centre in frames:
        yield "perimeter gate",[[centre]],"#66dfff",27,"Point"
    for centre in openings:
        yield "broken wall",[[centre]],"#66dfff",27,"Point"

save("walls",features())
