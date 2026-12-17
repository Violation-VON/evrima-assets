"""Blender-only Gateway export. Use cooked relationship audit and original material references."""
from __future__ import annotations
import argparse,collections,gzip,json,os,re,shutil,subprocess,time
from pathlib import Path
from world_geometry import patch as patch_index,replace
from world_probe import GATEWAY
from pipeline import CONFIG,client_files,get_keys,run,ensure_export_ok

def patch(source):
    patch_index(source)
    # Each successful conversion is reusable within this build/options-specific
    # export directory. Never reuse world/landscape/spline exports across batches.
    replace(source/"CUE4Parse.CLI/Program.cs",
        "MaxDegreeOfParallelism = verbose ? 1 : Environment.ProcessorCount",
        "MaxDegreeOfParallelism = format == \"world\" ? Math.Min(2, Environment.ProcessorCount) : (verbose ? 1 : Environment.ProcessorCount)")
    replace(source/"CUE4Parse-Conversion/Exporters/ExporterBase.cs",
        "            var files = BuildExportFiles(ct);",'''            string? gatewayCache = null;
            if (System.Environment.GetEnvironmentVariable("GATEWAY_REUSE_EXPORTS") == "1"
                && (this is StaticMeshExporter or MaterialExporter or TextureExporter)
                && !SavePath.Contains("/Maps/Game/Gateway/", System.StringComparison.OrdinalIgnoreCase))
            {
                var hash = System.Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(ObjectPath)));
                var cacheDir = System.IO.Path.Combine(Session.BaseDirectory.FullName, ".gateway-export-cache");
                System.IO.Directory.CreateDirectory(cacheDir);
                gatewayCache = System.IO.Path.Combine(cacheDir, hash + ".json");
                if (System.IO.File.Exists(gatewayCache))
                {
                    var existing = System.Text.Json.JsonSerializer.Deserialize<string[]>(System.IO.File.ReadAllText(gatewayCache));
                    if (existing is { Length: > 0 } && existing.All(System.IO.File.Exists))
                    {
                        Log.Information("Reusing converted Gateway asset");
                        return new ExportResult(true, ObjectPath, existing);
                    }
                }
            }
            var files = BuildExportFiles(ct);''')
    replace(source/"CUE4Parse-Conversion/Exporters/ExporterBase.cs",
        "            return new ExportResult(true, ObjectPath, paths);",
        '''            if (gatewayCache != null)
                System.IO.File.WriteAllText(gatewayCache, System.Text.Json.JsonSerializer.Serialize(paths));
            return new ExportResult(true, ObjectPath, paths);''')
    conv=source/"CUE4Parse-Conversion"
    # World references only the unsuffixed primary mesh. In NaniteOnly mode,
    # fall back to conventional geometry whenever Nanite produces no geometry.
    dto=conv/"Dto/MeshDto.cs"
    for fallback in ("ParseMeshRenderData(mesh.RenderData, quality, spline);",
                     "ParseCollectionData(mesh.RenderData, mesh.GeometryCollection);"):
        replace(dto,
            "else if (LODs.Count == 0) // in case someone put NaniteOnly but there was no nanite to parse\n        {\n            "+fallback,
            "if (LODs.Count == 0)\n        {\n            "+fallback)
    # The converter previously forced a full managed GC per Nanite mesh,
    # interrupting all parallel export workers. Pages are already unloaded.
    replace(dto,"        GC.Collect();",
        "        if (System.Environment.GetEnvironmentVariable(\"GATEWAY_REUSE_EXPORTS\") != \"1\") GC.Collect();")
    base_exporter=conv/"Exporters/ExporterBase.cs"
    replace(base_exporter,"            var files = BuildExportFiles(ct);",
        """            var conversionTimer = System.Diagnostics.Stopwatch.StartNew();
            var files = BuildExportFiles(ct);
            var buildMilliseconds = conversionTimer.ElapsedMilliseconds;
            conversionTimer.Restart();""")
    replace(base_exporter,"            var paths = await Task.WhenAll(tasks).ConfigureAwait(false);",
        """            var paths = await Task.WhenAll(tasks).ConfigureAwait(false);
            if (System.Environment.GetEnvironmentVariable("GATEWAY_REUSE_EXPORTS") == "1")
                System.Console.Error.WriteLine($"AssetTiming {GetType().Name} build={buildMilliseconds} write={conversionTimer.ElapsedMilliseconds}");""")
    # The world preview consumes PNGs through USD material bindings.
    # Preserve exact pixels, but avoid recompressing temporary files for size.
    replace(conv/"Textures/TextureEncoder.cs",
        "                using var data = bmp.Encode(SKEncodedImageFormat.Png, quality);",
        """                using var pixmap = bmp.PeekPixels();
                using var data = System.Environment.GetEnvironmentVariable("GATEWAY_REUSE_EXPORTS") == "1"
                    ? pixmap.Encode(new SKPngEncoderOptions(SKPngEncoderFilterFlags.AllFilters, 1))
                    : bmp.Encode(SKEncodedImageFormat.Png, quality);""")
    # Queue textures at the point a USD binding resolves, rather than exporting
    # every parameter (including textures which the preview never reads).
    usd_material=conv/"Formats/Materials/UsdMaterialFormat.cs"
    replace(usd_material,
        "public sealed class UsdMaterialFormat : IMaterialExportFormat",
        "public sealed class UsdMaterialFormat(System.Action<CUE4Parse.UE4.Assets.Exports.Texture.UTexture>? enqueueTexture = null) : IMaterialExportFormat")
    replace(usd_material,
        '            path = ExporterBase.Resolve(texture, packageDirectory, "png");',
        '            enqueueTexture?.Invoke(texture);\n            path = ExporterBase.Resolve(texture, packageDirectory, "png");')
    replace(conv/"Exporters/MaterialExporter.cs",
        """        if (Session.Options.MeshFormat == EMeshFormat.USD)
        {
            files.Add(new UsdMaterialFormat().Build(ObjectName, parameters, SaveDirectory));
        }""",
        """        if (Session.Options.MeshFormat == EMeshFormat.USD)
        {
            if (System.Environment.GetEnvironmentVariable("GATEWAY_REUSE_EXPORTS") == "1")
            {
                files.Add(new UsdMaterialFormat(texture => Session.Add(texture)).Build(ObjectName, parameters, SaveDirectory));
                return files;
            }
            files.Add(new UsdMaterialFormat().Build(ObjectName, parameters, SaveDirectory));
        }""")
    texture_exporter=conv/"Exporters/TextureExporter.cs"
    replace(texture_exporter,
        "            CTexture?[]? decoded = texture switch",
        "            var textureTimer = System.Diagnostics.Stopwatch.StartNew();\n            CTexture?[]? decoded = texture switch")
    replace(texture_exporter,
        "            var mipSuffix = all ?",
        """            var decodeMilliseconds = textureTimer.ElapsedMilliseconds;
            textureTimer.Restart();
            var mipSuffix = all ?""")
    replace(texture_exporter,
        '                files.Add(new ExportFile(ext, data, layered ? $"{mipSuffix}_LAYER{i}" : mipSuffix));\n            }',
        """                files.Add(new ExportFile(ext, data, layered ? $"{mipSuffix}_LAYER{i}" : mipSuffix));
            }
            if (System.Environment.GetEnvironmentVariable("GATEWAY_REUSE_EXPORTS") == "1")
                System.Console.Error.WriteLine($"TextureTiming decode={decodeMilliseconds} encode={textureTimer.ElapsedMilliseconds}");""")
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

