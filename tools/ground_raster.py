"""Experimental multi-surface raster of composed Gateway root USD render meshes.

The output is NOT a collision or navigation map. Native UE coordinates in cm.
"""
from __future__ import annotations

import argparse
import collections
import json
import math
import struct
from pathlib import Path

import numpy as np
from numba import njit
from pxr import Sdf, Usd, UsdGeom

EMPTY = np.int32(-2147483648)
LAYERS = 8
TILE = 128
QUANTUM = 10  # centimetres
MIN_UP = 0.35
# Exclude obvious non-ground geometry. Name heuristics are not collision flags.
SKIP = ('hlod', 'foliage', 'grass', 'water', 'ocean', 'river', 'splinewater',
        'tree', 'bush', 'shrub', 'leaf', 'leaves', 'fern', 'skelroot', 'particle',
        'decal', 'cloud', 'sky', 'volumetric', 'trigger')


@njit(cache=True)
def raster(points, faces, normals, grid, overflow, x0, y0, step):
    ny, nx, capacity = grid.shape
    for f in faces:
        a, b, c = points[f[0]], points[f[1]], points[f[2]]
        ux, uy, uz = b - a
        vx, vy, vz = c - a
        cx, cy, cz = uy*vz-uz*vy, uz*vx-ux*vz, ux*vy-uy*vx
        norm = math.sqrt(cx*cx+cy*cy+cz*cz)
        if norm <= 1e-8 or abs(cz) <= 1e-8:
            continue
        n = normals[f[0]] + normals[f[1]] + normals[f[2]]
        dot = cx*n[0]+cy*n[1]+cz*n[2]
        if abs(dot) <= 1e-8:
            continue
        if (cz if dot > 0 else -cz) / norm < MIN_UP:
            continue
        ix0 = max(0, math.ceil((min(a[0], b[0], c[0])-x0)/step))
        ix1 = min(nx-1, math.floor((max(a[0], b[0], c[0])-x0)/step))
        iy0 = max(0, math.ceil((min(a[1], b[1], c[1])-y0)/step))
        iy1 = min(ny-1, math.floor((max(a[1], b[1], c[1])-y0)/step))
        for iy in range(iy0, iy1+1):
            dy = y0+iy*step-a[1]
            for ix in range(ix0, ix1+1):
                dx = x0+ix*step-a[0]
                u = (dx*vy-dy*vx)/cz
                v = (ux*dy-uy*dx)/cz
                if u < -1e-7 or v < -1e-7 or u+v > 1+1e-7:
                    continue
                z = int(round((a[2]+u*uz+v*vz)/QUANTUM))
                # Dedup only equal quantised heights; no averaging between levels.
                found = False
                free = -1
                for k in range(capacity):
                    val = grid[iy, ix, k]
                    if val == z:
                        found = True
                        break
                    if val == EMPTY:
                        free = k
                        break
                if not found:
                    if free < 0:
                        overflow[iy, ix] = True
                    else:
                        grid[iy, ix, free] = z


def self_test():
    grid = np.full((1, 1, LAYERS), EMPTY, np.int32)
    overflow = np.zeros((1, 1), np.bool_)
    # two floors and one down-facing ceiling, using the same winding
    p = np.array([[-10,-10,100],[10,-10,100],[0,10,100],
                  [-10,-10,500],[10,-10,500],[0,10,500],
                  [-10,-10,300],[10,-10,300],[0,10,300]], np.float64)
    n = np.array([[0,0,1]]*6+[[0,0,-1]]*3, np.float64)
    raster(p, np.arange(9).reshape(3,3), n, grid, overflow, 0, 0, 100)
    assert sorted(grid[0,0][grid[0,0]!=EMPTY].tolist()) == [10,50]
    assert not overflow.any()
    print('Synthetic two-floor / ceiling test passed', flush=True)


def matrix(value):
    return np.asarray(value, dtype=np.float64).reshape(4,4)


def transform(points, normals, mat):
    p = points @ mat[:3,:3] + mat[3,:3]
    n = normals @ np.linalg.inv(mat[:3,:3]).T
    # Exporter mirrors Unreal Y for right-handed USD; restore it here.
    p[:,1] *= -1
    n[:,1] *= -1
    return p, n


def mesh_arrays(prim):
    mesh = UsdGeom.Mesh(prim)
    p = mesh.GetPointsAttr().Get()
    f = mesh.GetFaceVertexIndicesAttr().Get()
    counts = mesh.GetFaceVertexCountsAttr().Get()
    n = mesh.GetNormalsAttr().Get()
    if p is None or f is None or counts is None or n is None:
        return None
    p, f, counts, n = (np.asarray(a) for a in (p,f,counts,n))
    if not len(p) or not len(f) or not np.all(counts == 3) or n.shape != p.shape:
        return None
    if np.min(f)<0 or np.max(f)>=len(p) or not np.isfinite(p).all() or not np.isfinite(n).all():
        return None
    return p.astype(np.float64), f.reshape(-1,3).astype(np.int32), n.astype(np.float64)


