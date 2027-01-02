        // Use the client's existing readable package catalogue while it is alive.
        var aerialDir = Environment.GetEnvironmentVariable("EVRIMA_AERIAL_DIR");
        if (format == "evrima-index" && !string.IsNullOrWhiteSpace(aerialDir)
            && !File.Exists(Path.Combine(aerialDir, "stages.json")))
        {
            const string prefix = "TheIsle/Content/TheIsle/Maps/Game/Gateway/";
            const string rootMap = prefix + "Gateway.umap";
            var names = provider.Files.Keys.Where(k =>
                    k.StartsWith(prefix, StringComparison.OrdinalIgnoreCase) &&
                    k.EndsWith(".umap", StringComparison.OrdinalIgnoreCase))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .OrderBy(k => k, StringComparer.OrdinalIgnoreCase).ToList();
            var rootIndex = names.FindIndex(k => k.Equals(rootMap, StringComparison.OrdinalIgnoreCase));
            if (rootIndex < 0 || names.Count < 2)
                throw new InvalidOperationException("Missing Gateway root or streaming cells");
            var rootName = names[rootIndex];
            names.RemoveAt(rootIndex);
            Directory.CreateDirectory(aerialDir);
            var stages = new List<string>();
            var aerialOptions = new ExportOptions(
                meshFormat: ParseEnum<EMeshFormat>("USD"),
                naniteMeshFormat: ParseEnum<ENaniteMeshFormat>("NaniteOnly"),
                meshQuality: ParseEnum<EMeshQuality>("Highest"),
                texturePlatform: texturePlatformValue,
                textureFormat: ParseEnum<ETextureFormat>("Png"),
                textureQuality: textureQuality,
                exportHdrTexturesAsHdr: false, exportAllTextureMips: false,
                materialDepth: ParseEnum<EMaterialDepth>("AllLayersNoRef"),
                exportMaterials: true, exportMorphTargets: false,
                socketFormat: ParseEnum<ESocketFormat>(socketFormatStr),
                compressionFormat: ParseEnum<EFileCompressionFormat>("None"));
            Environment.SetEnvironmentVariable("GATEWAY_REUSE_EXPORTS", "1");
            foreach (var group in names.Chunk(48).Prepend(new[] { rootName }))
            {
                var worldSession = new ExportSession { MaxDegreeOfParallelism = 2 };
                var batchPaths = new List<string>();
                foreach (var name in group)
                {
                    if (!provider.TryLoadPackage(provider.Files[name], out var cell))
                        throw new InvalidOperationException($"Unavailable world cell {name}");
                    var world = cell.GetExports().OfType<CUE4Parse.UE4.Objects.Engine.UWorld>().Single();
                    var writer = new CUE4Parse_Conversion.Exporters.WorldExporter(world);
                    batchPaths.Add(writer.SavePath.Replace('\\', '/') + ".usda");
                    worldSession.Add(world);
                }
                var converted = await worldSession.RunAsync(aerialDir, aerialOptions);
                if (converted.Any(r => !r.Success))
                    throw new InvalidOperationException($"Failed world dependencies in batch starting at {group[0]}");
                foreach (var path in batchPaths)
                {
                    if (!File.Exists(Path.Combine(aerialDir, path)))
                        throw new InvalidOperationException($"Missing USD stage {path}");
                    stages.Add(path);
                }
                Console.Error.WriteLine($"Gateway stages written: {stages.Count}/{names.Count + 1}");
            }
            File.WriteAllText(Path.Combine(aerialDir, "stages.json"), System.Text.Json.JsonSerializer.Serialize(stages));
        }
