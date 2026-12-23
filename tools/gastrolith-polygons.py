"""Generate rounded map polygons from the lossless gastrolith collision grid."""
import json
import sys
from pathlib import Path

import contourpy
import numpy as np
from scipy import ndimage

MINIMUM_CELLS = 9
CLOSING_RADIUS = 10 / 1.5
SIGMA = 5 / 1.5
# A small spacing tolerance removes visually redundant points, not corners.
SIMPLIFY = 1 / 1.5

def ring_area(ring):
    return abs(np.sum(ring[:,0]*np.roll(ring[:,1],-1)-ring[:,1]*np.roll(ring[:,0],-1))) / 2

def simplify_open(pts, tolerance):
    keep = {0, len(pts)-1}
    work = [(0,len(pts)-1)]
    while work:
        a,b = work.pop()
        if b-a < 2:
            continue
        v = pts[b]-pts[a]
        d = pts[a+1:b]-pts[a]
        norm = v@v
        f = np.clip(d@v/norm,0,1) if norm else np.zeros(len(d))
        ds = np.sum((d-f[:,None]*v)**2,axis=1)
        j = int(np.argmax(ds))
        if ds[j] > tolerance*tolerance:
            k = a+j+1
            keep.add(k)
            work.extend([(a,k),(k,b)])
    return pts[sorted(keep)]

def smooth_ring(pts):
    # Split the closed ring across its diameter from the first point.
    j = int(np.argmax(np.sum((pts-pts[0])**2,axis=1)))
    out = np.concatenate((simplify_open(pts[:j+1],SIMPLIFY)[:-1],
                          simplify_open(np.concatenate((pts[j:],pts[:1])),SIMPLIFY)[:-1]))
    if len(out)<3:
        out=pts
    # Round off the remaining angles, using real polygon vertices.
    next_pts = np.roll(out,-1,axis=0)
    length = np.linalg.norm(next_pts-out,axis=1)
    fraction = np.minimum(.25, (4 / 1.5) / np.maximum(length,1e-12))[:,None]
    out = np.stack((out+(next_pts-out)*fraction,next_pts-(next_pts-out)*fraction),axis=1).reshape(-1,2)
    return np.round(out,3)

def convert(data):
    if data["cellSize"] != [150, 150]:
        raise ValueError("Expected 1.5 m grid cells")
    width,height=data["size"]
    mask=np.zeros((height,width),dtype=bool)
    for y,spans in data["rows"]:
        for a,b in spans:
            mask[y,a:b]=True
    labels,n=ndimage.label(mask)
    sizes=np.bincount(labels.ravel())
    boxes=ndimage.find_objects(labels)
    r=int(np.ceil(CLOSING_RADIUS))
    gy,gx=np.mgrid[-r:r+1,-r:r+1]
    disk=gx*gx+gy*gy<=CLOSING_RADIUS**2
    polygons=[]
    padding=2*r+int(4*SIGMA)+3
    for i,box in enumerate(boxes,1):
        if sizes[i]<MINIMUM_CELLS:
            continue
        ys,xs=box
        patch=np.pad(labels[box]==i,padding)
        closed=ndimage.binary_closing(patch,structure=disk)|patch
        # Smooth signed distance, rather than blur a binary colour mask.
        distance=ndimage.distance_transform_edt(closed)-ndimage.distance_transform_edt(~closed)
        # Adapt the smoothing to patches too thin to survive a 5 m Gaussian.
        for sigma in (SIGMA,SIGMA/2,SIGMA/4,0):
            field=ndimage.gaussian_filter(distance,sigma) if sigma else distance
            if (field>0).sum()>=max(1,sizes[i]*.80):
                break
        # Marching squares traces the actual interpolated zero level.
        cg=contourpy.contour_generator(z=field,fill_type="OuterOffset",corner_mask=False)
        points,offsets=cg.filled(0,float("inf"))
        for coords,starts in zip(points,offsets):
            rings=[]
            for j in range(len(starts)-1):
                ring=coords[starts[j]:starts[j+1]-1]
                if j and ring_area(ring)<MINIMUM_CELLS:
                    continue
                ring += np.array([xs.start-padding+.5,ys.start-padding+.5])
                rings.append([[int(v) if v.is_integer() else v for v in point] for point in smooth_ring(ring).tolist()])
            if rings:
                polygons.append(rings)
    return {"origin":data["origin"],"cellSize":data["cellSize"],"size":data["size"],
            "tolerance":100,"minimumArea":202500,"closingRadius":1000,"smoothingSigma":500,"polygons":polygons}

if __name__=="__main__":
    data=json.loads(Path(sys.argv[1]).read_text())
    output=convert(data)
    print(json.dumps(output,separators=(",",":")))
