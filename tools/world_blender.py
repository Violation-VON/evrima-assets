"""Blender-only Gateway export. Use cooked relationship audit and original material references."""
from __future__ import annotations
import argparse,collections,gzip,json,os,shutil,subprocess
from pathlib import Path
from world_geometry import patch as patch_index,replace
from world_probe import GATEWAY
from pipeline import CONFIG,client_files,get_keys,run,ensure_export_ok

def patch(source):
    patch_index(source)
    conv=source/"CUE4Parse-Conversion"
    file=conv/"Dto/ComponentDto.cs"
    s=file.read_text(encoding="utf-8-sig")
    start=s.index("    public bool ExcludeFromValidation")
    end=s.index(";",start)+1
    s=s[:start]+'''    private static readonly System.Collections.Generic.HashSet<string> ExcludedPaths =
        new(System.IO.File.Exists(System.Environment.GetEnvironmentVariable("GATEWAY_EXCLUDE_PATHS"))
            ? System.IO.File.ReadAllLines(System.Environment.GetEnvironmentVariable("GATEWAY_EXCLUDE_PATHS")!)
            : System.Array.Empty<string>(), System.StringComparer.OrdinalIgnoreCase);
    public bool ExcludeFromValidation => this is SkinnedMeshComponentDto ||
        (MeshPtr.Load<UObject>() is { } mesh && ExcludedPaths.Contains(mesh.GetPathName()));'''+s[end:]
    file.write_text(s,encoding="utf-8")
    replace(conv/"Dto/WorldParseContext.cs",
        'UStaticMeshComponent sm when sm.TryGetValue<FPackageIndex>(out var mesh, "StaticMesh") => sm switch',
        'UStaticMeshComponent sm when sm.GetStaticMesh() is { IsNull: false } mesh => sm switch')

def plan(audit,out):
    status=json.loads((audit/"audit-status.json").read_text())
    if status["errors"] or status["missing_packages"]:raise RuntimeError("Incomplete cooked audit")
    meshes=json.loads((audit/"mesh-metadata.json").read_text())
    all_packages=json.loads((audit/"selection.json").read_text())
    exclude={}; evidence={}; ocean="/Game/AquaticSurface/Surfaces/SM_Ocean_Upper_Velada_LowPoly.SM_Ocean_Upper_Velada_LowPoly"
    for mesh in meshes:
        p=mesh["Path"]; physical=set(); shading=set()
        for chain in mesh["Materials"]:
            for material in chain:
                props=material["Properties"]
                v=props.get("PhysMaterial",{}).get("Value",{})
                if isinstance(v,dict) and v.get("ObjectPath"):physical.add(v["ObjectPath"].split("/")[-1].split(".")[0])
                v=props.get("ShadingModel",{}).get("Value")
                if v:shading.add(v)
        evidence[p]={"physical_materials":sorted(physical),"shading_models":sorted(shading)}
        if p==ocean:exclude[p]="Measured constant-Z ocean; replace enormous tiled geometry with bounded plane"
        elif not (physical-{"PM_Foliage","PM_Wood"}) and ("PM_Foliage" in physical or "EMaterialShadingModel::MSM_TwoSidedFoliage" in shading):
            exclude[p]="Cooked material foliage physical/shading classification"
    selected={GATEWAY}; hlod=set(); placement_counts=collections.Counter(); level_counts={}
    with gzip.open(audit/"relationships.jsonl.gz","rt",encoding="utf-8") as f:
        for line in f:
            row=json.loads(line);kind=row["Type"]
            if kind=="__RuntimeCell":
                props=row.get("Properties",{});stream=row.get("StreamingProperties") or {}
                asset=stream.get("PackageNameToLoad",{}).get("Value")
                if props.get("bIsHLOD",{}).get("Value") is True and isinstance(asset,str) and asset.startswith("/Game/"):
                    hlod.add("TheIsle/Content/"+asset.removeprefix("/Game/")+".umap")
            elif kind=="__Placement":
                if row.get("Mesh") and row["Mesh"] not in exclude and row["InstanceCount"]>0:
                    selected.add(row["Package"]);placement_counts[row["Package"]]+=row["InstanceCount"]
            elif kind=="__Level":level_counts[row["Package"]]=row.get("ActorCount")
    # Keep every non-HLOD package with actors, not just known static mesh placements:
    # some landscape, spline and procedural actors do not appear in static mesh audit.
    selected.update(p for p,n in level_counts.items() if n and n>2)
    selected-=hlod;selected.add(GATEWAY)
    if not selected.issubset(set(all_packages)):raise RuntimeError("Audit package mismatch")
    packages=sorted(selected,key=lambda p:(p!=GATEWAY,p))
    (out/"classification.json").write_text(json.dumps({"excluded":exclude,"mesh_evidence":evidence,
        "selected_packages":packages,"skipped_hlod":sorted(hlod),"indexed_packages":len(all_packages),
        "other_omitted_packages":sorted(set(all_packages)-selected-hlod)},indent=2))
    file=out/"excluded-object-paths.txt";file.write_text("\n".join(sorted(exclude)),encoding="utf-8")
    return packages,file

