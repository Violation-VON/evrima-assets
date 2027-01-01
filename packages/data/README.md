# Evrima gameplay data

Typed, browser-safe ESM for The Isle: Evrima. Includes gameplay metadata and Gateway map datasets, with no runtime dependencies.

## Installation

```sh
npm install @evrima-assets/data
```

## Usage

```ts
import {
    characters,
    Diet,
    mutations,
    migrationZones,
    patrolZones,
    sanctuaries,
    SEA_LEVEL,
} from "@evrima-assets/data";

import type { Vector2, Vector3, Zone } from "@evrima-assets/data";
```

Characters and mutations are keyed by their identifiers, and zones by native names. Coordinates and distances use Unreal Engine world-space centimetres (`[x, y]` or `[x, y, z]`). Zone geometry includes spheres, oriented boxes, and splines. `SEA_LEVEL` is the ocean surface elevation in the same units.

### JSON datasets

Import the following subpaths from `@evrima-assets/data` using your runtime's JSON import syntax. TypeScript declarations are included.

| Subpath | Contents |
| --- | --- |
| `characters.json` | Character names and diets |
| `mutations.json` | Mutation definitions and eligibility |
| `zones.json` | Migration, patrol, and sanctuary zones |
| `zones/migration.json` | Migration zones |
| `zones/patrol.json` | Patrol zones |
| `zones/sanctuaries.json` | Sanctuaries |
| `freshwater.json` | Lakes, rivers, and swamps |
| `contours.json` | Terrain contour lines |
| `roads.json` | Roads, paths, bridges, and tunnels |
| `mud.json` | Mud polygons |
| `walls.json` | Perimeter walls, gates, and broken sections |
| `gastroliths/grid.json` | Gravel collision grid |
| `gastroliths/patches.json` | Approximate map locations and area boundaries |

See the [repository documentation](https://github.com/Violation-VON/evrima-assets#native-gameplay-data) for dataset semantics. For character model metadata and binary assets, see [@evrima-assets/models](https://www.npmjs.com/package/@evrima-assets/models).
