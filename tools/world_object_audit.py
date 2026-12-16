"""Audit cooked Gateway world geometry using actual UObject relationships.
No asset-name exclusions, geometry export, or height sampling in this audit.
"""
from __future__ import annotations
import argparse
import collections
import json
from pathlib import Path
import gzip
from world_probe import GATEWAY, patch_cli as patch_base
from world_geometry import replace

AUDIT_CS = r'''
            if (targetFormat == "world-index")
            {
                var entries = new List<object>();
                var meshes = new HashSet<string>();
                string? PathOf(FPackageIndex? pointer) {
                    if (pointer is null || pointer.IsNull) return null;
                    return pointer.Load<UObject>()?.GetPathName();
                }
                object? PropertyChain(UObject obj, string name) {
                    UObject? current = obj;
                    for (int depth = 0; current != null && depth < 32; depth++) {
                        var prop = current.Properties.FirstOrDefault(x => x.Name.Text == name);
                        if (prop != null)
                            return new { Source = current.GetPathName(), Value = prop.Tag };
                        current = current.Template?.Object?.Value;
                    }
                    return null;
                }
                object PropertiesOf(UObject obj, params string[] names) {
                    var values = new Dictionary<string, object?>();
                    foreach (var name in names) {
                        var value = PropertyChain(obj, name);
                        if (value != null) values[name] = value;
                    }
                    return values;
                }
                void InspectMesh(CUE4Parse.UE4.Assets.Exports.StaticMesh.UStaticMesh mesh) {
                    var path = mesh.GetPathName();
                    if (!meshes.Add(path)) return;
                    var body = mesh.BodySetup?.Load<UObject>();
                    var materialRows = new List<object>();
                    foreach (var ptr in mesh.Materials) {
                        var material = ptr?.Load<UObject>();
                        var parents = new List<object>();
                        for (int depth = 0; material != null && depth < 24; depth++) {
                            parents.Add(new { Path = material.GetPathName(), Class = material.ExportType,
                                Properties = PropertiesOf(material, "BlendMode", "ShadingModel", "ShadingModels",
                                    "PhysMaterial", "bTwoSided", "BasePropertyOverrides", "ScalarParameterValues",
                                    "StaticParameters", "MaterialDomain") });
                            material = material.GetOrDefault<FPackageIndex?>("Parent")?.Load<UObject>();
                        }
                        materialRows.Add(parents);
                    }
                    entries.Add(new { Type = "__Mesh", Path = path,
                        BodySetup = body?.GetPathName(), NavCollision = PathOf(mesh.NavCollision),
                        CollisionLOD = mesh.LODForCollision,
                        Bounds = mesh.RenderData?.Bounds,
                        LODCount = mesh.RenderData?.LODs?.Length,
                        Materials = materialRows,
                        Properties = PropertiesOf(mesh, "AssetUserData", "bSupportPhysicalMaterialMasks"),
                        BodyProperties = body == null ? null : PropertiesOf(body,
                            "DefaultInstance", "PhysMaterial", "CollisionTraceFlag", "AggGeom",
                            "bNeverNeedsCookedCollisionData", "bGenerateMirroredCollision") });
                }
                try {
                    foreach (var obj in pkg.GetExports()) {
                        if (obj is null) continue;
                        if (obj is CUE4Parse.UE4.Assets.Exports.Component.StaticMesh.UStaticMeshComponent component) {
                            try {
                                // Resolve inherited mesh references exactly as the parser's component API does.
                                var mesh = component.GetLoadedStaticMesh();
                                var instanceCount = component is CUE4Parse.UE4.Assets.Exports.Component.StaticMesh.UInstancedStaticMeshComponent ism
                                    ? ism.GetInstances().Length : 1;
                                entries.Add(new { Type = "__Placement", Path = obj.GetPathName(),
                                    Class = obj.ExportType, Owner = obj.Outer?.Object?.Value?.GetPathName(),
                                    Template = obj.Template?.Object?.Value?.GetPathName(),
                                    Mesh = mesh?.GetPathName(), InstanceCount = instanceCount,
                                    Transform = component.GetRelativeTransform(),
                                    Properties = PropertiesOf(obj, "BodyInstance", "bVisible", "bHiddenInGame",
                                        "bCanEverAffectNavigation", "bAbsoluteLocation", "bAbsoluteRotation",
                                        "bAbsoluteScale", "AttachParent", "OverrideMaterials", "ComponentTags") });
                                if (mesh != null) InspectMesh(mesh);
                            } catch (Exception e) {
                                entries.Add(new { Type = "__ObjectError", Path = obj.GetPathName(), Error = e.ToString() });
                            }
                        }
                        if (obj is CUE4Parse.UE4.Assets.Exports.Actor.AInstancedFoliageActor foliage && foliage.FoliageInfos != null) {
                            foreach (var pair in foliage.FoliageInfos) {
                                try {
                                    var definition = pair.Key.Load<UObject>();
                                    var impl = pair.Value.Implementation as CUE4Parse.UE4.Assets.Exports.Actor.FFoliageStaticMesh;
                                    entries.Add(new { Type = "__FoliageDefinition", Actor = obj.GetPathName(),
                                        Definition = definition?.GetPathName(), Implementation = pair.Value.Type.ToString(),
                                        Component = PathOf(impl?.Component),
                                        Properties = definition == null ? null : PropertiesOf(definition,
                                            "Mesh", "StaticMesh", "BodyInstance", "CollisionWithWorld",
                                            "bEnableDensityScaling", "bEnableCullDistanceScaling",
                                            "bAffectDistanceFieldLighting", "bAffectDynamicIndirectLighting",
                                            "CullDistance", "Density", "CollisionRadius", "ComponentClass",
                                            "OverrideMaterials", "CustomDepthStencilValue") });
                                } catch (Exception e) {
                                    entries.Add(new { Type = "__ObjectError", Path = obj.GetPathName(), Error = e.ToString() });
                                }
                            }
                        }
                        if (obj is CUE4Parse.UE4.Assets.Exports.WorldPartition.UWorldPartitionRuntimeHashSet hash) {
                            foreach (var partition in hash.RuntimeStreamingData) {
                                foreach (var pointer in partition.SpatiallyLoadedCells.Concat(partition.NonSpatiallyLoadedCells)) {
                                    var cell = pointer.Load<UObject>();
                                    if (cell == null) continue;
                                    var streaming = cell.GetOrDefault<FPackageIndex?>("LevelStreaming")?.Load<UObject>();
                                    entries.Add(new { Type = "__RuntimeCell", Path = cell.GetPathName(),
                                        Partition = partition.Name.ToString(), LoadingRange = partition.LoadingRange,
                                        Streaming = streaming?.GetPathName(),
                                        Properties = PropertiesOf(cell, "bIsHLOD", "bIsSpatiallyLoaded",
                                            "DataLayers", "RuntimeCellData", "LevelStreaming"),
                                        StreamingProperties = streaming == null ? null : PropertiesOf(streaming,
                                            "WorldAsset", "PackageNameToLoad", "LevelTransform", "bShouldBeVisible") });
                                }
                            }
                        }
                        if (obj is CUE4Parse.UE4.Assets.Exports.WorldPartition.UWorldPartitionRuntimeCellData cellData) {
                            entries.Add(new { Type = "__CellBounds", Path = obj.GetPathName(),
                                cellData.ContentBounds, cellData.CellBounds, Grid = cellData.GridName.ToString(),
                                cellData.HierarchicalLevel, cellData.Priority });
                        }
                        if (obj is CUE4Parse.UE4.Objects.Engine.ULevel level) {
                            entries.Add(new { Type = "__Level", Path = obj.GetPathName(),
                                RuntimeCell = level.WorldPartitionRuntimeCell, ActorCount = level.Actors?.Length });
                        }
                    }
                    entries.Add(new { Type = "__IndexedPackage", Name = package.Path });
                } catch (Exception e) {
                    entries.Add(new { Type = "__IndexError", Name = package.Path, Error = e.ToString() });
                }
                SaveJson(folder, package.Name, entries, ref exportCount);
                counter++;
                return;
            }

'''
def patch(source):
    patch_base(source)
    program=source/"CUE4Parse.CLI/Program.cs"
    replace(program,'if (targetFormat == "world") { break; }',
            'if (targetFormat == "world" || targetFormat == "world-index") { break; }')
    replace(program,'            // types below are only auto and texture', AUDIT_CS+'            // types below are only auto and texture')
    replace(program,'new ParallelOptions { CancellationToken = cts.Token }, package =>',
            'new ParallelOptions { CancellationToken = cts.Token, MaxDegreeOfParallelism = format == "world-index" ? 1 : -1 }, package =>')
    # Correct the original exporter too: use component API with archetype inheritance.
    replace(source/"CUE4Parse-Conversion/Dto/WorldParseContext.cs",
        'UStaticMeshComponent sm when sm.TryGetValue<FPackageIndex>(out var mesh, "StaticMesh") => sm switch',
        'UStaticMeshComponent sm when sm.GetStaticMesh() is { IsNull: false } mesh => sm switch')

