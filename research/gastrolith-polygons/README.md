# Gastrolith map polygons

Exact horizontal boundaries of the verified Gateway landscape gravel mask.
Each part contains polygons represented as arrays of rings: exterior first,
then interior holes. Rings are implicitly closed. Coordinates are integer grid
vertices; convert to Unreal world coordinates with
`worldX = origin[0] + x * cellSize[0]` and likewise for Y.
Append the first vertex when a rendering API requires explicit closure.
Use even-odd filling; diagonal contacts can produce touching boundaries.
The data is planar, not geographic GeoJSON.

The index lists all parts. No simplification beyond removal of collinear
vertices is applied. Scanline rasterisation reproduces every source row
exactly. The original run-length mask remains the compact canonical evidence.
Regenerate with `python tools/polygonise-gateway-gravel.py`.

This research output covers landscape only; non-landscape surfaces remain
unaudited. No production package or release is changed.
