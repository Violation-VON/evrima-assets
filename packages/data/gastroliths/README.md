# Gateway gastrolith landscape data

Both representations derive from the same native PM_Gravel landscape collision cells and are regenerated from the current server build during asset extraction. Non-landscape surfaces have not been audited.

- `grid.json`: lossless 1.5 m collision-grid row intervals. World coordinates are origin + index * cellSize, in Unreal units.
- `patches.json`: approximate map geometry, in native world X/Y coordinates (Unreal units). `positions` contains source-cell-weighted geometric centroids of individual or clustered native four-connected deposits not represented by an area. Complete-linkage clustering limits the distance between any two constituent deposit centroids to 100 m. `areas` contains polygon rings, exterior first, followed by holes; rings are implicitly closed. Use even-odd filling per area. Centroids can lie outside the source gravel; positions are map markers, not exact consumption coordinates.

Map areas aggregate local and neighborhood gravel density at Gaussian standard deviations of 1.5 m (20% threshold) and 5 m (35% threshold). Native deposits smaller than 100 m² are expanded by 3 m for aggregation only; morphological closing with a 10 m radius joins nearby deposits. Aggregates with at least 100 m² of native gravel, or at least three native deposits and a combined footprint of at least 100 m², receive smoothed and simplified area boundaries (3 m signed-distance smoothing, 2 m polyline simplification). Contour levels account for each constituent native deposit, not only total gravel coverage. Boundary-only contact does not suppress a deposit centroid. Area outlines are approximate and may include intervening non-gravel cells; use the lossless grid for spatial queries.

Regenerate with `python tools/gastrolith-patches.py packages/data/gastroliths/grid.json --out packages/data/gastroliths/patches.json` using Python 3.13 and the versions pinned in `tools/gastrolith-requirements.txt`.

[Extraction provenance](https://github.com/Violation-VON/evrima-assets/blob/6fe84b207df95419e1bbc1c2cf63261f9d454e50/research/README.md).
