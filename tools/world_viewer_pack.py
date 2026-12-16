"""Pack world-space USD placements into bounded chunks and reusable mesh LODs.
No sampling or quantisation of the authoritative near geometry.
USD: centimetres, Z up, mirrored Unreal Y. The viewer converts to metres/Y up.
"""
from __future__ import annotations
import collections
import hashlib
import json
import math
from pathlib import Path
import re
import struct
import gc
import numpy as np
from pxr import Sdf, Usd, UsdGeom
import fast_simplification
from world_full import excluded

CHUNK_CM=51200  # rendering spatial partition only, unrelated to lookup grid
SEA_Z_CM=20210
def matrix(m):
    return np.asarray(m,dtype=np.float64).reshape(4,4)
def transform(p,m):
    return p @ m[:3,:3] + m[3,:3]
def get_mesh(prim):
    mesh=UsdGeom.Mesh(prim)
    p=mesh.GetPointsAttr().Get()
    f=mesh.GetFaceVertexIndicesAttr().Get()
    c=mesh.GetFaceVertexCountsAttr().Get()
    if p is None or f is None or c is None:
        return None
    p=np.asarray(p,dtype=np.float32)
    f=np.asarray(f,dtype=np.int32)
    c=np.asarray(c,dtype=np.int32)
    if not len(p) or not len(f) or not np.isfinite(p).all() or f.min()<0 or f.max()>=len(p):
        return None
    if np.all(c==3): f=f.reshape(-1,3)
    else:
        # Fan triangulation is suitable for the exporter-produced convex faces.
        if c.sum()!=len(f): return None
        faces=[]; offset=0
        for n in c:
            for j in range(1,n-1): faces.append((f[offset],f[offset+j],f[offset+j+1]))
            offset+=n
        f=np.asarray(faces,dtype=np.int32).reshape(-1,3)
    if not len(f): return None
    if mesh.GetOrientationAttr().Get()==UsdGeom.Tokens.leftHanded: f=f[:,[0,2,1]]
    return np.ascontiguousarray(p),np.ascontiguousarray(f)

def write_mesh(path,p,f):
    p=np.ascontiguousarray(p,dtype="<f4")
    small=len(p)<=65536
    f=np.ascontiguousarray(f,dtype="<u2" if small else "<u4")
    with path.open("wb") as file:
        file.write(struct.pack("<4sIII",b"WG01",len(p),len(f),2 if small else 4))
        file.write(p.tobytes());file.write(f.tobytes())

def read_mesh(path):
    data=path.read_bytes()
    magic,nv,nf,sz=struct.unpack_from("<4sIII",data)
    if magic!=b"WG01": raise ValueError(path)
    p=np.frombuffer(data,"<f4",count=nv*3,offset=16).reshape(-1,3)
    f=np.frombuffer(data,"<u2" if sz==2 else "<u4",count=nf*3,offset=16+nv*12).reshape(-1,3)
    return p,f

def simplify(p,f,target):
    if len(f)<=target: return p,f
    q,t=fast_simplification.simplify(np.array(p,dtype=np.float64,order="C",copy=True),
        np.array(f,dtype=np.int32,order="C",copy=True),target_reduction=1-target/len(f))
    if not len(t): return p,f
    return np.asarray(q,dtype=np.float32),np.asarray(t,dtype=np.int32)

def category(name):
    n=name.lower()
    if "landscapecomponent" in n or "landscapemesh" in n: return "terrain"
    if re.search(r"ocean|waterfall|river|lake|waterplane|aquaticsurface",n): return "water"
    if re.search(r"rock|boulder|cliff|cave|stone|stalactite",n): return "rock"
    return "structure"

def key_for(prim,root,package):
    # Attribute source points to the actual mesh layer, not merely its
    # component name. Repeated static assets share one library entry.
    stack=prim.GetAttribute("points").GetPropertyStack()
    if stack:
        source=Path(stack[0].layer.realPath)
        try:
            rel=source.relative_to(root)
            if source.is_file():
                return rel.as_posix()+":"+str(stack[0].path),source
        except ValueError: pass
    return package+":"+str(prim.GetPath()),None