def extract(work,audit,output,blender,batch_size,pilot=False):
    output.mkdir(parents=True,exist_ok=False)
    (output/"libraries").mkdir()
    selected,exclude=plan(audit,output)
    if pilot:
        # Representative cooked packages from the previous geometry pilot.
        # Avoid the 27-minute persistent root until sample materials work.
        ids={"14XKCQRA386UVBTAXPJE8HLY2","4NEKNECM9G04JHDLIWRDAZZ7D",
             "641X9FNA8755ATEERILOPQ496","8B32HM6GVXFKBRT3VTQVG7KWX",
             "8VHGCWF49FEA6LMM6LG8Z8CBL","A8AE2MP7TW2PRKJ15MG2H8WJ9",
             "BCRITMQXJKQ3I66KPT8R8IV7I","BHKK0IF8Y8WCVJ83EIHVRV6U4","CZP47HI0RH1W9ZK1JFBJR95S6"}
        selected=[p for p in selected if Path(p).stem in ids]
        batch_size=3
    os.environ["GATEWAY_REUSE_EXPORTS"]="1"
    os.environ["GATEWAY_EXCLUDE_PATHS"]=str(exclude.resolve())
    script=Path(__file__).with_name("gateway_blender_scene.py").resolve()
    cli=Path(os.environ["EVRIMA_CLI"]).resolve()
    shipping,paks=client_files(work);keys,_=get_keys(shipping,work,CONFIG,work/"logs")
    mount=work/"blender-mount";mount.mkdir();logs=work/"blender-logs";logs.mkdir()
    temp=work/"blender-usd";results=[]
    temp.mkdir()
    batches=([selected[i:i+batch_size] for i in range(0,len(selected),batch_size)] if pilot else
        [[selected[0]]]+[selected[i:i+batch_size] for i in range(1,len(selected),batch_size)])
    try:
        for p in paks.iterdir():
            if p.is_file() and p.suffix.lower() in {".pak",".utoc",".ucas",".sig"}:os.link(p,mount/p.name)
        base=[cli,"-i",mount,"-g",CONFIG["engine"],"-m",work/"Mappings.usmap"]
        for key in keys:base.extend(["-k",key])
        for i,batch in enumerate(batches):
            print(f"Blender source batch {i+1}/{len(batches)} ({len(batch)} packages)",flush=True)
            package_file=logs/f"{i:04d}.txt";package_file.write_text("\n".join(batch)+"\n")
            try:
                started=time.monotonic()
                result=run([*base,"-c",package_file,"-o",temp,"-y","-v","-f","world",
                    "--mesh-format","USD","--mesh-quality","Highest","--nanite-format","NaniteOnly",
                    "--export-materials","true","--texture-format","PNG"],cwd=cli.parent,timeout=4200,
                    log=logs/f"{i:04d}.log",quiet=True)
                ensure_export_ok(result)
                conversion_seconds=time.monotonic()-started
                texture_timings={"count":0,"decode_ms":0,"encode_ms":0}
                for decode,encode in re.findall(r"TextureTiming decode=(\d+) encode=(\d+)",result):
                    texture_timings["count"]+=1
                    texture_timings["decode_ms"]+=int(decode)
                    texture_timings["encode_ms"]+=int(encode)
                timings={}
                for kind,build,write in re.findall(r"AssetTiming (\w+) build=(\d+) write=(\d+)",result):
                    entry=timings.setdefault(kind,{"count":0,"build_ms":0,"write_ms":0})
                    entry["count"]+=1
                    entry["build_ms"]+=int(build)
                    entry["write_ms"]+=int(write)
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
                started=time.monotonic()
                subprocess.run([str(blender),"--background","--factory-startup","--python-exit-code","1",
                    "--python",str(script),"--","import",str(config)],check=True,timeout=5400)
                results.append({"batch":i,"packages":len(batch),"library":library.name,
                    "reused_assets":result.count("Reusing converted Gateway asset") if isinstance(result,str) else None,
                    "library_bytes":library.stat().st_size,
                    "conversion_seconds":round(conversion_seconds,2),
                    "blender_seconds":round(time.monotonic()-started,2),
                    "exporter_timings":timings,"texture_timings":texture_timings})
            except Exception as e:
                results.append({"batch":i,"error":str(e)[:800]});raise
            finally:
                (output/"extraction-status.json").write_text(json.dumps({"selected":len(selected),
                    "batches":results,"complete":False},indent=2))
                # Retain shared asset geometry and textures; only remove unique map stages.
                shutil.rmtree(temp/"TheIsle/Content/TheIsle/Maps/Game/Gateway",ignore_errors=True)
        (output/"extraction-status.json").write_text(json.dumps({"selected":len(selected),"pilot":pilot,
            "batches":results,"complete":True},indent=2))
    finally:
        shutil.rmtree(mount,ignore_errors=True)
        shutil.rmtree(temp,ignore_errors=True)

if __name__=="__main__":
    p=argparse.ArgumentParser();sub=p.add_subparsers(dest="cmd",required=True)
    s=sub.add_parser("patch-cli");s.add_argument("source",type=Path)
    s=sub.add_parser("extract")
    for x in ("work","audit","output","blender"):s.add_argument("--"+x,type=Path,required=True)
    s.add_argument("--batch-size",type=int,default=128)
    s.add_argument("--pilot",action="store_true")
    a=p.parse_args()
    if a.cmd=="patch-cli":patch(a.source)
    else:extract(a.work,a.audit,a.output,a.blender,a.batch_size,a.pilot)
