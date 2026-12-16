$ErrorActionPreference = 'Stop'
$src = Join-Path $env:RUNNER_TEMP 'cue4parse-source'
$out = Join-Path $env:RUNNER_TEMP 'evrima-cli'
git clone --branch cli-0.2.0 --depth 1 --recurse-submodules https://github.com/joric/CUE4Parse.CLI.git $src
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
$rev = git -C $src rev-parse HEAD
if ($rev -ne 'ab447bbcd4e11f426c41c417cacd937fab71c789') { throw 'Exporter source revision mismatch' }
if (!(Test-Path (Join-Path $src 'CUE4Parse-Natives/ACL/external/acl/includes'))) { throw 'Missing ACL headers' }
# UEAnim is a private intermediate. Keep local TRS (glTF stores rest scales)
# and sampled keys rather than applying the Blender importer's scale correction.
$anim = Join-Path $src 'CUE4Parse-Conversion/Writers/UEFormat/UEAnim.cs'
$code = [IO.File]::ReadAllText($anim)
foreach ($needle in @('translation.Scale(parentScale);', 'scale = scale.RelativeTo(boneTransform.Scale3D);', 'if (prev == value) return;')) {
  if (!$code.Contains($needle)) { throw 'Animation source anchor missing' }
  $code = $code.Replace($needle, '/* Preserve raw local glTF samples. */')
}
[IO.File]::WriteAllText($anim, $code)
# Apply each morph to all coincident geometry vertices, not only the first.
$gltf = Join-Path $src 'CUE4Parse-Conversion/Writers/Gltf/Gltf.cs'
$code = [IO.File]::ReadAllText($gltf)
$from = $code.IndexOf('            var targetNames = ')
$to = $code.IndexOf('            meshBuilder.Extras = JsonNode.Parse(targetNames);', $from)
if ($from -lt 0 -or $to -lt 0) { throw 'Morph exporter source anchor missing' }
$to += '            meshBuilder.Extras = JsonNode.Parse(targetNames);'.Length
$replacement = @'
            var targetNames = new List<string>();
            foreach (var reference in morphTargets)
            {
                var morphTarget = reference.Load<UMorphTarget>();
                if (morphTarget?.MorphLODModels == null || morphTarget.MorphLODModels.Length <= lod.SourceLodIndex ||
                    morphTarget.MorphLODModels[lod.SourceLodIndex].Vertices.Length == 0)
                    continue;
                var morphBuilder = meshBuilder.UseMorphTarget(targetNames.Count);
                targetNames.Add(morphTarget.Name);
                var morphModel = morphTarget.MorphLODModels[lod.SourceLodIndex];
                var deltas = morphModel.Vertices.GroupBy(d => (Vector3)SwapYZ(lod.Vertices[d.SourceIdx].Position * UnitScale))
                    .ToDictionary(g => g.Key, g => g.ToArray());
                foreach (var vertex in morphBuilder.Vertices.ToArray())
                {
                    if (!deltas.TryGetValue(vertex.GetPosition(), out var candidates)) continue;
                    // Prefer matching source normal/tangent at a split vertex, otherwise
                    // propagate the coincident position's displacement to the seam.
                    var delta = candidates[0];
                    foreach (var candidate in candidates)
                    {
                        var original = lod.Vertices[candidate.SourceIdx];
                        var geometry = new VertexPositionNormalTangent(SwapYZ(original.Position * UnitScale),
                            SwapYZAndNormalize((FVector)original.Normal), SwapYZAndNormalize((Vector4)original.Tangent));
                        if (geometry.Equals(vertex)) { delta = candidate; break; }
                    }
                    morphBuilder.SetVertexDelta(vertex, new VertexGeometryDelta(
                        SwapYZ(delta.PositionDelta * UnitScale), SwapYZ(delta.TangentZDelta), Vector3.Zero));
                }
            }
            meshBuilder.Extras = new JsonObject { ["targetNames"] = System.Text.Json.JsonSerializer.SerializeToNode(targetNames) };
'@
$code = $code.Substring(0, $from) + $replacement + $code.Substring($to)
[IO.File]::WriteAllText($gltf, $code)
dotnet publish (Join-Path $src 'CUE4Parse.CLI/CUE4Parse.CLI.csproj') -c Release -r win-x64 --self-contained false -p:PublishSingleFile=false -p:PublishTrimmed=false -p:EnableCompressionInSingleFile=false -o $out
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Copy-Item (Join-Path $src 'CUE4Parse-Natives/bin/Release/CUE4Parse-Natives.dll') $out -Force
