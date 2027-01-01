"""Read landscape heights from the Gateway collision components."""
from extract_gateway import read_gateway, world, curve
from extract_contours import contours
from decode_gateway_gravel import HEIGHTFIELD_HEADER
from simplify_coverage import simplify
from osgeo import ogr, gdal
import base64
import json
import struct
import sys
from pathlib import Path
import numpy as np

def terrain(root, cooked):
    records = json.loads((root / "game-data.json").read_text(encoding="utf-8-sig"))["collision"]
    runtime = {r["name"].split(" ", 1)[1]: r for r in records}
    origin = np.min([r["position"][:2] for r in records], axis=0)
    q = records[0]["quads"]
    step = np.array(records[0]["scale"][:2]) * records[0]["collisionScale"]
    shape = np.max([np.rint((r["position"][:2] - origin) / step).astype(int) for r in records],axis=0)+q+1
    z = np.full(shape[::-1], np.nan)
    seam = 0
    for item in cooked.values():
        r = runtime.pop(item["component"])
        if not (r["quads"] == q and np.all(np.array(r["scale"][:2])*r["collisionScale"] == step)):
            raise ValueError("Inconsistent terrain scale or dimensions")
        raw = base64.b64decode(item["data"])
        if not raw.startswith(HEIGHTFIELD_HEADER):
            raise ValueError("Unknown Chaos heightfield header")
        n, = struct.unpack_from("<I",raw,len(HEIGHTFIELD_HEADER))
        if not (n == (q+1)**2):
            raise ValueError("Unexpected height sample count")
        sx,sy,sz,lo,hi,w,h,span,unit = struct.unpack_from("<fffddHHdd",raw,len(HEIGHTFIELD_HEADER)+4+n*2)
        if not ((w,h)==(q+1,q+1) and (sx,sy,sz)==(1,1,1) and np.isclose(hi-lo,65535*unit)):
            raise ValueError("Invalid heightfield dimensions or range")
        heights = np.rint(lo + unit*np.frombuffer(raw,"<u2",n,len(HEIGHTFIELD_HEADER)+4).reshape(h,w))
        x,y = np.rint((r["position"][:2]-origin)/step).astype(int)
        tile = z[y:y+h,x:x+w]
        world = heights * (r["scale"][2]/128) + r["position"][2]
        seam = max(seam,np.max(abs(tile-world),initial=0,where=np.isfinite(tile)))
        tile[:] = world
    print(len(records),origin,step,z.shape,np.nanmin(z),np.nanmax(z),"max seam (cm)",seam)
    if not (not runtime and np.isfinite(z).all() and seam < 5):
        raise ValueError("Missing or discontinuous terrain tiles")
    return z, origin, step


