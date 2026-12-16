"""Extract all potentially useful Gateway geometry, with conservative exclusions."""
from __future__ import annotations
import argparse
import collections
import json
import os
from pathlib import Path
import re
import shutil
import gc

from world_probe import GATEWAY
from world_geometry import patch as patch_pilot, replace
from pipeline import CONFIG, client_files, get_keys, run, ensure_export_ok

VEGETATION = r"^(?:SM_(?:AcaciaKoa|ArecaPalm|BaldCypress|BananaPlant|Ceriman|CoconutPalm|DeadBranch|DeadLeaves|EelGrass|ElephantEar|Eucalyptus|FanPalm|Fern|Forest_Bush|GiantReed|GiantWaxPalm|Jungle_Log|JungleBush|Kapok|LeafyCover|Mangrove|PalmFrond|PlantsGrass|PricklyCycad|Redwood|SwampPalm|Symphonia|TallLeafyCover|TreeFern|Velada_Grass|Vines|WaterLillies)|Sanctuary_Logs|SK_Baryonyx)"
VEG_RX = re.compile(VEGETATION, re.I)
DUP_RX = re.compile(r"HLOD|^LandscapeNaniteMesh", re.I)
IGNORE_TYPES = {"Level","World","TIWorldSettings","InstancedFoliageActor","FoliageInstancedStaticMeshComponent",
    "HierarchicalInstancedStaticMeshComponent","StaticMeshComponent","SkeletalMeshComponent",
    "HLODInstancedStaticMeshComponent","WorldPartitionHLOD","BP_Bees_C","ProceduralFoliageComponent","ProceduralFoliageVolume"}
def vegetation(name):
    return bool(VEG_RX.search(name))
def excluded(name):
    return vegetation(name) or bool(DUP_RX.search(name))

def patch(source):
    patch_pilot(source)
    f = source / "CUE4Parse-Conversion/Dto/ComponentDto.cs"
    data = f.read_text(encoding="utf-8")
    anchor = '    public bool ExcludeFromValidation => this is SkinnedMeshComponentDto ||'
    if data.count(anchor) != 1:
        raise RuntimeError("Missing pilot filter")
    data = data.replace(anchor, anchor + '\n        System.Text.RegularExpressions.Regex.IsMatch(MeshPtr.Name ?? "", @"' +
        VEGETATION + r'|HLOD|^LandscapeNaniteMesh", System.Text.RegularExpressions.RegexOptions.IgnoreCase) ||' +
        '\n        System.Text.RegularExpressions.Regex.IsMatch(Owner.Name, @"HLOD", System.Text.RegularExpressions.RegexOptions.IgnoreCase) ||')
    f.write_text(data, encoding="utf-8")

def plan(index, out):
    status = json.loads((index / "inventory-status.json").read_text(encoding="utf-8"))
    rows = json.loads((index / "cell-inventory.json").read_text(encoding="utf-8"))
    if status["errors"] or len(rows) != status["selected"]:
        raise RuntimeError("Index incomplete; cannot safely select geometry")
    selected, skipped, vegetation_names = [], [], set()
    for row in rows:
        names = row["meshes"]
        vegetation_names.update(n for n in names if vegetation(n))
        # Unknown mesh names (including generic StaticMesh_N) are preserved.
        # Only skip cells proved empty by the existing index or containing only
        # excluded meshes and non-geometric metadata. This index is not proof
        # that runtime-generated geometry is absent.
        if (row["package"] == GATEWAY or any(not vegetation(n) for n in names)
            or set(row["types"]) - IGNORE_TYPES):
            selected.append(row["package"])
        else:
            skipped.append(row["package"])
    selected.sort(key=lambda p: (p != GATEWAY,p))
    if not selected or selected[0] != GATEWAY:
        raise RuntimeError("Missing root world")
    info = {"indexed":len(rows),"selected":selected,"skipped":skipped,
        "vegetation_names":sorted(vegetation_names),"note":"Conservative selection using indexed exports, not a proof of runtime geometry completeness"}
    out.write_text(json.dumps(info,indent=2),encoding="utf-8")
    print(f"Selected {len(selected)} of {len(rows)} packages; excluded {len(vegetation_names)} vegetation/organic asset names",flush=True)
    return selected

