# Gateway gastrolith landscape data

Both representations derive from the same native PM_Gravel landscape collision cells and are regenerated from the current server build during asset extraction. Non-landscape surfaces have not been audited. `gastrolithServerBuild` exported by the package identifies the Steam server build used for both datasets.

- `grid.json`: lossless 1.5 m collision-grid row intervals. Cell corners are `origin + index * cellSize`; cell centers are `origin + (index + 0.5) * cellSize`, in Unreal units.
- `patches.json`: approximate map geometry, in native world X/Y coordinates (Unreal units). `positions` contains source-cell-weighted geometric centroids of individual or clustered native four-connected deposits not represented by an area, snapped to the nearest constituent gravel cell center when the centroid falls outside those deposits. Complete-linkage clustering limits the distance between any two constituent deposit centroids to 100 m. `areas` contains polygon rings, exterior first, followed by holes; rings are implicitly closed. Use even-odd filling per area.

Map areas aggregate local and neighborhood gravel density at Gaussian standard deviations of 1.5 m (20% threshold) and 5 m (35% threshold). Native deposits smaller than 100 m² are expanded by 3 m for aggregation only; morphological closing with a 10 m radius joins nearby deposits. Aggregates with at least 100 m² of native gravel, or at least three native deposits and a combined footprint of at least 100 m², receive smoothed and simplified area boundaries (3 m signed-distance smoothing, 2 m polyline simplification). Contour levels account for each constituent native deposit, not only total gravel coverage. Boundary-only contact does not suppress a deposit centroid. Area outlines are approximate and may include intervening non-gravel cells; use the lossless grid for spatial queries.

Regenerate with `python tools/gastrolith_patches.py packages/data/gastroliths/grid.json --out packages/data/gastroliths/patches.json` using Python 3.13 and the versions pinned in `tools/gastrolith-requirements.txt`.

## Extraction evidence

On the originally investigated server build 27525464 (0.22.198), the runtime and cooked inventories agreed on all 1,024 landscape collision components and their ordered material references. The 258 components referencing gravel were decoded; 93 runtime landscape hits confirmed the height orientation. Native grazing code was independently verified to select gastrolith ingestion for physical surface 19 (`PM_Gravel`). See the [collision extraction](https://github.com/Violation-VON/evrima-assets/actions/runs/51398312851) and [native caller audit](https://github.com/Violation-VON/evrima-assets/actions/runs/51401315798).
