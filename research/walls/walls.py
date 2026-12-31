"""Perimeter wall splines, static modules, and gate positions."""
from pathlib import Path
import json
import sys
import numpy as np
from scipy.spatial.transform import Rotation
from draw import save
from linear import lines
from objects import xyz,world,rows

def placements():
    for path in sorted(Path(sys.argv[1],"collision-evidence").rglob("*.json")):
        yield from json.loads(path.read_text(encoding="utf-8-sig"))

def features():
    yield from lines("SM_Perimeter_Wall","perimeter spline","#ffc376",8)
    frames,leaves=[],[]
    for item in placements():
        mesh=item["id"]
        centre=xyz(item["WorldBounds"]["Origin"])[:2]
        if mesh=="SM_Perimeter_Door_Frame":
            frames.append(centre)
        elif mesh=="SM_Perimeter_Door_Gate":
            leaves.append(centre)
        elif mesh.startswith("SM_Perimeter_Wall"):
            bounds=item["LocalBounds"]
            transform=item["WorldTransform"]
            q=transform["Rotation"]
            rotation=Rotation.from_quat([q[k] for k in "XYZW"])
            extent=xyz(bounds["BoxExtent"])
            axis=np.eye(3)[np.argmax(extent[:2])]
            direction=rotation.apply(extent*axis*xyz(transform["Scale3D"]))[:2]
            yield "static wall bounds",[[centre-direction,centre+direction]],"#f59b77",8,"LineString"
    distances=np.linalg.norm(np.array(frames)[:,None]-leaves,axis=2)
    assert np.all(np.bincount(distances.argmin(0),minlength=len(frames))==2)
    for centre in frames:
        yield "perimeter gate",[[centre]],"#66dfff",27,"Point"
    for t,n,p in rows:
        if t=="BP_ChainLinkGate_C":
            yield "chain-link gate",[[world(n+".DefaultSceneRoot")[:2,3]]],"#e6aafa",18,"Point"

save("walls",features())
