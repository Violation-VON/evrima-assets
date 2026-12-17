            // Library discovery and export use native Unreal types, not asset names.
            if (targetFormat.StartsWith("evrima-", StringComparison.Ordinal))
            {
                for (var i = 0; i < pkg.ExportMapLength; i++)
                {
                    var pointer = new FPackageIndex(pkg, i + 1).ResolvedObject;
                    if (pointer?.Object is null) continue;
                    // The client character class defines the actual morph bindings.
                    if (targetFormat == "evrima-index" &&
                        pointer.Class?.Name.Text == "BlueprintGeneratedClass" &&
                        pointer.Object.Value is UClass characterClass)
                    {
                        var morphs = new Dictionary<string, string>(StringComparer.Ordinal);
                        var flags = new Dictionary<string, bool>(StringComparer.Ordinal);
                        UObject? visualCurve = null;
                        bool hasVisualCurve = false;
                        for (UClass? current = characterClass; current != null;
                             current = current.SuperStruct?.Load<UClass>())
                        {
                            var defaults = current.ClassDefaultObject?.Load();
                            if (defaults == null) continue;
                            foreach (var stage in new[] { "Hatchling", "Juvenile", "Subadult", "Elder", "Female" })
                            {
                                if (!morphs.ContainsKey(stage.ToLowerInvariant()) &&
                                    defaults.TryGetValue(out FName morph, stage + "MorphTarget"))
                                    morphs[stage.ToLowerInvariant()] = morph.Text;
                            }
                            foreach (var flag in new[] { "bHasSubadultStage", "bHasElderStage" })
                            {
                                if (!flags.ContainsKey(flag) && defaults.TryGetValue(out bool enabled, flag))
                                    flags[flag] = enabled;
                            }
                            if (!hasVisualCurve &&
                                defaults.TryGetValue(out FPackageIndex curve, "VisualGrowthCurve"))
                            {
                                visualCurve = curve?.Load();
                                hasVisualCurve = true;
                            }
                        }
                        if (morphs.Count > 0 || visualCurve != null)
                        {
                            Console.WriteLine("EVRIMA_ASSET " + JsonConvert.SerializeObject(new
                            {
                                package = package.Path,
                                name = pointer.Name.Text,
                                kind = "character",
                                exportPath = package.Path.SubstringBeforeLast('.') + "/" + pointer.Name.Text,
                                nativeType = pointer.Class.Name.Text,
                                skeleton = (string?)null,
                                morphs, flags, visualCurve
                            }));
                        }
                    }
                    var dummy = ((AbstractUePackage)pkg).ConstructObject(pointer.Class, pkg);
                    var kind = dummy switch
                    {
                        USkeletalMesh => "model",
                        UAnimSequenceBase => "animation",
                        UMaterialInterface => "material",
                        UTexture => "texture",
                        CUE4Parse.UE4.Assets.Exports.Engine.UDataTable => "metadata",
                        CUE4Parse.UE4.Objects.Engine.UDataAsset => "metadata",
                        _ => pointer.Class?.Name.Text switch
                        {
                            "CurveFloat" or "CurveLinearColor" or "CurveVector" or
                            "CurveTable" or "TIDinosaurAssets" or "AnimBlueprintGeneratedClass" or
                            "BlendSpace" or "BlendSpace1D" => "metadata",
                            _ => ""
                        }
                    };
                    if (kind.Length == 0) continue;

                    // Resolve the mesh's actual material references and use the
                    // game's native skin shader contract, not mesh filenames.
                    if (kind == "model")
                    {
                        if (pointer.Object.Value is not USkeletalMesh characterMesh) continue;
                        var hasSkin = false;
                        foreach (var reference in characterMesh.Materials)
                        {
                            var material = reference?.Load<UMaterialInterface>();
                            if (material == null) continue;
                            var parameters = new CMaterialParams2();
                            material.GetParams(parameters, EMaterialDepth.AllLayersNoRef);
                            if (parameters.Textures.ContainsKey("Adult_Base_ColorOverlay") &&
                                parameters.Textures.ContainsKey("Base_Mask"))
                            {
                                hasSkin = true;
                                break;
                            }
                        }
                        if (!hasSkin) continue;
                    }

                    if (targetFormat == "evrima-index")
                    {
                        var name = pointer.Name.Text;
                        var packagePath = package.Path.SubstringBeforeLast('.');
                        var leaf = packagePath.SubstringAfterLast('/');
                        var exportPath = leaf.Equals(name, StringComparison.OrdinalIgnoreCase)
                            ? packagePath : packagePath + "/" + name;
                        string? skeleton = null;
                        if (kind == "model" && pointer.Object.Value is USkeletalMesh mesh)
                            skeleton = mesh.Skeleton?.Load<USkeleton>()?.GetPathName();
                        else if (kind == "animation" && pointer.Object.Value is UAnimationAsset animation)
                            skeleton = animation.Skeleton?.Load<USkeleton>()?.GetPathName();

                        Console.WriteLine("EVRIMA_ASSET " + JsonConvert.SerializeObject(new
                        {
                            package = package.Path, name, kind, skeleton, exportPath,
                            nativeType = pointer.Class?.Name.Text
                        }));
                    }
                    else if (targetFormat == "evrima-" + kind && kind != "metadata")
                    {
                        sessionObjects.Add(pointer.Object.Value);
                    }
                }
                counter++;
                return;
            }

