            // Library discovery and export use native Unreal types, not asset names.
            if (targetFormat.StartsWith("evrima-", StringComparison.Ordinal))
            {
                for (var i = 0; i < pkg.ExportMapLength; i++)
                {
                    var pointer = new FPackageIndex(pkg, i + 1).ResolvedObject;
                    if (pointer?.Object is null) continue;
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
                            "CurveTable" or "TIDinosaurAssets" => "metadata",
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