def excluded(prim):
    name = str(prim.GetPath()).lower()
    # Inspect source reference names too (often more descriptive than component names).
    for spec in prim.GetPrimStack():
        name += ' ' + spec.layer.identifier.lower()
    return any(s in name for s in SKIP)


def meshes(stage, stats):
    cache = UsdGeom.XformCache()
    prims = list(stage.Traverse())
    instancers = [p for p in prims if p.IsA(UsdGeom.PointInstancer)]
    proto_paths = {path for p in instancers for path in UsdGeom.PointInstancer(p).GetPrototypesRel().GetTargets()}
    for prim in prims:
        if not prim.IsA(UsdGeom.Mesh) or any(prim.GetPath().HasPrefix(path) for path in proto_paths):
            continue
        if excluded(prim) or UsdGeom.Imageable(prim).ComputeVisibility() == UsdGeom.Tokens.invisible:
            stats['excluded_meshes'] += 1
            continue
        data = mesh_arrays(prim)
        if data is None:
            stats['missing_or_unsupported_meshes'] += 1
            continue
        p,f,n = data
        try:
            p,n = transform(p,n,matrix(cache.GetLocalToWorldTransform(prim)))
        except np.linalg.LinAlgError:
            stats['singular_transforms'] += 1
            continue
        stats['meshes'] += 1
        yield p,f,n
    for prim in instancers:
        if excluded(prim) or UsdGeom.Imageable(prim).ComputeVisibility() == UsdGeom.Tokens.invisible:
            stats['excluded_instancers'] += 1
            continue
        pi = UsdGeom.PointInstancer(prim)
        targets = pi.GetPrototypesRel().GetTargets()
        ids = pi.GetProtoIndicesAttr().Get()
        if ids is None:
            stats['missing_instancers'] += 1
            continue
        time = Usd.TimeCode.Default()
        mats = pi.ComputeInstanceTransformsAtTime(time, time,
                  UsdGeom.PointInstancer.ExcludeProtoXform, UsdGeom.PointInstancer.IgnoreMask)
        mask = pi.ComputeMaskAtTime(time)
        if len(mats) != len(ids):
            stats['missing_instancers'] += 1
            continue
        world = matrix(cache.GetLocalToWorldTransform(prim))
        try:
            inv = np.linalg.inv(world)
        except np.linalg.LinAlgError:
            stats['singular_transforms'] += 1
            continue
        for k, target in enumerate(targets):
            proto = stage.GetPrimAtPath(target)
            if not proto or excluded(proto):
                continue
            for child in Usd.PrimRange(proto):
                if not child.IsA(UsdGeom.Mesh) or excluded(child):
                    continue
                data = mesh_arrays(child)
                if data is None:
                    stats['missing_or_unsupported_meshes'] += 1
                    continue
                p,f,n = data
                relative = matrix(cache.GetLocalToWorldTransform(child)) @ inv
                for i, index in enumerate(ids):
                    if index != k or (len(mask) and not mask[i]):
                        continue
                    try:
                        wp,wn = transform(p,n,relative @ matrix(mats[i]) @ world)
                    except np.linalg.LinAlgError:
                        stats['singular_transforms'] += 1
                        continue
                    stats['instances'] += 1
                    yield wp,f,wn


def open_actors(path, actors, batch=4):
    # Compose only a few actor subtrees at a time: the full ASCII export is huge.
    for i in range(0,len(actors),batch):
        mask = Usd.StagePopulationMask()
        for actor in actors[i:i+batch]:
            mask.Add(actor)
        stage = Usd.Stage.OpenMasked(str(path), mask, Usd.Stage.LoadNone)
        if stage is None:
            raise RuntimeError('USD stage composition failed')
        if UsdGeom.GetStageUpAxis(stage) != UsdGeom.Tokens.z or not math.isclose(UsdGeom.GetStageMetersPerUnit(stage), .01, rel_tol=1e-5):
            raise RuntimeError('Unexpected USD units/axis')
        yield stage


