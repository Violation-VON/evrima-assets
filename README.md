# Evrima web assets

[Interactive demo](https://violation-von.github.io/evrima-assets/)

Web-ready animated glTF binary models and textures extracted from Evrima. Versioned binary assets are distributed through GitHub Releases rather than committed to the branch. The readable `manifest.json` contains model paths, animation names and durations, morph targets, material bindings, skin themes, and growth curves. Paths are relative to `assets/`.

Raw Unreal JSON, material dumps, cooked packages, and conversion intermediates are not published. Selected native gameplay data is published separately as described below. Extraction resolves them into the final manifest and deletes them before caching, committing, or deploying assets.

- `characters/` (inside the release archive and installed models package): browser-ready character models, textures, and shared animation banks.
- `assets/characters.json`: native character names and diets.
- `assets/mutations.json`: native mutation definitions and eligibility categories.
- `assets/zones/`: Gateway zone geometry.
- `manifest.json`: browser-facing asset catalogue.
- `site/`: Three.js demo.
- `tools/`: extraction and web packaging.
- `.github/workflows/`: automated updates and Pages deployment.

Native Unreal types determine asset discovery; original skeleton references associate animations with models. Species and animation filenames are not allowlisted. Pages copies the finished assets and adapts catalogue URLs; it does not process native data.

## Web compression

New snapshots use lossless `EXT_meshopt_compression` for compatible GLB geometry and animation buffers. The viewer includes the meshopt decoder. Animation sample buffers are grouped by element width. Eight-bit RGB/RGBA textures use lossless WebP with transparent RGB preserved; other PNG encodings remain PNG. Original dimensions, morph targets, animation precision, and texture channel values are retained. The format policy is fixed: no per-run size comparison, downsampling, or compression trial.

Animation conversion indexes native clip filenames and decodes each clip only for its matching model. Shared-skeleton meshes reuse the source files, without retaining decoded tracks for the entire library in memory.

Models are geometry-only GLBs. Native animation clips are individual, losslessly compressed GLBs, stored once per original Unreal skeleton and fetched when selected. The readable manifest indexes animation banks; models sharing a skeleton reference the same bank. The cooked asset registry also supplies animation candidates outside the dinosaur directories, matched against the discovered skeletons.

## Native gameplay data

The `NativeDataExtractor` UE4SS mod (`tools/extract-native-data.lua`) extracts reflected game data and generates the USMAP mappings in the same dedicated-server session (`--phase native-data`). Files are indented, deterministically ordered JSON for readable Git diffs, and use the same build as the snapshot:

- `assets/characters.json`: object keyed by the character directory ID (lowercase, matching `assets/characters/<id>/`), with `name` and `diet` fields from `TIGameModeBase.CookedClasses` and `AvailableClasses`. Disabled cooked characters are retained. Only the three character-selection categories are included: `herbivore`, `omnivore`, and `carnivore`, from the native diet enum.
- `assets/mutations.json`: object keyed by the native mutation name from the live `TIGameModeBase.LifecycleMutations` registry (`FMutationsData`). Contains `description`, `values` (life 1, 2, and 3, in that order), `diet`, `requiresUnlock`, `femaleOnly`, and `exceptional`. Diet and exceptional status are decoded from the native `ETIMutationTypes` enum: `Generic` means `any`, `Herbivore` and `Carnivore` retain their named diet, and `exceptional` indicates the corresponding native exceptional enum variant. Slot eligibility is not exported because the game's actual slot-selection logic has not yet been verified. `requiresUnlock` is the native `bHasRequirement` flag; it is not an inferred quest description or a guarantee of species-specific eligibility. `femaleOnly` is measured through `TICharacterBase.GetAllEnabledLifecycleMutations` on native character instances of each diet, comparing the two verified sexes after satisfying the explicit native unlock requirements. `true` means female-only; `false` means available to both sexes. Male-only, conflicting, or unobserved eligibility fails extraction. Effect values retain the native units, not percentages, and are written as the shortest decimals that round-trip to the original single-precision values. All authored entries, including internal-looking names, are preserved.
- `assets/zones/migration.json`: registered edible spawners with native migration enabled (`bShouldUseMigration`) and eligibility for species or player migration, excluding sanctuaries.
- `assets/zones/patrol.json`: legacy export category for registered, migration-enabled edible spawners with neither native migration-eligibility flag set, excluding sanctuaries. The current game removed its explicit patrol flag and patrol-only registry in 0.22.164. The category is defined by the current native flags; zone labels are used only as output keys.
- `assets/zones/sanctuaries.json`: edible spawners marked as sanctuaries.
Mass migration is a dynamic selection of an existing migration zone. No separate mass-migration geometry or live state is published.

Each file is an object keyed by the native `ZoneDebugLabel`, with geometry as its value. No transient actor ID, live migration assignment, or classification flags are included. Coordinates and distances use Unreal world-space centimetres (`x`, `y`, `z`); there is no map projection, axis swap, or conversion to metres. Spheres have `center` and scaled `radius`, boxes have `center`, scaled `halfExtent` and world `rotation` (pitch, yaw, and roll in degrees), and custom areas have the game's generated `SplineShapePointsList` polygon points in their native order. No bounding boxes are substituted for polygons.

Zone exports enumerate the native `TIMigrationManager.AllEdibleSpawners` registry in Gateway. Migration, patrol, and sanctuary categories are mutually exclusive. Non-sanctuary food spawners with migration disabled are excluded, including subordinate food spawners; they are not independent zones. Missing flags, invalid or duplicate entries, empty required categories, or a mismatch in the total registered count fail extraction. The `data` field in the manifest and Pages catalogue points to the generated files.

## npm packages

`@evrima-assets/meta` exports browser-safe, dependency-free ESM generated from the native gameplay JSON and the asset catalogue. TypeScript interfaces live with their corresponding modules. The binary paths are relative to the models package and are not rewritten to a CDN URL.

```ts
import { characters, mutations, migrationZones, patrolZones, sanctuaries } from '@evrima-assets/meta';
```

`@evrima-assets/models` contains the installation CLI and a version-specific archive URL, byte length, and SHA-256 digest. Its package exports map `./characters/*` to the files installed under `characters/`. The tarball deliberately excludes these binary files; the postinstall command `evrima-assets --output .` downloads and verifies the release archive before unpacking it. Node 22+ and a compatible `tar` executable on PATH are required for installation, not at browser runtime. Install scripts must be explicitly permitted in package managers that block them. Vite, if used by the consumer, can resolve GLB URLs using its own asset import syntax:

```ts
import modelUrl from '@evrima-assets/models/characters/stegosaurus/model.glb?url';
```

Other runtimes and bundlers may resolve or serve the same package subpath directly. The CLI is not exported to browser code. Use the same CLI for a manual download:

```sh
npx --ignore-scripts @evrima-assets/models@0.1.0 --output ./assets
```

`--output` is the directory in which `characters/` is created. The invoked package version determines the exact archive; the CLI does not look up `latest` at runtime. It caches the verified archive and refuses to overwrite an unmanaged character directory.

### Automated releases

The existing hourly job (minute 17 UTC) detects client/server Steam build changes and restores the current release if its extraction cache is evicted. On changed content or package source it builds the two npm tarballs, uploads an archive and release descriptor to a draft GitHub Release, publishes the release, then commits only the gameplay JSON, catalogue, and `release.json`. The first run migrates the previously committed binary snapshot only after successful release publication. The release version is incremented independently of the Steam build IDs. Git history is not rewritten.

npm publishing is gated by repository variable `NPM_PUBLISH_ENABLED=true`. Bootstrap the two public package names in the `evrima-assets` npm scope with the exact npm tarballs attached to the GitHub Release. Configure each package's Trusted Publisher for organization `Violation-VON`, repository `evrima-assets`, workflow `update-assets.yaml`, allowing direct publishing and dist-tag management. Then set the repository variable. The scheduled job publishes missing versions and verifies existing registry tarball integrity before promoting both packages to `latest`. No long-lived npm token is needed. Enable immutable releases in the repository settings to prevent replacing a published release asset.

