# Evrima assets

[Interactive demo](https://violation-von.github.io/evrima-assets/)

Automatically extracted Three.js-compatible animated GLBs, PNG textures, materials, and native game metadata, organised by species under `assets/`. `manifest.json` is the single library catalog, with build IDs, file hashes, species metadata, animation names, morph targets, and texture bindings. Paths are relative to `assets/`. Use Git LFS when cloning the assets. The demo approximates Unreal's skin shader and growth logic.

## Repository layout

- `assets/` and `manifest.json`: published asset library and catalogue.
- `site/`: interactive demo source.
- `tools/`: extraction, animation conversion, mappings, configuration, and Pages packaging.
- `.github/workflows/`: automated extraction and deployment.

The extraction entry point is `python tools/pipeline.py --help` (full extraction requires Windows). The Pages builder is `python tools/build_pages.py --help` (requires Pillow). Run these commands from the repository root; the default extraction workspace remains the ignored `.work/` directory.
