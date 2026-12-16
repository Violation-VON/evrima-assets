"""World partition inventory and geometry-export pilot; no height raster."""
from __future__ import annotations
import argparse
import json
from pathlib import Path
import re
import collections
from world_probe import patch_cli as patch_base, probe as base_probe, GATEWAY

INDEX_CS = r'''
            if (targetFormat == "world-index")
            {
                var entries = new List<object>();
                try
                {
                    foreach (var obj in pkg.GetExports())
                    {
                        if (obj is null) continue;
                        var mesh = obj.GetOrDefault<FPackageIndex?>("StaticMesh");
                        if (mesh is null || mesh.IsNull)
                            mesh = obj.GetOrDefault<FPackageIndex?>("SkeletalMesh");
                        var kind = obj.ExportType;
                        if (mesh is { IsNull: false } || kind.Contains("Landscape", StringComparison.OrdinalIgnoreCase)
                            || kind.Contains("Water", StringComparison.OrdinalIgnoreCase)
                            || kind.Contains("HLOD", StringComparison.OrdinalIgnoreCase)
                            || kind.Contains("Foliage", StringComparison.OrdinalIgnoreCase)
                            || kind.Contains("Level", StringComparison.OrdinalIgnoreCase)
                            || kind.Contains("World", StringComparison.OrdinalIgnoreCase))
                        {
                            entries.Add(new { Type = kind, Name = obj.Name, ObjectPath = obj.GetPathName(),
                                MeshName = mesh is { IsNull: false } ? mesh.Name : null });
                        }
                    }
                    entries.Add(new { Type = "__IndexedPackage", Name = package.Path });
                }
                catch (Exception ex)
                {
                    entries.Add(new { Type = "__IndexError", Name = package.Path, Error = ex.ToString() });
                }
                SaveJson(folder, package.Name, entries, ref exportCount);
                counter++;
                return;
            }

'''
FILTER_CS = r'''
    // Do not infer vegetation from the component/actor's instancing class:
    // rock meshes can be placed by a foliage actor. This conservative first-pass
    // asset-name rule is audited against the full inventory before production use.
    public bool ExcludeFromValidation => this is SkinnedMeshComponentDto ||
        System.Text.RegularExpressions.Regex.IsMatch(MeshPtr.Name ?? "",
          @"(?:^|[_./])(?:grass|fern|bush|shrub|tree|sapling|flower|reed|ivy|vine|leaf|leaves|foliage|hlod)(?:[_./0-9]|$)",
          System.Text.RegularExpressions.RegexOptions.IgnoreCase) ||
        System.Text.RegularExpressions.Regex.IsMatch(Owner.Name,
          @"(?:^|[_./])HLOD(?:[_./0-9]|$)", System.Text.RegularExpressions.RegexOptions.IgnoreCase);
'''

def replace(path: Path, old: str, new: str) -> None:
    data = path.read_text(encoding="utf-8-sig")
    if data.count(old) != 1:
        raise RuntimeError(f"Expected unique patch anchor in {path}: {old}")
    path.write_text(data.replace(old, new, 1), encoding="utf-8", newline="\n")

def patch(source: Path) -> None:
    patch_base(source)
    program = source / "CUE4Parse.CLI/Program.cs"
    replace(program, 'if (targetFormat == "world") { break; }',
            'if (targetFormat == "world" || targetFormat == "world-index") { break; }')
    replace(program, '            // types below are only auto and texture', INDEX_CS + '            // types below are only auto and texture')
    replace(program, 'new ParallelOptions { CancellationToken = cts.Token }, package =>',
            'new ParallelOptions { CancellationToken = cts.Token, MaxDegreeOfParallelism = format == "world-index" ? 2 : -1 }, package =>')
    conv = source / "CUE4Parse-Conversion"
    replace(conv / "Dto/ComponentDto.cs", '    public readonly FPackageIndex MeshPtr;',
            '    public readonly FPackageIndex MeshPtr;\n' + FILTER_CS)
    replace(conv / "Exporters/WorldExporter.cs", '                if (!meshComp.MeshPtr.IsNull)',
            '                if (meshComp.ExcludeFromValidation) break;\n                if (!meshComp.MeshPtr.IsNull)')
    replace(conv / "Formats/World/UsdWorldFormat.cs", '            case InstancedStaticMeshComponentDto ism:',
            '            case MeshComponentDto filtered when filtered.ExcludeFromValidation:\n                prim = UsdPrim.Def("Xform", component.Name);\n                break;\n            case InstancedStaticMeshComponentDto ism:')
    replace(conv / "Formats/World/UsdWorldFormat.cs", 'prim = CreateDummyCube(component.Name);',
            'prim = UsdPrim.Def("Xform", component.Name);')
    replace(conv / "Formats/World/UsdWorldFormat.cs", 'prototypePrim = CreateDummyCube(ism.Name);',
            'prototypePrim = UsdPrim.Def("Xform", ism.Name);')

