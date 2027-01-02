"""Enable textured world USD export on the pinned converter for the aerial job."""
from pathlib import Path
import subprocess
import sys

REVISION = 'ab447bbcd4e11f426c41c417cacd937fab71c789'
GATEWAY = 'TheIsle/Content/TheIsle/Maps/Game/Gateway/Gateway.umap'
PATCHES = (
    ('Output format: raw, json, csv, png',
     'Output format: raw, json, csv, png, world (USD)'),
    ('if (targetFormat == "png" || targetFormat == "evrima-collision") { // allow heightmap export',
     'if (targetFormat == "world") { break; }\n'
     '                        if (targetFormat == "png" || targetFormat == "evrima-collision") { // allow heightmap export'),
    ('var results = await session.RunAsync(_exportDirectory, options);',
     'var results = await session.RunAsync(_exportDirectory, options);\n'
     '            if (format == "world" && results.Any(r => !r.Success))\n'
     '                throw new InvalidOperationException($"World export had {results.Count(r => !r.Success)} failed objects");'),
    ('// types below are only auto and texture',
     '''if (targetFormat == "world")
            {
                if (ext != ".umap" || !string.Equals(meshFormatStr, "USD", StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("World export requires a .umap and --mesh-format USD");
                var worlds = pkg.GetExports().OfType<CUE4Parse.UE4.Objects.Engine.UWorld>().ToArray();
                if (worlds.Length != 1)
                    throw new InvalidOperationException($"Expected one UWorld in {package.Path}, found {worlds.Length}");
                sessionObjects.Add(worlds[0]);
                counter++;
                return;
            }

            // types below are only auto and texture'''),
)


def patch_cli(source: Path) -> None:
    revision = subprocess.check_output(
        ['git', '-C', str(source), 'rev-parse', 'HEAD'], text=True).strip()
    if revision != REVISION:
        raise RuntimeError(f'Unsupported exporter revision: {revision}')
    program = source / 'CUE4Parse.CLI' / 'Program.cs'
    text = program.read_text(encoding='utf-8')
    hook = Path(__file__).with_name('world.cs').read_text(encoding='utf-8')
    anchor = '        watch.Stop();'
    for old, new in (*PATCHES, (anchor, hook + anchor)):
        if text.count(old) != 1:
            raise RuntimeError(f'Expected exactly one source anchor: {old}')
        text = text.replace(old, new, 1)
    program.write_text(text, encoding='utf-8', newline='\n')


def replace(path: Path, old: str, new: str) -> None:
    data = path.read_text(encoding="utf-8-sig")
    if data.count(old) != 1:
        raise RuntimeError(f"Expected unique patch anchor in {path}: {old}")
    path.write_text(data.replace(old, new, 1), encoding="utf-8", newline="\n")

def patch(source):
    patch_cli(source)
    # Retain plant instances and their alpha materials. Suppress the moving
    # ocean mesh, which the renderer replaces at the measured sea level.
    FILTER_CS = """
    public bool ExcludeFromValidation => this is SkinnedMeshComponentDto ||
        MeshPtr.Name == "SM_Ocean_Upper_Velada_LowPoly";
"""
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
    # Keep every named landscape weight. The stock writer emits only channel zero.
    replace(conv/"Formats/Meshes/UsdMeshFormat.cs",
        '            var root = CreateLod(lod, lod._suffix, materials);',
        '''            var root = CreateLod(lod, lod._suffix, materials);
            if (dto is LandscapeMeshDto && lod.VertexColors is { } layers && layers.All(l => l.Name.StartsWith("gw_")))
            {
                foreach (var layer in layers)
                {
                    var weights = layer.Colors.Select(c => UsdValue.Float(c.R / 255f)).ToArray();
                    root.AddPrimvar("float[]", "primvars:" + layer.Name, UsdValue.Array(weights), "vertex");
                }
            }''')
    landscape = conv/"Exporters/LandscapeMeshExporter.cs"
    replace(landscape, "using System.IO;", """using System.IO;
using System.Linq;
using CUE4Parse.UE4.Objects.UObject;
using CUE4Parse.UE4.Assets.Exports.Material;
using CUE4Parse.UE4.Assets.Exports.Texture;""")
    replace(landscape, '        return format.BuildStaticMesh(ObjectName, ObjectPath, Session.Options, dto, materialPaths);',
            Path(__file__).with_name('landscape.cs').read_text(encoding='utf-8'))
    replace(conv/"Dto/WorldParseContext.cs",
        'UStaticMeshComponent sm when sm.TryGetValue<FPackageIndex>(out var mesh, "StaticMesh") => sm switch',
        'UStaticMeshComponent sm when sm.GetStaticMesh() is { IsNull: false } mesh => sm switch')


if __name__ == "__main__":
    patch(Path(sys.argv[1]))
