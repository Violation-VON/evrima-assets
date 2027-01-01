"""Extract Gateway collision and perimeter data from the current server archives."""
import json
import numpy as np
from pathlib import Path
import os
import shutil

def extract_gateway(work, paks, mappings, keys, run, cfg):
    cli = Path(os.environ["EVRIMA_CLI"])
    base = [cli, "-i", paks, "-g", cfg["engine"], "-m", mappings]
    for key in keys:
        base.extend(["-k", key])
    logs = work / "logs"
    listing = run([*base, "-l", "-p", "*.umap"], cwd=cli.parent, timeout=300,
                  log=logs / "gateway-packages.log", quiet=True)
    maps = sorted(set(line.strip() for line in listing.splitlines()
                      if line.strip().lower().endswith(".umap") and "/gateway/" in line.lower()))
    if not maps:
        raise ValueError("No Gateway map packages discovered")
    print(f"Discovered {len(maps)} Gateway map packages", flush=True)
    package_list = work / "gateway-packages.txt"
    package_list.write_text("\n".join(maps) + "\n", encoding="utf-8")
    out = work / "collision-evidence"
    shutil.rmtree(out, ignore_errors=True)
    out.mkdir()
    run([*base, "-c", package_list, "-o", out, "-y", "-f", "evrima-collision"],
        cwd=cli.parent, timeout=900, log=logs / "gateway-collision.log", quiet=True)
    return read_gateway(out)

def read_gateway(out):
    cooked = {}
    records = []
    for path in sorted(out.rglob("*.json")):
        for row in json.loads(path.read_text(encoding="utf-8-sig")):
            if "component" not in row:
                records.append(row)
                continue
            name = row["component"]
            if name in cooked:
                raise ValueError(f"Duplicate cooked collision component: {name}")
            cooked[name] = row
    return cooked, records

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


def ocean_elevation(objects):
    height = float(world("BP_AquaticSurfaceOcean.PlaneOverWater", objects)[2, 3])
    if not np.isfinite(height):
        raise ValueError("Invalid ocean elevation")
    return int(height) if height.is_integer() else height
