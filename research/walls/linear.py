"""Sample cooked landscape spline meshes in their parent world transforms."""
import numpy as np
from objects import rows,world,curve

def lines(prefix,category,colour,width):
    for kind,name,p in rows:
        if kind != "SplineMeshComponent":
            continue
        mesh = (p.get("StaticMesh") or {}).get("ObjectName","")
        if not mesh.startswith("StaticMesh'"+prefix):
            continue
        m = world(name)
        points = curve(p['SplineParams'],8)@m[:3,:3].T+m[:3,3]
        yield category,[points[:,:2]],colour,width,"LineString"