class Packer:
    def __init__(self,out):
        self.out=out
        self.meshdir=out/"meshes";self.meshdir.mkdir()
        self.chunkdir=out/"chunks";self.chunkdir.mkdir()
        self.assets={}; self.ids={};self.chunks={};self.stats=collections.Counter()
        self.stages=set()
    def asset(self,prim,root,package):
        key,source=key_for(prim,root,package)
        if key in self.ids: return self.ids[key]
        name=(source.stem if source else prim.GetName())
        if excluded(name) or "hlod" in str(prim.GetPath()).lower():
            self.stats["excluded_meshes"]+=1;return None
        high=get_mesh(prim)
        if high is None:
            self.stats["missing_or_empty_meshes"]+=1;return None
        ident=hashlib.sha256(key.encode()).hexdigest()[:24]
        p,f=high
        lo=p.min(0);hi=p.max(0)
        native=[]
        if source:
            for candidate in sorted(source.parent.glob(source.stem+"_LOD*.usda")):
                layer=Usd.Stage.Open(str(candidate),Usd.Stage.LoadNone)
                if layer:
                    mesh=next((x for x in layer.Traverse() if x.IsA(UsdGeom.Mesh)),None)
                    data=get_mesh(mesh) if mesh else None
                    if data is not None: native.append(data)
        # Native LODs where available; derive coarse versions when needed.
        choices=sorted(native+[high],key=lambda x:len(x[1]))
        levels=[high]
        for ratio,cap in ((.22,18000),(.025,700)):
            target=min(cap,max(24,int(len(f)*ratio)))
            if len(f)<=target: levels.append(high);continue
            below=[x for x in choices if len(x[1])<=target]
            if below: levels.append(below[-1])
            else: levels.append(simplify(*choices[0],target))
        lod=[]
        for i,(v,t) in enumerate(levels):
            filename=f"{ident}-{i}.bin"
            write_mesh(self.meshdir/filename,v,t)
            lod.append({"file":"meshes/"+filename,"vertices":len(v),"triangles":len(t)})
        self.ids[key]=ident
        self.assets[ident]={"source":key,"category":category(key),"bounds":[lo.tolist(),hi.tolist()],"lods":lod}
        self.stats["mesh_assets"]+=1
        self.stats["near_triangles_unique"]+=len(f)
        return ident
    def placement(self,ident,mat):
        if ident is None:return
        if not np.isfinite(mat).all() or abs(np.linalg.det(mat[:3,:3]))<1e-12:
            self.stats["invalid_transform"]+=1;return
        lo,hi=np.asarray(self.assets[ident]["bounds"],dtype=np.float64)
        corners=np.array([[a,b,c] for a in (lo[0],hi[0]) for b in (lo[1],hi[1]) for c in (lo[2],hi[2])])
        world=transform(corners,mat); lo=world.min(0);hi=world.max(0)
        center=(lo+hi)*.5
        xy=tuple(np.floor(center[:2]/CHUNK_CM).astype(int))
        chunk=self.chunks.setdefault(xy,{"bounds":[lo.copy(),hi.copy()],"groups":collections.defaultdict(list)})
        chunk["bounds"][0]=np.minimum(chunk["bounds"][0],lo)
        chunk["bounds"][1]=np.maximum(chunk["bounds"][1],hi)
        chunk["groups"][ident].append(mat.astype(np.float32).ravel().tolist())
        self.stats["placements"]+=1
        self.stats["near_triangles_placed"]+=self.assets[ident]["lods"][0]["triangles"]
    def add_stage(self,path,root,package):
        layer=Sdf.Layer.FindOrOpen(str(path))
        if not layer or not layer.defaultPrim: raise RuntimeError(f"Bad stage {path}")
        actors=[str(x.path) for x in layer.GetPrimAtPath("/"+layer.defaultPrim).nameChildren]
        for i in range(0,len(actors),4):
            mask=Usd.StagePopulationMask()
            for name in actors[i:i+4]: mask.Add(name)
            stage=Usd.Stage.OpenMasked(str(path),mask,Usd.Stage.LoadNone)
            if not stage: raise RuntimeError(f"Failed stage {path}")
            if UsdGeom.GetStageUpAxis(stage)!=UsdGeom.Tokens.z or not math.isclose(UsdGeom.GetStageMetersPerUnit(stage),.01):
                raise RuntimeError("Unexpected USD coordinate system")
            cache=UsdGeom.XformCache()
            prims=list(stage.Traverse())
            instancers=[x for x in prims if x.IsA(UsdGeom.PointInstancer)]
            prototypes={p for x in instancers for p in UsdGeom.PointInstancer(x).GetPrototypesRel().GetTargets()}
            for prim in prims:
                if not prim.IsA(UsdGeom.Mesh) or any(prim.GetPath().HasPrefix(x) for x in prototypes):continue
                if UsdGeom.Imageable(prim).ComputeVisibility()==UsdGeom.Tokens.invisible:continue
                self.placement(self.asset(prim,root,package),matrix(cache.GetLocalToWorldTransform(prim)))
            for prim in instancers:
                if "hlod" in str(prim.GetPath()).lower() or UsdGeom.Imageable(prim).ComputeVisibility()==UsdGeom.Tokens.invisible:continue
                pi=UsdGeom.PointInstancer(prim);ids=pi.GetProtoIndicesAttr().Get()
                if ids is None: self.stats["missing_instancers"]+=1;continue
                time=Usd.TimeCode.Default()
                mats=pi.ComputeInstanceTransformsAtTime(time,time,UsdGeom.PointInstancer.ExcludeProtoXform,UsdGeom.PointInstancer.IgnoreMask)
                active=pi.ComputeMaskAtTime(time)
                if len(mats)!=len(ids):self.stats["missing_instancers"]+=1;continue
                world=matrix(cache.GetLocalToWorldTransform(prim))
                try: inv=np.linalg.inv(world)
                except np.linalg.LinAlgError:self.stats["invalid_transform"]+=1;continue
                for k,target in enumerate(pi.GetPrototypesRel().GetTargets()):
                    prototype=stage.GetPrimAtPath(target)
                    if not prototype: self.stats["missing_prototypes"]+=1;continue
                    for child in Usd.PrimRange(prototype):
                        if not child.IsA(UsdGeom.Mesh):continue
                        ident=self.asset(child,root,package)
                        if ident is None:continue
                        relative=matrix(cache.GetLocalToWorldTransform(child))@inv
                        for j,index in enumerate(ids):
                            if index==k and (not len(active) or active[j]):
                                self.placement(ident,relative@matrix(mats[j])@world)
            del stage,cache,prims,instancers
            if i%64==0:gc.collect()
        self.stats["world_stages"]+=1
        self.stages.add(package)
    def finish(self):
        manifest=[]
        for (x,y),chunk in sorted(self.chunks.items()):
            ident=f"{x}_{y}"
            bounds=[a.tolist() for a in chunk["bounds"]]
            groups=chunk["groups"]
            overview={}
            # Coarse merged geometry is the only geometry loaded at island scale.
            # Ignore sub-8m objects at overview distance; nearby LODs retain them.
            cats=collections.defaultdict(list)
            for aid,matrices in groups.items():
                a=self.assets[aid]
                lo,hi=np.asarray(a["bounds"]);size=hi-lo
                p,f=read_mesh(self.out/a["lods"][2]["file"])
                for m in matrices:
                    mat=np.asarray(m,dtype=np.float64).reshape(4,4)
                    span=np.linalg.norm(size[:,None]*mat[:3,:3],axis=1).max()
                    if a["category"] not in ("terrain","water") and span<800:continue
                    q=transform(p,mat).astype(np.float32)
                    t=f.astype(np.int32)
                    if np.linalg.det(mat[:3,:3])<0:t=t[:,[0,2,1]]
                    cats[a["category"]].append((q,t))
            for cat,arrays in cats.items():
                verts=[];faces=[];offset=0
                for p,f in arrays:verts.append(p);faces.append(f+offset);offset+=len(p)
                p=np.concatenate(verts);f=np.concatenate(faces)
                p,f=simplify(p,f,12000)
                path=self.chunkdir/f"{ident}-{cat}.bin";write_mesh(path,p,f)
                overview[cat]={"file":"chunks/"+path.name,"triangles":len(f)}
            file=self.chunkdir/f"{ident}.json"
            file.write_text(json.dumps({"groups":groups},separators=(",",":")),encoding="utf-8")
            manifest.append({"id":ident,"bounds":bounds,"detail":"chunks/"+file.name,"overview":overview})
        if not manifest:raise RuntimeError("No visible geometry extracted")
        (self.out/"manifest.json").write_text(json.dumps({"version":1,"units":"USD centimetres, Z up, -Unreal Y",
            "sea_z_cm":SEA_Z_CM,"chunk_cm":CHUNK_CM,"chunks":manifest,"assets":self.assets,
            "stats":dict(self.stats),"world_stages":sorted(self.stages)},separators=(",",":")),encoding="utf-8")
        print(f"Packed {len(manifest)} chunks, {len(self.assets)} unique mesh assets, {self.stats['placements']} placements",flush=True)


if __name__ == "__main__":
    p=np.array([[0,0,0],[1,0,0],[1,1,0],[0,1,0]],dtype=np.float64)
    f=np.array([[0,1,2],[0,2,3]],dtype=np.int32)
    p.setflags(write=False);f.setflags(write=False)
    q,t=simplify(p,f,1)
    assert len(t)>0 and np.isfinite(q).all()
    print("Native simplification smoke test passed")
