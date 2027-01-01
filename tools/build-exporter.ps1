$ErrorActionPreference = 'Stop'
$configuration = Get-Content -Raw (Join-Path $PSScriptRoot 'config.json') | ConvertFrom-Json
$src = Join-Path $env:RUNNER_TEMP 'cue4parse-source'
$out = Join-Path $env:RUNNER_TEMP 'evrima-cli'
git init $src
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git -C $src fetch --depth 1 https://github.com/joric/CUE4Parse.CLI.git $($configuration.exporter_revision)
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git -C $src checkout --detach FETCH_HEAD
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git -C $src submodule update --init --recursive
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
. (Join-Path $PSScriptRoot 'build-models.ps1')
# Retain the UE4/5 collision payload the pinned parser normally skips.
$collision = Join-Path $src 'CUE4Parse/UE4/Assets/Exports/Component/Landscape/ULandscapeHeightfieldCollisionComponent.cs'
$code = [IO.File]::ReadAllText($collision)
$old = 'Ar.SkipBulkArrayData(); // CookedCollisionData'
if (!$code.Contains($old)) { throw 'Collision serialization changed' }
$code = $code.Replace($old, 'CookedCollisionData = Ar.ReadBulkArray<byte>();')
$old = 'public override void Deserialize'
if (!$code.Contains($old)) { throw 'Collision Deserialize anchor changed' }
$code = $code.Replace($old, 'public byte[] CookedCollisionData = []; public override void Deserialize')
[IO.File]::WriteAllText($collision, $code)

# Native class discovery and export dispatch, against the pinned CLI source.
$program = Join-Path $src 'CUE4Parse.CLI/Program.cs'
$code = [IO.File]::ReadAllText($program)
$discovery = [IO.File]::ReadAllText((Join-Path $PSScriptRoot 'native-discovery.cs'))
# An unreadable package does not prevent discovery of the remaining packages.
$anchor = '                Log.Information($"Could not load asset (maybe raw data) {package.Name}");'
$code = $code.Replace($anchor, $anchor + "`n" + '                if (targetFormat.StartsWith("evrima-", StringComparison.Ordinal)) return;')
$code = $code.Replace('var needsOutputDir = !list && format != "csv" && format != "json";', 'var needsOutputDir = !list && format != "csv" && format != "json" && format != "evrima-index";')
$code = $code.Replace('Parallel.ForEach(packages,', 'Parallel.ForEach(packages.DistinctBy(package => package.Path, StringComparer.OrdinalIgnoreCase),')
$code = $code.Replace('        var packagePaths = new List<string>();', $registry + '        var packagePaths = new List<string>();')
$old = 'if (targetFormat == "png") { // allow heightmap export'
if (!$code.Contains($old)) { throw 'CLI heightmap dispatch anchor changed' }
$code = $code.Replace($old, 'if (targetFormat == "png" || targetFormat == "evrima-collision") { // allow heightmap export')
$anchor = '            // types below are only auto and texture'
$dispatch = @'
            if (targetFormat == "evrima-collision")
            {
                var entries = new List<object>();
                for (var i = 0; i < pkg.ExportMapLength; i++)
                {
                    var pointer = new FPackageIndex(pkg, i + 1).ResolvedObject;
                    if (pointer?.Object is null) continue;
                    var kind = pointer.Class?.Name.Text;
                    if (kind == "FastGeoContainer")
                    {
                        if (pointer.Object.Value is not CUE4Parse.UE4.Assets.Exports.FastGeoStreaming.UFastGeoContainer geo)
                            throw new InvalidOperationException("Failed to load " + pointer.Name.Text);
                        foreach (var cluster in geo.ComponentClusters ?? [])
                        foreach (var mesh in cluster.StaticMeshComponents)
                        {
                            var id = mesh.SceneProxyDesc.StaticMeshSceneProxyDesc?.StaticMesh?.ResolvedObject?.Name.Text ?? "";
                            if (id.StartsWith("SM_Perimeter_Wall", StringComparison.Ordinal) || id == "SM_Perimeter_Door_Frame" || id == "SM_Bridge_Heavy_End")
                                entries.Add(new { id, mesh.WorldTransform, mesh.LocalBounds, mesh.WorldBounds });
                        }
                        continue;
                    }
                    if (kind is "SplineMeshComponent" or "SceneComponent" or "SplineComponent"
                        or "LandscapeSplineSegment" or "LandscapeSplinesComponent"
                        || (kind == "StaticMeshComponent" && pointer.Name.Text == "PlaneOverWater")
                        || kind is "BP_AquaticSurface_Lake_C" or "BP_AquaticSurface_Lake_Swamp_C" or "BP_AquaticSurface_Mud_C")
                    {
                        var obj = pointer.Object.Value;
                        if (obj == null) continue;
                        var props = obj.Properties.Where(p => p.Name.Text is
                            "RelativeLocation" or "RelativeRotation" or "RelativeScale3D" or "AttachParent" or
                            "Points" or "LocalMeshComponents" or "SplineCurves" or
                            "StaticMesh" or "SplineParams" or "SplineUpDir" or "bSmoothInterpRollScale").ToArray();
                        entries.Add(new { kind, path = obj.GetPathName(), props });
                        continue;
                    }
                    if (kind != "LandscapeHeightfieldCollisionComponent") continue;
                    if (pointer.Object.Value is not CUE4Parse.UE4.Assets.Exports.Component.Landscape.ULandscapeHeightfieldCollisionComponent component)
                        throw new InvalidOperationException("Failed to load collision component " + pointer.Name.Text);
                    var materials = component.GetOrDefault<FPackageIndex[]>("CookedPhysicalMaterials", []);
                    var paths = materials.Select(m => m?.Load()?.GetPathName() ?? "").ToArray();
                    var gravel = Array.FindIndex(paths, p => p.EndsWith("/PM_Gravel.PM_Gravel", StringComparison.Ordinal));
                    entries.Add(new
                    {
                        component = component.GetPathName(),
                        materials = paths,
                        gravelIndex = gravel,
                        data = Convert.ToBase64String(component.CookedCollisionData),
                    });
                }
                if (entries.Count > 0) SaveJson(folder, package.Name, entries, ref exportCount);
                counter++;
                return;
            }

'@
if (!$code.Contains($anchor)) { throw 'CLI dispatch anchor changed' }
$code = $code.Replace($anchor, $dispatch + $discovery + $anchor)
[IO.File]::WriteAllText($program, $code)
dotnet publish (Join-Path $src 'CUE4Parse.CLI/CUE4Parse.CLI.csproj') -c Release -r win-x64 --self-contained false -p:PublishSingleFile=false -p:PublishTrimmed=false -p:EnableCompressionInSingleFile=false -o $out
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Copy-Item (Join-Path $src 'CUE4Parse-Natives/bin/Release/CUE4Parse-Natives.dll') $out -Force
