        var layers = dto.LODs[0].VertexColors;
        if (layers is not { Length: > 0 } || Session.Options.MeshFormat != EMeshFormat.USD)
            return format.BuildStaticMesh(ObjectName, ObjectPath, Session.Options, dto, materialPaths);

        var textures = new Dictionary<string, UTexture>(StringComparer.OrdinalIgnoreCase);
        var instances = component.GetOrDefault<FPackageIndex[]>("MaterialInstances", []);
        var visited = new HashSet<UMaterialInstanceConstant>();
        foreach (var pointer in instances.Prepend(component.OverrideMaterial))
        {
            if (pointer == null || !pointer.TryLoad<UMaterialInstanceConstant>(out var instance)) continue;
            for (var current = instance; current != null && visited.Add(current);
                 current = current.Parent as UMaterialInstanceConstant)
            {
                foreach (var p in current.TextureParameterValues)
                {
                    if (p.ParameterValue != null && p.ParameterValue.TryLoad<UTexture>(out var texture) && texture != null)
                        textures.TryAdd(p.Name, texture);
                }
            }
        }

        var bindings = new Dictionary<string, string[]>();
        for (var i = 0; i < layers.Length; i++)
        {
            var layer = layers[i];
            var key = Normalise(layer.Name);
            var candidates = textures.Where(pair => key.Length > 0 &&
                (Matches(Normalise(pair.Key), key) || Matches(Normalise(pair.Value.Name), key)))
                .Select(pair => pair.Value).Distinct().ToArray();
            var path = "";
            if (candidates.Length == 1)
            {
                Session.Add(candidates[0]);
                path = ExporterBase.Resolve(candidates[0], "", "png");
            }
            var hash = System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(layer.Name + "|" + path));
            var id = "gw_" + Convert.ToHexString(hash, 0, 10);
            bindings[id] = [layer.Name, path];
            layers[i] = new MeshVertexColorDto(id, layer.Colors);
        }
        var files = format.BuildStaticMesh(ObjectName, ObjectPath, Session.Options, dto, materialPaths);
        return [..files, new ExportFile("json", System.Text.Json.JsonSerializer.SerializeToUtf8Bytes(bindings), ".layers")];

        static string Normalise(string name) => new string(name.Where(char.IsLetterOrDigit).ToArray()).ToLowerInvariant();
        static bool Matches(string name, string key) =>
            new[] { "basecolor", "albedo", "diffuse", "d", "bc" }.Any(suffix =>
                name == key + suffix || name == "t" + key + suffix || name == suffix + key);
