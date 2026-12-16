# Gateway 3D world extraction spike

Status: source-level feasibility and an unvalidated local probe. No actual Gateway packages or scene have been extracted in this investigation. Existing dinosaur extraction, manifest, CI and Pages publication are unchanged.

## Findings

- The existing config targets UE 5.6 and launches `/Game/TheIsle/Maps/Game/Gateway/Gateway`. The current pipeline selects only `.uasset` files, then normalises around species, so adding a map glob alone will not work.
- The pinned [CLI source](https://github.com/joric/CUE4Parse.CLI/blob/ab447bbcd4e11f426c41c417cacd937fab71c789/CUE4Parse.CLI/Program.cs) converts normal `.umap` requests to JSON. Its PNG branch does not enqueue UWorld or landscape exports in the inspected dispatch; do not assume it gives usable heightmaps.
- The same revision already has [WorldExporter](https://github.com/joric/CUE4Parse.CLI/blob/ab447bbcd4e11f426c41c417cacd937fab71c789/CUE4Parse-Conversion/Exporters/WorldExporter.cs), [ExportSession](https://github.com/joric/CUE4Parse.CLI/blob/ab447bbcd4e11f426c41c417cacd937fab71c789/CUE4Parse-Conversion/ExportSession.cs), and [UsdWorldFormat](https://github.com/joric/CUE4Parse.CLI/blob/ab447bbcd4e11f426c41c417cacd937fab71c789/CUE4Parse-Conversion/Formats/World/UsdWorldFormat.cs). These support landscape geometry, mesh dependencies, component hierarchy and point instancers. World export supports USD only, not GLB. The opt-in patch exposes this path without changing existing defaults.
- [WorldDto](https://github.com/joric/CUE4Parse.CLI/blob/ab447bbcd4e11f426c41c417cacd937fab71c789/CUE4Parse-Conversion/Dto/WorldDto.cs) walks the persistent level and ordinary streaming levels; non-persistent streaming levels are not automatically exported. Cooked World Partition runtime cells, HLODs, data layers, external actors and level instances require explicit investigation. Gateway's actual package topology is not established by its configured launch path.

## Run locally (Windows)

Use the existing pipeline's build-matched client depot, server mappings, source-built CLI and scanner. Set EVRIMA_CLI and EVRIMA_SCANNER as in update-assets.yaml; use only archives you are authorised to access. The probe does not download the game, launch a server, persist keys, publish data, or invoke the normal extraction pipeline. Output must be a new directory on the same volume as the client archives (hard links; removed in a finally block).

From repository root:

```powershell
python tools/world_probe.py probe --mode list --output .work/world-list
python tools/world_probe.py probe --mode json --output .work/world-json
```

Inspect inventory.json for all mounted .umap paths and Gateway-name candidates, then select an actual cell or small map using --package. The default JSON selection is the expected Gateway persistent package path, not a confirmed on-disk name. If it is absent, use the discovered exact path. A name match is only a heuristic; inspect runtime references for cells without Gateway in their names. The default selection limit is one.

To expose the experimental world exporter, apply the patch to a separate checkout at the pinned CLI revision (not the repository's existing exporter binaries), then build it with the same native libraries and source fixes as the existing workflow.

```powershell
python tools/world_probe.py patch-cli C:/src/cue4parse-source
# Run the existing workflow's source-build steps locally against that checkout.
# Point EVRIMA_CLI at the newly built experimental executable.
python tools/world_probe.py probe --mode usd --output .work/world-usd
```

The patch is guarded against revision and source-anchor drift and is intended to be applied once. USD mode disables material export for the first geometry-only test; some material references may remain unresolved. It deliberately does not claim successful world reconstruction merely because files exist. The original CLI silently falls back to JSON for maps, so a USD presence check is necessary but insufficient. Do not run broad USD exports before confirming output size and memory consumption on a single cell.

## Validation / next milestones

1. Confirm map inventory and JSON export counts; inspect UWorld, ULevel, WorldPartition/runtime hash and referenced package paths. Build a reachable cell inventory and classify HLOD versus source detail to prevent duplicate geometry. Record unresolved references and export failures.
2. Open one USDA stage in Blender or OpenUSD; compare actor/component placements, landscape bounds and elevations against known landmarks. Audit stage axis/units and transform hierarchy, instancer counts and referenced files. Explicitly export non-persistent and generated runtime cells as needed. Verify instance-local versus world-space transforms, negative scales and parent transforms.
3. For terrain, prefer existing landscape mesh conversion if complete; otherwise decode the 16-bit height samples with landscape component subsection layout, texture scale/bias, section offsets, component transforms, and visibility masks. Unreal height is centred at 32768 with a local scale of 1/128 before component Z scale. Do not interpret normal channels as height or stitch by filename alone. Check seams and representative elevations.
4. Export static meshes once per full object path, retain component overrides and instance transforms. Check Nanite fallback geometry, foliage/grass data, water/splines, and PCG or other runtime-only content separately. Reproduce appearance later; Unreal material graphs do not directly translate to glTF.
5. Produce spatially tiled GLBs and an independent world manifest for Three.js, retaining source build, bounds, coordinates, transforms, hashes, and missing-asset diagnostics. Unreal uses centimetres and Z-up; glTF uses metres and Y-up. Validate conversion against a known point and nontrivial transform rather than applying a second conversion to already converted meshes. Use instancing and tile streaming rather than a monolithic GLB.
6. Only after a successful local proof, design a separately gated CI workflow with read-only repository permissions and private/local outputs. Current update-assets.yaml is default-branch gated and publishes the dinosaur snapshot; do not repurpose it. Review redistribution rights before uploading any extracted game content.

## Limitations

This patch has not been compiled or run with game data. JSON file counts and USD existence are smoke checks, not geometry correctness or dependency completeness. Actual cooked Gateway package names, world partition format, landscape storage, output size and rendering fidelity remain unverified. No new dependency is required by the Python probe itself.

## Whole-world overhead and distant view

Prioritise complete terrain coverage before ground-level fidelity. Produce a coarse elevation surface covering the full map, shoreline/water geometry, major structures and forest canopy coverage. The first client-facing deliverable should support both orthographic overhead and orbitable perspective cameras, with known world bounds and a consistent coordinate system. Coarse global terrain stays visible while optional finer tiles replace it locally. Keep distant vegetation as coverage or instanced low-poly proxies; do not generate every grass blade.

The USD probe defaults to Lowest mesh quality for static meshes; the pinned [landscape conversion source](https://github.com/joric/CUE4Parse.CLI/blob/ab447bbcd4e11f426c41c417cacd937fab71c789/CUE4Parse-Conversion/Dto/MeshLodDto.LandscapeMesh.cs) currently hardcodes landscape export LOD 0. Terrain must therefore be resampled or decimated separately, preserving boundary vertices and seams. Lowest mesh quality alone is not a whole-world optimisation. Validate cell coverage, elevation ranges, coastline, missing references and bounding boxes before assembling a coarse scene.

The branch-only workflow .github/workflows/world-research.yaml reuses the established Windows setup and build detection, discovers map packages, exports root metadata and attempts a low-LOD root USD smoke test. It has read-only repository permissions, no publication steps, and uploads inventory/summary JSON only, not game geometry, mappings, credentials or logs. It does not modify the existing deployment workflow. The root probe may fail or omit runtime cells; the inventory is retained even if the later steps fail. The branch push trigger is scoped to the research branch; manual dispatch availability depends on GitHub workflow registration.
