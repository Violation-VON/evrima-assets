"""Render native Gateway XY coordinates with positive Y down."""
import json
from pathlib import Path
import numpy as np

def save(name,features):
    out = Path(name)
    out.mkdir(exist_ok=True)
    stats = {}
    with (out / "preview.svg").open("w") as f, (out / "geometry.json").open("w") as data:
        print('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8128 8128" width="1600" height="1600"><rect width="100%" height="100%" fill="#111923"/>',file=f)
        print('[',file=data)
        for i,(category,coords,colour,width,kind) in enumerate(features):
            parts = [np.rint(p).astype(int) for p in coords]
            if not parts or any(len(p)==0 for p in parts):
                raise ValueError(category)
            info = stats.setdefault(str(category),[0,0,0])
            info[0]+=1
            info[1]+=sum(map(len,parts))
            if kind=="LineString":
                info[2]+=np.linalg.norm(np.diff(parts[0],axis=0),axis=1).sum()/100000
            if kind=="Polygon":
                for j,p in enumerate(parts):
                    x,y=p.T
                    info[2]+=(1 if j==0 else -1)*abs(x@np.roll(y,1)-y@np.roll(x,1))/2e10
            values = [p.tolist() for p in parts]
            geom = values if kind=="Polygon" else values[0] if kind=="LineString" else values[0][0]
            print(',' if i else '',json.dumps(dict(layer=category,type=kind,coordinates=geom),separators=(',',':')),file=data)
            paths = [np.round(p/150+4064,1) for p in parts]
            if kind=="Point":
                x,y=paths[0][0]
                print(f'<circle cx="{x}" cy="{y}" r="{width}" fill="{colour}"/>',file=f)
            else:
                d=''.join('M'+' '.join(f'{x:g},{y:g}' for x,y in p)+('Z' if kind=="Polygon" else '') for p in paths)
                fill=colour if kind=="Polygon" else 'none'
                print(f'<path d="{d}" fill="{fill}" fill-rule="evenodd" stroke="{colour}" stroke-width="{width}" stroke-linejoin="round" stroke-linecap="round"/>',file=f)
        print(']',file=data)
        print('</svg>',file=f)
    print(name,stats)