def build(path, output, step, max_cells):
    layer = Sdf.Layer.FindOrOpen(str(path))
    if not layer or not layer.defaultPrim:
        raise RuntimeError('Root USD layer missing default prim')
    root = layer.GetPrimAtPath('/'+layer.defaultPrim)
    actors = [str(p.path) for p in root.nameChildren]
    terrain = [p for p in actors if 'landscape' in p.lower() and 'hlod' not in p.lower()]
    if not terrain:
        raise RuntimeError('No landscape actor paths; inspect root USD')
    print(f'{len(actors)} root actor paths, {len(terrain)} terrain candidates', flush=True)
    lo = np.full(3,np.inf)
    hi = np.full(3,-np.inf)
    bounds_stats = collections.Counter()
    for stage in open_actors(path, terrain):
        for p,f,n in meshes(stage,bounds_stats):
            lo = np.minimum(lo,p.min(axis=0))
            hi = np.maximum(hi,p.max(axis=0))
    if not np.isfinite(lo).all() or not np.isfinite(hi).all() or np.any(hi[:2]<=lo[:2]):
        raise RuntimeError('Could not establish landscape bounds')
    x0,y0 = (math.ceil(v/step)*step for v in lo[:2])
    nx,ny = (math.floor((v-o)/step)+1 for v,o in zip(hi[:2],(x0,y0)))
    if nx*ny > max_cells:
        raise RuntimeError(f'{nx*ny} cells exceed limit; increase spacing')
    print(f'Bounds UE cm: {lo.tolist()} to {hi.tolist()}; grid {nx} x {ny}', flush=True)
    grid = np.full((ny,nx,LAYERS), EMPTY, np.int32)
    overflow = np.zeros((ny,nx),np.bool_)
    stats = collections.Counter()
    selected = [p for p in actors if not any(s in p.lower() for s in SKIP)]
    for i,stage in enumerate(open_actors(path,selected)):
        for p,f,n in meshes(stage,stats):
            raster(p,f,n,grid,overflow,x0,y0,step)
        if i%16 == 0:
            print(f'Actor batches processed: {i+1}; {dict(stats)}', flush=True)
    output.mkdir(parents=True,exist_ok=False)
    counts_hist = np.zeros(LAYERS+1,np.int64)
    overflow_count = int(overflow.sum())
    raw_bytes = 0
    tiles = 0
    for ty,y in enumerate(range(0,ny,TILE)):
        for tx,x in enumerate(range(0,nx,TILE)):
            block = grid[y:y+TILE,x:x+TILE]
            bad = overflow[y:y+TILE,x:x+TILE]
            # An overflowed cell is explicitly unknown; never return a truncated list.
            counts = ((block!=EMPTY).sum(axis=2))
            counts[bad] = 0
            counts_hist += np.bincount(counts.ravel(),minlength=LAYERS+1)
            if not counts.any() and not bad.any():
                continue
            valid = (block!=EMPTY) & ~bad[:,:,None]
            vals = np.sort(np.where(valid,block,np.iinfo(np.int32).max),axis=2)
            heights = vals[vals!=np.iinfo(np.int32).max].astype('<i4')
            offsets = np.concatenate(([0],np.cumsum(counts.ravel(),dtype=np.uint32))).astype('<u4')
            flags = bad.astype(np.uint8).tobytes()
            header = struct.pack('<4sHH',b'GZ01',block.shape[1],block.shape[0])
            data = header+offsets.tobytes()+flags+heights.tobytes()
            (output/f'{tx}_{ty}.bin').write_bytes(data)
            raw_bytes += len(data)
            tiles += 1
    if counts_hist[1:].sum() == 0:
        raise RuntimeError('No ground samples produced')
    meta = {'format':'GZ01','units':'Unreal centimetres','origin_cm':[x0,y0],
            'spacing_cm':step,'height_quantum_cm':QUANTUM,'grid_size':[nx,ny],
            'tile_size':TILE,'tiles':tiles,'raw_tile_bytes':raw_bytes,
            'landscape_bounds_cm':[lo.tolist(),hi.tolist()],
            'layer_histogram':counts_hist.tolist(),'overflow_unknown_cells':overflow_count,
            'source':'Gateway root USD render geometry only; no generated runtime cells',
            'collision_verified':False,'coverage_verified':False,'stats':dict(stats),
            'min_up_normal':MIN_UP,'max_layers':LAYERS,'excluded_name_heuristics':list(SKIP)}
    (output/'manifest.json').write_text(json.dumps(meta,indent=2)+'\n',encoding='utf-8')
    print(json.dumps(meta,indent=2),flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--usd-dir',type=Path)
    parser.add_argument('--output',type=Path)
    parser.add_argument('--spacing-cm',type=int,default=400)
    parser.add_argument('--max-cells',type=int,default=25_000_000)
    parser.add_argument('--self-test',action='store_true')
    args=parser.parse_args()
    self_test()
    if args.self_test:
        return
    if args.usd_dir is None or args.output is None or args.spacing_cm<=0:
        parser.error('USD directory, output and positive spacing required')
    roots = [p for p in args.usd_dir.rglob('Gateway.usda') if p.is_file()]
    if len(roots)!=1:
        raise RuntimeError(f'Expected unique Gateway.usda; found {len(roots)}')
    build(roots[0].resolve(),args.output,args.spacing_cm,args.max_cells)


if __name__=='__main__':
    main()
