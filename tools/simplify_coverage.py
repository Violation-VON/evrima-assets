"""Generalize a polygon coverage while preserving shared edges and regions."""
from ctypes import CDLL, POINTER, byref, c_double, c_int, c_size_t, c_void_p, create_string_buffer, string_at
from ctypes.util import find_library
from collections import defaultdict
from osgeo import ogr
import numpy as np

def collection(polygons):
    coverage = ogr.Geometry(ogr.wkbGeometryCollection)
    for rings in polygons:
        polygon = ogr.Geometry(ogr.wkbPolygon)
        for points in rings:
            ring = ogr.Geometry(ogr.wkbLinearRing)
            for x,y in points:
                ring.AddPoint_2D(float(x),float(y))
            ring.CloseRings()
            polygon.AddGeometry(ring)
        coverage.AddGeometry(polygon)
    return coverage

def rings(geometry):
    return [[np.array(r.GetPoints(),dtype=float) for r in polygon] for polygon in geometry]

def smooth(polygons, radius):
    """Round degree-two corners consistently, including shared category edges."""
    neighbors = defaultdict(set)
    for polygon in polygons:
        for ring in polygon:
            for a,b in zip(ring,ring[1:]):
                a,b = tuple(a),tuple(b)
                neighbors[a].add(b)
                neighbors[b].add(a)
    rounded = {}
    for vertex,adjacent in neighbors.items():
        if len(adjacent)!=2:
            continue
        a,b = map(np.array,sorted(adjacent))
        p = np.array(vertex)
        d1,d2 = a-p,b-p
        l1,l2 = np.linalg.norm(d1),np.linalg.norm(d2)
        trim = min(radius,l1/3,l2/3)
        if trim <= 1:
            continue
        start,end = p+d1*(trim/l1),p+d2*(trim/l2)
        # Move shallow turns along the angle bisector without adding samples.
        if np.linalg.norm((start+end)/2-p)<450:
            path=np.rint([0.6*p+0.2*(start+end)])
        else:
            path=np.rint([start,end])
        rounded[vertex]=(tuple(a),path)
    output=[]
    for polygon in polygons:
        smoothed=[]
        for ring in polygon:
            points=[]
            for a,p in zip(np.roll(ring[:-1],1,axis=0),ring[:-1]):
                v=rounded.get(tuple(p))
                if v is None:
                    points.append(p)
                else:
                    points.extend(v[1] if tuple(a)==v[0] else v[1][::-1])
            points=np.array(points)
            keep=np.r_[True,np.any(np.diff(points,axis=0)!=0,axis=1)]
            points=points[keep]
            smoothed.append(np.vstack([points,points[0]]))
        output.append(smoothed)
    return output

def smooth_mud(polygons, cell_size, spacing):
    """Resample smoothed rings while preserving their original areas."""
    def area(p):
        return abs(np.sum(p[:,0]*np.roll(p[:,1],1)-p[:,1]*np.roll(p[:,0],1)))/2

    def soften(ring):

        p=ring[:-1]
        # Smooth equally spaced samples cyclically. Preserve small patches with
        # at least six samples, even if a coarse simplifier would leave a triangle.
        n=max(6,int(np.ceil(len(p)*cell_size/spacing)))
        q=p.copy()
        for _ in range(6):
            q+=(np.roll(q,1,axis=0)+np.roll(q,-1,axis=0)-2*q)*.2
        arc=np.linspace(0,len(p),n,endpoint=False)
        q=np.array([np.interp(arc,np.arange(len(p)),axis,period=len(p)) for axis in q.T]).T
        centre=q.mean(axis=0)
        q=centre+(q-centre)*np.sqrt(area(p)/max(area(q),1))
        q=np.rint(q)
        return np.vstack([q,q[0]])
    return [[soften(ring) for ring in polygon] for polygon in polygons]

def simplify(features, tolerance, cell_size, radius, mud=False):
    # Node collinear raster edges at the original grid spacing, so adjacent
    # polygons carry identical vertices along shared boundaries.
    source_polygons=[]
    for category, polygon in features:
        noded=[]
        for ring in polygon:
            points=[]
            for a,b in zip(ring,ring[1:]):
                n=round(np.linalg.norm(np.subtract(b,a))/cell_size)
                if n:
                    points.extend(np.linspace(a,b,n,endpoint=False))
            noded.append(np.vstack([points,points[0]]))
        source_polygons.append(noded)

    geos = CDLL(find_library("geos_c") or "geos_c.dll")
    def bind(name, result, *args):
        f = getattr(geos, name)
        f.restype, f.argtypes = result, args
        return f

    ptr = c_void_p
    init = bind("GEOS_init_r",ptr)
    finish = bind("GEOS_finish_r",None,ptr)
    read = bind("GEOSGeomFromWKB_buf_r",ptr,ptr,ptr,c_size_t)
    write = bind("GEOSGeomToWKB_buf_r",ptr,ptr,ptr,POINTER(c_size_t))
    destroy = bind("GEOSGeom_destroy_r",None,ptr,ptr)
    free = bind("GEOSFree_r",None,ptr,ptr)
    valid = bind("GEOSCoverageIsValid_r",c_int,ptr,ptr,c_double,POINTER(ptr))
    generalize = bind("GEOSCoverageSimplifyVW_r",ptr,ptr,ptr,c_double,c_int)
    ctx = init()
    def load(geom):
        wkb=bytes(geom.ExportToWkb())
        return read(ctx,create_string_buffer(wkb),len(wkb))
    def export(g):
        size=c_size_t()
        buffer=write(ctx,g,byref(size))
        try:
            return ogr.CreateGeometryFromWkb(string_at(buffer,size.value))
        finally:
            free(ctx,buffer)

    source = output = None
    try:
        source=load(collection(source_polygons))
        if not source or valid(ctx,source,0,None)!=1:
            raise ValueError("Invalid source polygon coverage")
        output=generalize(ctx,source,tolerance,0)
        if not output or valid(ctx,output,0,None)!=1:
            raise ValueError("Invalid simplified polygon coverage")
        base=export(output)
        if not (base.GetGeometryCount()==len(features)):
            raise ValueError("Polygon count changed during simplification")
        base_rings=rings(base)
        # Validate rounding and adjacency after rounding to game centimetres.
        # If rounding violates the coverage, reduce the smoothing radius.
        for factor in ((1,0.8,0.6,0) if mud else (1,0.5,0.25,0.125,0)):
            if mud:
                candidate=collection(smooth_mud(source_polygons,cell_size,radius*factor) if factor else base_rings)
            else:
                candidate=collection(smooth(base_rings,radius*factor))
            g=load(candidate)
            acceptable=g and valid(ctx,g,0,None)==1 and all(p.IsValid() and not p.IsEmpty() for p in candidate)
            if g:
                destroy(ctx,g)
            if acceptable:
                print("Surface smoothing parameter (cm):",radius*factor)
                break
        else:
            raise ValueError("Invalid rounded coverage")
        for i,(category,original) in enumerate(features):
            polygon=candidate.GetGeometryRef(i)
            if not (polygon.GetGeometryName()=="POLYGON" and polygon.GetGeometryCount()==len(original)):
                raise ValueError("Polygon type or hole count changed")
            yield category,[np.rint(r.GetPoints()).astype(int).tolist() for r in polygon]
    finally:
        if source: destroy(ctx,source)
        if output: destroy(ctx,output)
        finish(ctx)
