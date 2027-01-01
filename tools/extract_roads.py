"""Extract Gateway roads, paths, bridges, and tunnels."""
import json
from collections import Counter

import numpy as np
from scipy.spatial.transform import Rotation

from decode_gateway_gravel import decode
from extract_gateway import xyz, curve, world
from gateway_lines import join, reduce_line
from road_corridors import corridors


def materials(root, cooked):
    native = {r["name"].split(" ",1)[1]:r for r in json.loads((root/"game-data.json").read_text(encoding="utf-8-sig"))["collision"]}
    names = sorted({m.split(".")[-1] for r in native.values() for m in r["materials"]})
    origin = np.min([r["position"][:2] for r in native.values()],axis=0)
    steps = {tuple(np.array(r["scale"][:2])*r["collisionScale"]) for r in native.values()}
    if len(steps) != 1:
        raise ValueError("Inconsistent material grid spacing")
    step = np.array(steps.pop())
    shape = np.max([np.rint((r["position"][:2]-origin)/step).astype(int)+r["quads"] for r in native.values()],axis=0)
    grid = np.full(shape[::-1],255,np.uint8)
    for record in cooked.values():
        r = native.pop(record["component"])
        quads = r["quads"]
        x,y = np.rint((r["position"][:2]-origin)/step).astype(int)
        if record["materials"] != [m.split(" ",1)[1] for m in r["materials"]]:
            raise ValueError("Collision material order mismatch")
        codes = np.full(256,255,np.uint8)
        for i,m in enumerate(record["materials"]):
            codes[i] = names.index(m.split(".")[-1])
        grid[y:y+quads,x:x+quads] = codes[np.frombuffer(decode(record,quads),np.uint8).reshape(quads,quads)]
    if native:
        raise ValueError("Missing landscape materials")
    return grid, origin, step, names


def named_segments(prefix, rows, objects):
    for kind, name, p in rows:
        if kind != "SplineMeshComponent":
            continue
        mesh = (p.get("StaticMesh") or {}).get("ObjectName", "")
        if not mesh.startswith("StaticMesh'" + prefix):
            continue
        m = world(name, objects)
        points = curve(p["SplineParams"], 8) @ m[:3, :3].T + m[:3, 3]
        yield name, points[:, :2]

def landscape(data, rows, objects):
    grid, origin, step, names = data
    native = list(named_segments("SplineEditorMesh", rows, objects))
    chains = list(join([p for n,p in native],with_sources=True))
    ids = {native[j][0]:i for i,(_,src) in enumerate(chains) for j in src}
    centers = [Counter() for _ in chains]
    def material(points):
        xy = np.floor((points-origin)/step).astype(int)
        if np.any(xy < 0) or np.any(xy >= grid.shape[::-1]):
            raise ValueError("Landscape spline outside material grid")
        return [names[k] if k<len(names) else "unassigned" for k in grid[xy[:,1],xy[:,0]]]
    ambiguous = 0
    for kind,name,p in rows:
        if kind!="LandscapeSplineSegment":
            continue
        refs = {r["ObjectName"].split("PersistentLevel.")[-1].rstrip("'") for r in p.get("LocalMeshComponents",[]) if r}
        linked = {ids[r] for r in refs if r in ids}
        if len(linked)!=1:
            ambiguous += len(linked)>1
            continue
        i = linked.pop()
        m = world(name.rsplit(".",1)[0], objects)
        def pos(key):
            return (np.array([xyz(q[key]) for q in p["Points"]])@m[:3,:3].T+m[:3,3])[:,:2]
        centers[i].update(material(pos("Center")))
    print("Omitted ambiguous segments:",ambiguous)
    for (points,_),counts in zip(chains,centers):
        material = max(sorted(counts),key=counts.get,default=None)
        yield material, np.rint(points).astype(int)


def bridges(records):
    ends = []
    for obj in records:
        if obj.get("id") != "SM_Bridge_Heavy_End":
            continue
        t = obj["WorldTransform"]
        q = t["Rotation"]
        axis = Rotation.from_quat([q[k] for k in "XYZW"]).as_matrix()[:2,0]
        axis /= np.linalg.norm(axis)
        bounds = obj["LocalBounds"]
        half = bounds["BoxExtent"]["Y"]*abs(t["Scale3D"]["Y"])
        ends.append((xyz(obj["WorldBounds"]["Origin"])[:2],axis,half))
    # Require reciprocal, facing end pieces whose axes intersect each other's deck width.
    partners = {}
    for i,(p,u,w) in enumerate(ends):
        options = []
        for j,(q,v,h) in enumerate(ends):
            delta = q-p
            if u@v >= 0 or delta@u <= 0 or delta@v >= 0:
                continue
            if np.linalg.norm(delta-u*(delta@u)) <= h and np.linalg.norm(delta-v*(delta@v)) <= w:
                options.append((np.linalg.norm(delta),j))
        if options:
            partners[i] = min(options)[1]
    for i,j in partners.items():
        if i<j and partners.get(j)==i:
            yield "bridge",[ends[i][0],ends[j][0]]