def inventory(work: Path, output: Path) -> None:
    # Reuse the known working archive mount, key handling, and CLI invocation.
    # Run an isolated copy of the probe with the JSON mode routed to world-index.
    import world_probe
    code = Path(world_probe.__file__).read_text(encoding="utf-8")
    old = "'-y', '-f', 'json'], 'json', 900)"
    if code.count(old) != 1:
        raise RuntimeError("Probe JSON invocation changed")
    namespace = {"__name__": "world_index", "__file__": world_probe.__file__}
    exec(compile(code.replace(old, "'-y', '-f', 'world-index'], 'json', 5400)"), world_probe.__file__, "exec"), namespace)
    namespace["probe"](argparse.Namespace(work=work, output=output, mode="json",
        package=[GATEWAY, GATEWAY.removesuffix(".umap") + "/_Generated_/*.umap"],
        limit=12000, quality="All"))
    selected = json.loads((output / "selection.json").read_text())
    rows, counts, errors, eligible = [], collections.Counter(), [], []
    for path in sorted((output / "json").rglob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8-sig"))
        package = next((v["Name"] for v in data if v.get("Type") == "__IndexedPackage"), None)
        error = next((v for v in data if v.get("Type") == "__IndexError"), None)
        if error or not package:
            errors.append(error or {"file": str(path), "Error": "Missing completion marker"})
            continue
        meshes = collections.Counter(v["MeshName"] for v in data if v.get("MeshName"))
        types = collections.Counter(v["Type"] for v in data if not v["Type"].startswith("__"))
        counts.update(meshes)
        # Preserve every asset name, including ambiguous assets, for classification.
        rows.append({"package": package, "meshes": dict(meshes), "types": dict(types)})
        if meshes and package != GATEWAY:
            eligible.append((package, meshes))
    groups = {
        "rock": re.compile(r"rock|boulder|cliff|cave|stone", re.I),
        "structure": re.compile(r"building|roof|wall|bridge|foundation|facility|bunker|tower", re.I),
        "water": re.compile(r"water|river|lake|ocean", re.I),
    }
    pilot = []
    for group, rx in groups.items():
        ranked = sorted(eligible, key=lambda a: (-sum(n for m,n in a[1].items() if rx.search(m)), a[0]))
        matches = [p for p, m in ranked if any(rx.search(k) for k in m)]
        pilot.extend(matches[:3])
    pilot = list(dict.fromkeys(pilot))
    if not pilot:
        pilot = [p for p,_ in eligible[:3]]
    (output / "cell-inventory.json").write_text(json.dumps(rows, separators=(",",":")), encoding="utf-8")
    (output / "mesh-inventory.json").write_text(json.dumps(dict(counts.most_common()), indent=2), encoding="utf-8")
    (output / "inventory-status.json").write_text(json.dumps({"selected":len(selected),
        "indexed":len(rows),"errors":errors,"distinct_mesh_names":len(counts),
        "pilot_packages":pilot}, indent=2), encoding="utf-8")
    print(f"Indexed {len(rows)}/{len(selected)} packages; {len(counts)} distinct mesh names; {len(errors)} errors")
    if not pilot:
        raise RuntimeError("No suitable runtime cell discovered")

def pilot(work: Path, index: Path, output: Path) -> None:
    data = json.loads((index / "inventory-status.json").read_text())
    base_probe(argparse.Namespace(work=work, output=output, mode="usd",
        package=data["pilot_packages"], limit=12, quality="All"))

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    p = sub.add_parser("patch-cli")
    p.add_argument("source", type=Path)
    p = sub.add_parser("inventory")
    p.add_argument("--work", type=Path, required=True)
    p.add_argument("--output", type=Path, required=True)
    p = sub.add_parser("pilot")
    p.add_argument("--work", type=Path, required=True)
    p.add_argument("--index", type=Path, required=True)
    p.add_argument("--output", type=Path, required=True)
    a = parser.parse_args()
    if a.command == "patch-cli": patch(a.source)
    elif a.command == "inventory": inventory(a.work, a.output)
    else: pilot(a.work, a.index, a.output)

if __name__ == "__main__":
    main()
