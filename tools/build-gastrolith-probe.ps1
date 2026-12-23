$ErrorActionPreference = 'Stop'
$config = Get-Content -Raw (Join-Path $PSScriptRoot 'config.json') | ConvertFrom-Json
$src = Join-Path $env:RUNNER_TEMP 'cue4parse-source'
$out = Join-Path $env:RUNNER_TEMP 'evrima-cli'
git init $src
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git -C $src fetch --depth 1 https://github.com/joric/CUE4Parse.CLI.git $($config.exporter_revision)
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git -C $src checkout --detach FETCH_HEAD
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
git -C $src submodule update --init --recursive
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

# Retain the UE4/5 collision payload the pinned parser normally skips.
$collision = Join-Path $src 'CUE4Parse/UE4/Assets/Exports/Component/Landscape/ULandscapeHeightfieldCollisionComponent.cs'
$code = [IO.File]::ReadAllText($collision)
$old = 'Ar.SkipBulkArrayData(); // CookedCollisionData'
if (!$code.Contains($old)) { throw 'Collision serialization changed' }
$code = $code.Replace($old, 'CookedCollisionData = Ar.ReadBulkArray<byte>();')
$code = $code.Replace('public override void Deserialize', 'public byte[] CookedCollisionData = []; public override void Deserialize')
[IO.File]::WriteAllText($collision, $code)

$program = Join-Path $src 'CUE4Parse.CLI/Program.cs'
$code = [IO.File]::ReadAllText($program)
$code = $code.Replace('if (targetFormat == "png") { // allow heightmap export', 'if (targetFormat == "png" || targetFormat == "evrima-collision") { // allow heightmap export')
$anchor = '            // types below are only auto and texture'
$dispatch = @'
            if (targetFormat == "evrima-collision")
            {
                var entries = new List<object>();
                for (var i = 0; i < pkg.ExportMapLength; i++)
                {
                    var pointer = new FPackageIndex(pkg, i + 1).ResolvedObject;
                    if (pointer?.Object is null || pointer.Class?.Name.Text != "LandscapeHeightfieldCollisionComponent") continue;
                    if (pointer.Object.Value is not CUE4Parse.UE4.Assets.Exports.Component.Landscape.ULandscapeHeightfieldCollisionComponent component)
                        throw new InvalidOperationException("Failed to load collision component " + pointer.Name.Text);
                    var materials = component.GetOrDefault<FPackageIndex[]>("CookedPhysicalMaterials", []);
                    var paths = materials.Select(m => m?.Load()?.GetPathName() ?? "").ToArray();
                    var gravel = Array.FindIndex(paths, p => p.EndsWith("/PM_Gravel.PM_Gravel", StringComparison.Ordinal));
                    entries.Add(new
                    {
                        component = component.GetPathName(),
                        properties = component,
                        materials = paths,
                        gravelIndex = gravel,
                        cookedBytes = component.CookedCollisionData.Length,
                        data = gravel >= 0 ? Convert.ToBase64String(component.CookedCollisionData) : null,
                    });
                }
                Console.WriteLine("COLLISION_PACKAGE " + package.Path + " " + entries.Count);
                if (entries.Count > 0) SaveJson(folder, package.Name, entries, ref exportCount);
                counter++;
                return;
            }

'@
if (!$code.Contains($anchor)) { throw 'CLI dispatch anchor changed' }
$code = $code.Replace($anchor, $dispatch + $anchor)
[IO.File]::WriteAllText($program,$code)

dotnet publish (Join-Path $src 'CUE4Parse.CLI/CUE4Parse.CLI.csproj') -c Release -r win-x64 --self-contained false -p:PublishSingleFile=false -p:PublishTrimmed=false -p:EnableCompressionInSingleFile=false -o $out
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Copy-Item (Join-Path $src 'CUE4Parse-Natives/bin/Release/CUE4Parse-Natives.dll') $out -Force