def extract(work,audit,output,blender,batch_size):
    output.mkdir(parents=True,exist_ok=False)
    (output/"libraries").mkdir()
    selected,exclude=plan(audit,output)
    os.environ["GATEWAY_EXCLUDE_PATHS"]=str(exclude.resolve())
    script=Path(__file__).with_name("gateway_blender_scene.py").resolve()
    cli=Path(os.environ["EVRIMA_CLI"]).resolve()
    shipping,paks=client_files(work);keys,_=get_keys(shipping,work,CONFIG,work/"logs")
    mount=work/"blender-mount";mount.mkdir();logs=work/"blender-logs";logs.mkdir()
    temp=work/"blender-usd";results=[]
    batches=[[selected[0]]]+[selected[i:i+batch_size] for i in range(1,len(selected),batch_size)]
    try:
        for p in paks.iterdir():
            if p.is_file() and p.suffix.lower() in {".pak",".utoc",".ucas",".sig"}:os.link(p,mount/p.name)
        base=[cli,"-i",mount,"-g",CONFIG["engine"],"-m",work/"Mappings.usmap"]
        for key in keys:base.extend(["-k",key])
        for i,batch in enumerate(batches):
            print(f"Blender source batch {i+1}/{len(batches)} ({len(batch)} packages)",flush=True)
            package_file=logs/f"{i:04d}.txt";package_file.write_text("\n".join(batch)+"\n")
            temp.mkdir()
            try:
                result=run([*base,"-c",package_file,"-o",temp,"-y","-v","-f","world",
                    "--mesh-format","USD","--mesh-quality","Highest","--nanite-format","NaniteFirst",
                    "--export-materials","true","--texture-format","PNG"],cwd=cli.parent,timeout=4200,
                    log=logs/f"{i:04d}.log",quiet=True)
                ensure_export_ok(result)
                stages=[]
                for package in batch:
                    path=Path(package)
                    candidates=[temp/path.with_suffix(".usda"),temp/path.with_suffix("")/"Gateway.usda"]
                    stage=next((x for x in candidates if x.is_file()),None)
                    if stage is None:raise RuntimeError(f"Missing stage {package}")
                    stages.append(str(stage.resolve()))
                config=logs/f"batch-{i:04d}.json"
                library=output/"libraries"/f"Gateway_{i:04d}.blend"
                config.write_text(json.dumps({"stages":stages,"output":str(library.resolve()),
                    "report":str((output/f"batch-{i:04d}.json").resolve()),"collection":f"Gateway_{i:04d}"}))
                subprocess.run([str(blender),"--background","--factory-startup","--python-exit-code","1",
                    "--python",str(script),"--","import",str(config)],check=True,timeout=5400)
                results.append({"batch":i,"packages":len(batch),"library":library.name})
            except Exception as e:
                results.append({"batch":i,"error":str(e)[:800]});raise
            finally:
                (output/"extraction-status.json").write_text(json.dumps({"selected":len(selected),
                    "batches":results,"complete":False},indent=2))
                shutil.rmtree(temp,ignore_errors=True)
        subprocess.run([str(blender),"--background","--factory-startup","--python-exit-code","1",
            "--python",str(script),"--","assemble",str(output.resolve())],check=True,timeout=3600)
        (output/"extraction-status.json").write_text(json.dumps({"selected":len(selected),
            "batches":results,"complete":True},indent=2))
    finally:shutil.rmtree(mount,ignore_errors=True)

if __name__=="__main__":
    p=argparse.ArgumentParser();sub=p.add_subparsers(dest="cmd",required=True)
    s=sub.add_parser("patch-cli");s.add_argument("source",type=Path)
    s=sub.add_parser("extract")
    for x in ("work","audit","output","blender"):s.add_argument("--"+x,type=Path,required=True)
    s.add_argument("--batch-size",type=int,default=128)
    a=p.parse_args()
    if a.cmd=="patch-cli":patch(a.source)
    else:extract(a.work,a.audit,a.output,a.blender,a.batch_size)
