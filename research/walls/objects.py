"""Read the Gateway component survey. Keep UE object paths unique within the persistent level."""
import json
from pathlib import Path
import numpy as np

def compact(root):
    for file in sorted(Path(root,"collision-evidence").rglob("*.json")):
        for obj in json.loads(file.read_text(encoding="utf-8-sig")):
            if "kind" not in obj or obj["kind"] not in {
                "SceneComponent","StaticMeshComponent","SplineComponent","SplineMeshComponent",
                "BoxComponent","LandscapeSplinesComponent","BP_ChainLinkGate_C","BP_AquaticSurface_Mud_C",
                "BP_AquaticSurface_Lake_C","BP_AquaticSurface_Lake_Swamp_C","BP_FlowmapRiverSystem_C"
            }:
                continue
            path = obj["path"].split("PersistentLevel.")[-1]
            yield obj["kind"],path,{v["Name"]:v["Tag"] for v in obj["props"]}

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

def world(name):
    p = objects[name]
    m = matrix(p)
    if p.get("AttachParent"):
        parent = p["AttachParent"]["ObjectName"].split("PersistentLevel.")[-1].rstrip("'")
        m = world(parent)@m
    return m

def curve(p,steps):
    t = np.linspace(0,1,steps+1)[:,None]
    return (1-t)**2*((1+2*t)*xyz(p['StartPos'])+t*xyz(p['StartTangent'])) + t**2*((3-2*t)*xyz(p['EndPos'])+(t-1)*xyz(p['EndTangent']))

if __name__=="__main__":
    import sys
    with open("components.jsonl","w") as f:
        for record in compact(sys.argv[1]):
            print(json.dumps(record,separators=(",",":")),file=f)
else:
    rows = [json.loads(l) for l in open("components.jsonl")]
    objects = {n:p for t,n,p in rows}