def extract(z, origin, step, rows, mud=False, include_mask=False, mask_only=False):
    objects = {name:props for _,name,props in rows}
    mask = np.zeros(z.shape, np.uint8)
    def triangle(a,b,c,code):
        xy=(np.array([a,b,c])[:,:2]-origin)/step
        x,y=np.maximum(0,np.ceil(xy.min(axis=0)).astype(int))
        u,v=np.minimum(z.shape[::-1],np.floor(xy.max(axis=0)).astype(int)+1)
        if x>=u or y>=v:
            return 0
        d=(xy[1:]-xy[0]).T
        if abs(np.linalg.det(d))<1e-10:
            return 0
        coeff=np.linalg.inv(d)
        xx=np.arange(x,u)-xy[0,0]
        yy=np.arange(y,v)[:,None]-xy[0,1]
        s,t=[i*xx+j*yy for i,j in coeff]
        h=a[2]+s*(b[2]-a[2])+t*(c[2]-a[2])
        wet=(s>=-1e-8)&(t>=-1e-8)&(s+t<=1.00000001)&(h>z[y:v,x:u])
        window=mask[y:v,x:u]
        window[wet]=code
        return wet.sum()

    def surface(kind):
        for t,n,p in rows:
            if t!=kind:
                continue
            m=world(n+'.PlaneOverWater', objects)
            # SM_Surface_8x8 extends 50 cm either side of the origin.
            a,b,c,d=np.array([[-50,-50,0],[50,-50,0],[50,50,0],[-50,50,0]])@m[:3,:3].T+m[:3,3]
            if triangle(a,b,c,1)+triangle(a,c,d,1)==0:
                print("No exposed samples",n)

    def rivers():
        for t,n,p in rows:
            if t!="SplineMeshComponent" or not n.startswith("BP_FlowmapRiverSystem"):
                continue
            params=p["SplineParams"]
            m=world(n, objects)
            local=curve(params,64)
            tangent=np.gradient(local[:,:2],axis=0)
            side=tangent[:,::-1]*[-1,1]
            side/=np.linalg.norm(side,axis=1)[:,None]
            # SM_River_PlaneOver has a 625 cm transverse half-extent.
            widths=625*np.linspace(params["StartScale"]["X"],params["EndScale"]["X"],len(local))
            shift=np.column_stack((side*widths[:,None],np.zeros(len(local))))
            left,right=[(local+sign*shift)@m[:3,:3].T+m[:3,3] for sign in (-1,1)]
            for a,b,c,d in zip(left,right,right[1:],left[1:]):
                triangle(a,b,c,2)
                triangle(a,c,d,2)

    def polygons():
        ds=gdal.GetDriverByName("MEM").Create("",mask.shape[1],mask.shape[0])
        x,y=origin-step/2
        ds.SetGeoTransform((x,step[0],0,y,0,step[1]))
        band=ds.GetRasterBand(1)
        band.WriteArray(mask)
        mem=ogr.GetDriverByName("Memory").CreateDataSource("")
        layer=mem.CreateLayer("regions",geom_type=ogr.wkbPolygon)
        layer.CreateField(ogr.FieldDefn("type",ogr.OFTInteger))
        gdal.Polygonize(band,band,layer,0)
        for f in layer:
            name = "mud" if mud else {1:"lake", 2:"river", 3:"swamp"}[f.GetField(0)]
            geom=f.GetGeometryRef().MakeValid()
            stack=[geom]
            while stack:
                g=stack.pop()
                if g.GetGeometryName()=="POLYGON":
                    yield name,[r.GetPoints() for r in g]
                elif g.GetGeometryCount():
                    stack.extend(c.Clone() for c in g)

    if mud:
        surface("BP_AquaticSurface_Mud_C")
        return [rings for _,rings in simplify(list(polygons()),280,step[0],800, mud=True)]
    surface("BP_AquaticSurface_Lake_Swamp_C")
    mask[mask==1]=3
    surface("BP_AquaticSurface_Lake_C")
    rivers()
    if mask_only:
        return mask
    result = [{"type":name, "coordinates":rings} for name,rings in simplify(list(polygons()),1750,step[0],1100)]
    if {p["type"] for p in result} != {"lake", "river", "swamp"}:
        raise ValueError("Incomplete freshwater coverage")
    return (result, mask) if include_mask else result


def write(path, polygons):
    if not polygons:
        raise ValueError(f"No polygons for {path.name}")
    rows = [json.dumps(p, separators=(",", ":")) for p in polygons]
    path.write_text("[\n  " + ",\n  ".join(rows) + "\n]\n", encoding="utf-8", newline="\n")


if __name__ == "__main__":
    gdal.UseExceptions()
    root = Path(sys.argv[1])
    cooked, records = read_gateway(root / "collision-evidence")
    rows = [(r["kind"], r["path"].split("PersistentLevel.")[-1],
             {v["Name"]:v["Tag"] for v in r["props"]}) for r in records if "kind" in r]
    grid = terrain(root, cooked)
    layers = set(sys.argv[3:])
    sea_level = float(sys.argv[2])
    if "freshwater" in layers:
        freshwater, mask = extract(*grid, rows, include_mask=True)
        write(root / "freshwater.json", freshwater)
    if "roads" in layers:
        from extract_roads import routes, connected_network
        if "freshwater" not in layers:
            mask = extract(*grid, rows, mask_only=True)
        network = routes(root, cooked, records, rows, grid, mask, sea_level)
        write(root / "roads.json", connected_network(network))
    if "contours" in layers:
        write(root / "contours.json", contours(grid, sea_level))
    if "mud" in layers:
        write(root / "mud.json", extract(*grid, rows, mud=True))
