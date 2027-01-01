# UEAnim is a private intermediate. Keep local TRS (glTF stores rest scales)
# and sampled keys rather than applying the Blender importer's scale correction.
$anim = Join-Path $src 'CUE4Parse-Conversion/Writers/UEFormat/UEAnim.cs'
$code = [IO.File]::ReadAllText($anim)
foreach ($needle in @('translation.Scale(parentScale);', 'scale = scale.RelativeTo(boneTransform.Scale3D);', 'if (prev == value) return;')) {
  $code = $code.Replace($needle, '/* Preserve raw local glTF samples. */')
}
[IO.File]::WriteAllText($anim, $code)
# Apply each morph to all coincident geometry vertices, not only the first.
$gltf = Join-Path $src 'CUE4Parse-Conversion/Writers/Gltf/Gltf.cs'
$code = [IO.File]::ReadAllText($gltf)
$from = $code.IndexOf('            var targetNames = ')
$to = $code.IndexOf('            meshBuilder.Extras = JsonNode.Parse(targetNames);', $from)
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

$registry = @'
        if (format == "evrima-registry")
        {
            var paths = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var file in provider.Files.Values.Where(f => f.Name.Equals("AssetRegistry.bin", StringComparison.OrdinalIgnoreCase)))
            {
                if (!file.TryCreateReader(out var reader)) continue;
                try
                {
                    var registry = new FAssetRegistryState(reader);
                    foreach (var asset in registry.PreallocatedAssetDataBuffers)
                    {
                        if (asset.AssetClass.Text is not ("AnimSequence" or "AnimMontage" or "AnimComposite" or "AnimStreamable")) continue;
                        var path = provider.FixPath(asset.PackageName.Text + ".uasset");
                        if (provider.Files.TryGetValue(path, out var package)) paths.Add(package.Path);
                    }
                }
                finally { reader.Dispose(); }
            }
            foreach (var path in paths) Console.WriteLine("EVRIMA_PACKAGE " + path);
            return;
        }

'@