def extract(work,index,output,viewer_source,batch_size):
    from world_viewer_pack import Packer
    output.mkdir(parents=True,exist_ok=False)
    report = output / "extraction-report.json"
    selected = plan(index,output/"selection.json")
    packer = Packer(output)
    cli = Path(os.environ["EVRIMA_CLI"]).resolve()
    shipping,paks=client_files(work)
    keys,_=get_keys(shipping,work,CONFIG,work/"logs")
    mount=work/"full-world-mount"
    temp=work/"full-world-intermediate"
    logs=work/"full-world-logs"
    mount.mkdir(); logs.mkdir()
    batches=[[selected[0]]] + [selected[i:i+batch_size] for i in range(1,len(selected),batch_size)]
    results=[]
    try:
        for path in paks.iterdir():
            if path.is_file() and path.suffix.lower() in {".pak",".utoc",".ucas",".sig"}:
                os.link(path,mount/path.name)
        base=[cli,"-i",mount,"-g",CONFIG["engine"],"-m",work/"Mappings.usmap"]
        for key in keys: base.extend(["-k",key])
        for i,batch in enumerate(batches):
            print(f"Geometry batch {i+1}/{len(batches)} ({len(batch)} packages)",flush=True)
            package_file=logs/f"{i:04d}.txt"
            package_file.write_text("\n".join(batch)+"\n",encoding="utf-8")
            temp.mkdir()
            try:
                result=run([*base,"-c",package_file,"-o",temp,"-y","-v","-f","world",
                    "--mesh-format","USD","--mesh-quality","All","--nanite-format","NaniteFirst",
                    "--export-materials","false"],cwd=cli.parent,timeout=4200,log=logs/f"{i:04d}.log",quiet=True)
                ensure_export_ok(result)
                missing=[]
                for package in batch:
                    path=Path(package)
                    # Root export convention: map-name.usda; generated worlds have
                    # their own package directory containing Gateway.usda.
                    candidates=[temp/path.with_suffix(".usda"),
                        temp/path.with_suffix("")/"Gateway.usda"]
                    stage=next((x for x in candidates if x.is_file()),None)
                    if stage is None: missing.append(package); continue
                    packer.add_stage(stage,temp,package)
                results.append({"batch":i,"requested":len(batch),"missing":missing})
                if missing: raise RuntimeError(f"{len(missing)} selected world stages missing")
            except Exception as exc:
                results.append({"batch":i,"error":str(exc)[:1000]})
                raise
            finally:
                report.write_text(json.dumps({"batches":results,"statistics":dict(packer.stats),"complete":False},indent=2),encoding="utf-8")
                gc.collect()
                shutil.rmtree(temp,ignore_errors=False)
        packer.finish()
        shutil.copy2(viewer_source/"index.html",output/"index.html")
        shutil.copy2(viewer_source/"viewer.js",output/"viewer.js")
        report.write_text(json.dumps({"batches":results,"statistics":dict(packer.stats),
            "complete":True,"limitations":["Cooked render geometry, not verified collision geometry",
            "Runtime-only water or other procedural meshes may be absent","Ambiguous assets require visual review"]},indent=2),encoding="utf-8")
    finally:
        shutil.rmtree(mount,ignore_errors=True)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest="cmd",required=True)
    a=sub.add_parser("patch-cli"); a.add_argument("source",type=Path)
    a=sub.add_parser("extract")
    for x in ("work","index","output","viewer-source"): a.add_argument("--"+x,type=Path,required=True)
    a.add_argument("--batch-size",type=int,default=128)
    a=parser.parse_args()
    if a.cmd=="patch-cli": patch(a.source)
    else:
        if a.batch_size<=0: parser.error("batch size must be positive")
        extract(a.work,a.index,a.output,a.viewer_source,a.batch_size)
if __name__=="__main__": main()