def audit(work,output):
    import world_probe
    code=Path(world_probe.__file__).read_text(encoding="utf-8")
    old="'-y', '-f', 'json'], 'json', 900)"
    if code.count(old)!=1: raise RuntimeError("Missing world probe anchor")
    ns={"__name__":"metadata_index","__file__":world_probe.__file__}
    exec(compile(code.replace(old,"'-y', '-f', 'world-index'], 'json', 9000)"),world_probe.__file__,"exec"),ns)
    ns["probe"](argparse.Namespace(work=work,output=output,mode="json",
        package=[GATEWAY,GATEWAY.removesuffix(".umap")+"/_Generated_/*.umap"],limit=12000,quality="All"))
    selected=json.loads((output/"selection.json").read_text())
    complete=set(); errors=[]; counts=collections.Counter(); mesh_defs={}; usage=collections.Counter()
    with gzip.open(output/"relationships.jsonl.gz","wt",encoding="utf-8") as file:
        for path in sorted((output/"json").rglob("*.json")):
            data=json.loads(path.read_text(encoding="utf-8-sig"))
            package=next((v["Name"] for v in data if v.get("Type")=="__IndexedPackage"),None)
            if package: complete.add(package)
            for row in data:
                kind=row["Type"];counts[kind]+=1
                if kind in ("__ObjectError","__IndexError"):
                    errors.append({"package":package,**row})
                if kind=="__Mesh":
                    mesh_defs.setdefault(row["Path"],row)
                    continue
                if kind=="__Placement" and row.get("Mesh"):
                    usage[row["Mesh"]]+=row["InstanceCount"]
                file.write(json.dumps({"Package":package,**row},separators=(",",":"))+"\n")
    (output/"mesh-metadata.json").write_text(json.dumps(list(mesh_defs.values()),separators=(",",":")),encoding="utf-8")
    (output/"mesh-usage.json").write_text(json.dumps(dict(usage.most_common()),indent=2),encoding="utf-8")
    (output/"audit-status.json").write_text(json.dumps({"requested":len(selected),"completed":len(complete),
        "missing_packages":sorted(set(selected)-complete),"errors":errors,"counts":dict(counts),
        "unique_mesh_objects":len(mesh_defs),"placement_instances":sum(usage.values()),
        "note":"No classification inferred from file names; properties are evidence, not proof of surface semantics."},indent=2),encoding="utf-8")
    print(f"Audited {len(complete)}/{len(selected)} packages; {len(mesh_defs)} resolved mesh objects; {sum(usage.values())} placements; {len(errors)} errors")
    if len(complete)!=len(selected) or errors: raise RuntimeError("Incomplete metadata audit; see artifact")

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest="command",required=True)
    p=sub.add_parser("patch-cli");p.add_argument("source",type=Path)
    p=sub.add_parser("audit");p.add_argument("--work",type=Path,required=True);p.add_argument("--output",type=Path,required=True)
    a=parser.parse_args()
    if a.command=="patch-cli":patch(a.source)
    else:audit(a.work,a.output)
if __name__=="__main__":main()
