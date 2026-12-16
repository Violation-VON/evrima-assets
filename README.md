# Evrima web assets

[Interactive demo](https://violation-von.github.io/evrima-assets/)

Web-ready animated glTF binary models and textures extracted from Evrima. Clone with Git LFS to obtain binary assets. The readable `manifest.json` contains model paths, animation names and durations, morph targets, material bindings, skin themes, and growth curves. Paths are relative to `assets/`.

Raw Unreal JSON, material dumps, gameplay statistics, cooked packages, and conversion intermediates are not published. Extraction resolves them into the final manifest and deletes them before caching, committing, or deploying assets.

- `assets/`: browser-ready binary assets.
- `manifest.json`: browser-facing asset catalogue.
- `site/`: Three.js demo.
- `tools/`: extraction and web packaging.
- `.github/workflows/`: automated updates and Pages deployment.

Native Unreal types determine asset discovery; original skeleton references associate animations with models. Species and animation filenames are not allowlisted. Pages copies the finished assets and adapts catalogue URLs; it does not process native data.

## Web compression

New snapshots use lossless `EXT_meshopt_compression` for compatible GLB geometry and animation buffers. The viewer includes the meshopt decoder. Animation sample buffers are grouped by element width. Eight-bit RGB/RGBA textures use lossless WebP with transparent RGB preserved; other PNG encodings remain PNG. Original dimensions, morph targets, animation precision, and texture channel values are retained. The format policy is fixed: no per-run size comparison, downsampling, or compression trial.

Animation conversion indexes native clip filenames and decodes each clip only for its matching model. Shared-skeleton meshes reuse the source files, without retaining decoded tracks for the entire library in memory.

Models are geometry-only GLBs. Native animation clips are individual, losslessly compressed GLBs, stored once per original Unreal skeleton and fetched when selected. The readable manifest indexes animation banks; models sharing a skeleton reference the same bank. The cooked asset registry also supplies animation candidates outside the dinosaur directories, matched against the discovered skeletons.
