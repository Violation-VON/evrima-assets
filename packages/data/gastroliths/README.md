# Gateway gastrolith landscape data

Server build 27525464 (Evrima 0.22.198). Both representations cover the same native PM_Gravel landscape collision cells. This is a versioned snapshot, not automatically refreshed by the current extractor. Non-landscape surfaces have not been audited.

Import grid.json for exact row intervals or polygons.json for approximate map rendering via @evrima-assets/data/gastroliths/*.json. Coordinates are integer grid indices; world coordinates are origin + index * cellSize, in Unreal units. Rings are implicitly closed, exterior first, followed by holes. Use even-odd filling. Map outlines use up to 5 m Douglas–Peucker tolerance, reduced when ring checks fail; patches and holes smaller than 20.25 m² are omitted. Separate outlines may overlap after simplification. Use the exact grid for spatial queries. Regenerate with `node tools/verify-gastroliths.mjs --write`.

[Extraction provenance](https://github.com/Violation-VON/evrima-assets/blob/6fe84b207df95419e1bbc1c2cf63261f9d454e50/research/README.md).
