# Evrima assets

[Interactive demo](https://violation-von.github.io/evrima-assets/)

Automatically extracted Three.js-compatible animated GLBs, PNG textures, materials, and native game metadata, organised by species under `assets/`. `manifest.json` is the single library catalog, with build IDs, file hashes, species metadata, animation names, morph targets, and texture bindings. Paths are relative to `assets/`. Use Git LFS when cloning the assets. The demo approximates Unreal's skin shader and growth logic.

## Repository layout

- `assets/` and `manifest.json`: published asset library and catalogue.
- `site/`: interactive demo source.
- `tools/`: extraction, animation conversion, mappings, configuration, and Pages packaging.
- `.github/workflows/`: automated extraction and deployment.

The extraction entry point is `python tools/pipeline.py --help` (full extraction requires Windows). The Pages builder is `python tools/build_pages.py --help` (requires Pillow). Run these commands from the repository root; the default extraction workspace remains the ignored `.work/` directory.

## Maintenance rules

- Use material bindings and native metadata rather than per-species rendering fixes. Grounding and framing are independent and species-agnostic.
- `site/animation-rules.json` is the shared source of animation roles for extraction and preview. The explicit donor mapping is a requested preview feature, not a native animation claim.
- Pin supported dependency releases; upgrade the source-patched native exporter and downloader only after validating their patch anchors and real exports.
- Preserve raw asset bytes, validate every export, and run regression tests before publishing. Unknown native parameters and skin-code blocks remain unknown rather than being guessed.

Published JSON metadata is minified when the saving is at least 10%, preserving all JSON tokens (including exact numeric literals and string escapes). The publication step refreshes the byte counts and SHA-256 hashes before committing assets. Original PNG and GLB formats remain unchanged.