def tunnels(rows, objects):
    curves=[]
    for kind,name,p in rows:
        if kind!="SplineComponent" or not name.startswith("BP_Tunnel_Spline_C"):
            continue
        m=world(name, objects)
        points=p["SplineCurves"]["Position"]["Points"]
        samples=[]
        for a,b in zip(points,points[1:]):
            params=dict(StartPos=a["OutVal"],EndPos=b["OutVal"],StartTangent=a["LeaveTangent"],EndTangent=b["ArriveTangent"])
            samples.extend(curve(params,32)[:-1])
        samples.append(xyz(points[-1]["OutVal"]))
        curves.append(np.array(samples)@m[:3,:3].T+m[:3,3])

    # Join facing blueprint sections across short gaps at the same elevation.
    while curves:
        line=curves.pop(0)
        for side in (1,-1):
            line=line[::side]
            while curves:
                choices=[]
                for i,other in enumerate(curves):
                    for direction in (1,-1):
                        q=other[::direction]
                        gap=q[0]-line[-1]
                        length=np.linalg.norm(gap)
                        if length>2000 or abs(gap[2])>100:
                            continue
                        if all(v@gap>=.95*length*np.linalg.norm(v)
                               for v in (line[-1]-line[-2],q[1]-q[0])):
                            choices.append((length,i,direction))
                if not choices:break
                length,i,direction=min(choices)
                q=curves.pop(i)[::direction]
                line=np.vstack((line,q[1:] if length<1 else q))
            line=line[::side]
        yield "tunnel",line[:,:2]

def originals(records, rows, objects, landscape_lines):
    for line in join(p for _,p in named_segments("SM_Pine_Dirt_Road", rows, objects)):
        yield "road", line
    for material, line in landscape_lines:
        if material in ("PM_Dirt", "PM_Forest", "PM_Gravel"):
            yield "cavePath" if material == "PM_Gravel" else "road", line
    yield from bridges(records)
    yield from tunnels(rows, objects)
    # Blueprint tunnels already use their parent curves. Landscape tunnels only expose mesh sections.
    def sections():
        for kind,name,p in rows:
            if kind!="SplineMeshComponent" or not name.startswith("LandscapeSplineMeshesActor_"):
                continue
            if not (p.get("StaticMesh") or {}).get("ObjectName","").startswith("StaticMesh'SM_GUTS_Tunnel_"):
                continue
            m=world(name, objects)
            yield (curve(p["SplineParams"],8)@m[:3,:3].T+m[:3,3])[:,:2]
    for line in join(sections()):
        yield "tunnel",line

def features(original):
    portals=[(a[0],a[1]) for layer,points in original if layer=="tunnel"
             for a in (points,points[::-1])]
    for layer,points in original:
        line=reduce_line(points,125)
        if layer=="road" and portals:
            for side in (1,-1):
                line=line[::side]
                q,next_point=min(portals,key=lambda pair:np.linalg.norm(pair[0]-line[0]))
                gap=q-line[0]
                distance=np.linalg.norm(gap)
                def aligned(v):
                    return gap@v>0.85*distance*np.linalg.norm(v)
                # Extend only mutually aligned approaches, leaving tunnel curves untouched.
                if 0<distance<=3500 and aligned(line[0]-line[1]) and aligned(next_point-q):
                    line=np.vstack((q,line))
                line=line[::side]
        yield {"type":layer, "coordinates":np.rint(line).astype(int).tolist()}


def routes(root, cooked, records, rows, grid, mask):
    objects = {name:props for _,name,props in rows}
    z,origin,step = grid
    sea_level = world("BP_AquaticSurfaceOcean.PlaneOverWater", objects)[2,3]
    wet = (mask != 0) | (z < sea_level)
    data = materials(root, cooked)
    if not np.allclose(origin,data[1]) or not np.allclose(step,data[2]):
        raise ValueError("Material and elevation grids are misaligned")
    lines = list(landscape(data, rows, objects))
    network = list(features(list(originals(records, rows, objects, lines))))
    if not lines or not {"road", "bridge", "tunnel"}.issubset({r["type"] for r in network}):
        raise ValueError("Missing Gateway spline or bridge records")
    footprints = [{"type":"spline", "coordinates":p} for _,p in lines]
    traced = list(corridors(data, network, footprints, wet))
    return network + [{"type":kind, "coordinates":np.rint(p).astype(int).tolist()} for kind,p in traced]

def connected_network(routes):
    """Preserve forks and make road contacts explicit before joining continuations."""
    from scipy.spatial import cKDTree

    roads = [r["coordinates"] for r in routes if r["type"] == "road"]
    if not roads:
        raise ValueError("No Gateway roads")
    tips = np.unique([tip for line in roads for tip in (line[0], line[-1])], axis=0)
    tree = cKDTree(tips)
    lines = []
    junctions = set()
    for points in roads:
        line = [points[0]]
        for a,b in zip(points,points[1:]):
            delta = np.subtract(b,a)
            if not delta.any():
                continue
            # Rounding an interpolated point to centimetres moves it by at most sqrt(0.5) cm.
            hits = []
            for i in tree.query_ball_point(np.add(a,b)/2, np.linalg.norm(delta)/2 + 1):
                offset = tips[i] - a
                fraction = (offset @ delta) / (delta @ delta)
                if 0 < fraction < 1 and np.linalg.norm(offset - fraction*delta) <= np.sqrt(0.5):
                    hits.append((fraction, tips[i].tolist()))
            line.extend(p for _,p in sorted(hits))
            line.append(b)
        junctions.update(map(tuple,line[1:-1]))
        lines.append(line)
    result = [{"type":"road","coordinates":np.rint(p).astype(int).tolist()}
              for p in join(lines, junctions=junctions)]
    result.extend(r for r in routes if r["type"] != "road")
    return result
