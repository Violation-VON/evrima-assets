# Evrima assets

[Interactive demo](https://violation-von.github.io/evrima-assets/)

Automatically extracted Three.js-compatible animated GLBs, PNG textures, materials, and native game metadata, organised by species under `assets/`. The repository is an asset and game-data library; `manifest.json` lists the exported files, their sizes, source paths, native animations, morph targets and material bindings. Paths are relative to `assets/`. Use Git LFS when cloning the binary assets.

## Repository layout

- `assets/` and `manifest.json`: asset library and catalogue.
- `site/`: interactive demo.
- `tools/`: extraction, native animation conversion, mappings, configuration, dependency builds and Pages packaging.
- `.github/workflows/`: extraction and deployment orchestration.

The extraction entry point is `python tools/pipeline.py --help` (Windows). The default extraction workspace is `.work/`.

## Asset policy

Committed JSON remains readable and retains native tokens, with LF line endings. PNG and GLB files are exported in their intended formats. Animation conversion preserves native clip names and removes redundant held samples directly. No cross-species animations are substituted.

The viewer approximates Unreal's shader and growth behaviour; absent native scale data leaves the model at its original scale.

Pages copies PNG and GLB files unchanged, with no resizing or trial compression. Native skin, material and growth information is resolved into the generated catalogue; raw game JSON is not copied to the demo. Other native metadata is retained for library consumers.

Asset identity uses the full native object path. Material roles derive from native parameters and mesh slots; growth curves are associated with their species before packaging. The animation menu exposes native clips, including names outside the recognised movement roles.

Discovery uses native Unreal object classes inside the dinosaur asset namespaces. Species are not enumerated in configuration. Models with multiple native meshes retain all variants, and animation association uses the original skeleton reference rather than names or estimated bone compatibility.
