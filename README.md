# Evrima web assets

[Interactive demo](https://violation-von.github.io/evrima-assets/)

Web-ready animated glTF binary models and textures extracted from Evrima. Versioned binary assets are distributed through GitHub Releases rather than committed to the branch. The readable `manifest.json` contains model paths, animation names and durations, morph targets, material bindings, skin themes, and growth curves. Paths are relative to `assets/`.

Raw Unreal JSON, material dumps, cooked packages, and conversion intermediates are not published. Selected native gameplay data is published separately as described below. Extraction resolves them into the final manifest and deletes them before caching, committing, or deploying assets.

- `characters/` (inside the release archive and installed models package): browser-ready character models, textures, and shared animation banks.
- `assets/characters.json`: native character names and diets.
- `assets/mutations.json`: native mutation definitions and eligibility categories.
- `assets/zones/`: Gateway zone geometry.
- `assets/gastroliths/`: lossless Gateway gravel collision grid and generalized map locations.
- `manifest.json`: browser-facing asset catalogue.
- `site/`: TypeScript, Vite, and Three.js skin editor consuming the published models package. Viewer source is under `site/src/`, organised into `animation/`, `skin/`, `viewer/`, and `ui/` modules.
- `tools/`: extraction and web packaging.
- `.github/workflows/`: automated updates and Pages deployment.

Native Unreal types determine asset discovery; original skeleton references associate animations with models. Species and animation filenames are not allowlisted. The Pages viewer uses the published models package directly; it does not process native data.

## Web compression

New snapshots use lossless `EXT_meshopt_compression` for compatible GLB geometry and animation buffers. The viewer includes the meshopt decoder. Animation sample buffers are grouped by element width. Eight-bit RGB/RGBA textures use lossless WebP with transparent RGB preserved; other PNG encodings remain PNG. Original dimensions, morph targets, animation precision, and texture channel values are retained. The format policy is fixed: no per-run size comparison, downsampling, or compression trial.

Animation conversion indexes native clip filenames and decodes each clip only for its matching model. Shared-skeleton meshes reuse the source files, without retaining decoded tracks for the entire library in memory.

Models are geometry-only GLBs. Native animation clips are individual, losslessly compressed GLBs, stored once per original Unreal skeleton and fetched when selected. The readable manifest indexes animation banks by the normalized native skeleton object name; models sharing the same full native skeleton path reference the same bank. Ambiguous bank names fail extraction rather than merge different skeletons. The cooked asset registry also supplies animation candidates outside the dinosaur directories, matched against the discovered skeletons.

## Native gameplay data

The `NativeDataExtractor` UE4SS mod (`tools/extract-native-data.lua`) extracts reflected game data and generates the USMAP mappings in the same dedicated-server session (`--phase native-data`). Files are indented, deterministically ordered JSON for readable Git diffs, and use the same build as the snapshot:

- `assets/characters.json`: object keyed by the character directory ID (lowercase, matching `assets/characters/<id>/`), with `name` and `diet` fields from `TIGameModeBase.CookedClasses` and `AvailableClasses`. Disabled cooked characters are retained. Only the three character-selection categories are included: `herbivore`, `omnivore`, and `carnivore`, from the native diet enum.
- `assets/mutations.json`: object keyed by the native mutation name from the live `TIGameModeBase.LifecycleMutations` registry (`FMutationsData`). Contains `description`, `values` (life 1, 2, and 3, in that order), `diet`, `requiresUnlock`, `femaleOnly`, and `exceptional`. Diet and exceptional status are decoded from the native `ETIMutationTypes` enum: `Generic` means `any`, `Herbivore` and `Carnivore` retain their named diet, and `exceptional` indicates the corresponding native exceptional enum variant. Slot eligibility is not exported because the game's actual slot-selection logic has not yet been verified. `requiresUnlock` is the native `bHasRequirement` flag; it is not an inferred quest description or a guarantee of species-specific eligibility. `femaleOnly` is measured through `TICharacterBase.GetAllEnabledLifecycleMutations` on native character instances of each diet, comparing the two verified sexes after satisfying the explicit native unlock requirements. `true` means female-only; `false` means available to both sexes. Male-only, conflicting, or unobserved eligibility fails extraction. Effect values retain the native units, not percentages, and are written as the shortest decimals that round-trip to the original single-precision values. All authored entries, including internal-looking names, are preserved.
- `assets/zones/migration.json`: registered edible spawners with native migration enabled (`bShouldUseMigration`) and eligibility for species or player migration, excluding sanctuaries.
- `assets/zones/patrol.json`: legacy export category for registered, migration-enabled edible spawners with neither native migration-eligibility flag set, excluding sanctuaries. The current game removed its explicit patrol flag and patrol-only registry in 0.22.164. The category is defined by the current native flags; zone labels are used only as output keys.
- `assets/zones/sanctuaries.json`: edible spawners marked as sanctuaries.
- `assets/freshwater.json`: freshwater polygons classified as lake, river, or swamp.
- `assets/contours.json`: terrain contour lines with native elevations. Import `SEA_LEVEL` from `@evrima-assets/data` for the ocean surface elevation in the same units.
- `assets/roads.json`: road, path, cave path, bridge, and tunnel polylines. Includes inferred dirt corridors and bridge spans.
- `assets/mud.json`: mud polygons.
- `assets/walls.json`: perimeter wall polylines, gates, and broken sections in native XY coordinates.
- `assets/gastroliths/grid.json`: lossless native landscape gravel collision cells, encoded as row intervals.
- `assets/gastroliths/patches.json`: approximate area boundaries and positions for map rendering.

Mass migration is a dynamic selection of an existing migration zone. No separate mass-migration geometry or live state is published.

Each zone file is an object keyed by the native `ZoneDebugLabel`, with geometry as its value. No transient actor ID, live migration assignment, or classification flags are included. Coordinates and distances use Unreal world-space centimetres, with each vector serialized as `[x, y, z]`; there is no map projection, axis swap, or conversion to metres. Spheres have `center` and scaled `radius`, boxes have `center`, scaled `halfExtent` and world `rotation` (pitch, yaw, and roll in degrees), and custom areas have `type: "spline"` and retain the closed native `AreaSpline` geometry. Each control point contains its input key, world-space position, incoming and outgoing tangents, and native `ESplinePointType`. `loopKey` specifies the closing input key. Evaluate the spline segments rather than joining the control points as a polygon; interior `SplineShapePointsList` samples are not boundary vertices.

Zone exports enumerate the native `TIMigrationManager.AllEdibleSpawners` registry in Gateway. Migration, patrol, and sanctuary categories are mutually exclusive. Non-sanctuary food spawners with migration disabled are excluded, including subordinate food spawners; they are not independent zones. Missing flags, invalid or duplicate entries, empty required categories, or a mismatch in the total registered count fail extraction. The `data` field in the manifest points to the generated files.

## npm packages

`@evrima-assets/data` exports browser-safe, dependency-free ESM generated from the native gameplay JSON and the asset catalogue. Shared types (`Vector2`, `Vector3`, `Rotation`, and `Diet`) and dataset-specific types are exported from the package root. `Vector` remains an alias for `Vector3`. The generated dictionaries retain their exact keys (for example, `keyof typeof characters`), and the diet enum uses `Diet.HERBIVORE`, `Diet.OMNIVORE`, and `Diet.CARNIVORE`. The binary paths are relative to the models package and are not rewritten to a CDN URL.

```ts
import { characters, Diet, mutations, migrationZones, patrolZones, sanctuaries } from "@evrima-assets/data";
import { models, animationBanks, sharedTextures } from "@evrima-assets/models";
```

`@evrima-assets/models` contains the installation CLI and a plain-text `characters.sha256` file containing the expected SHA-256 digest. Its package exports map `./characters/*` to the files installed under `characters/`. The tarball deliberately excludes these binary files; the postinstall command `evrima-assets --output .` derives the release archive URL from the package version and repository in `package.json`, then downloads it and checks its SHA-256 before unpacking it. The downloader is an npm-compatible CLI using Node-compatible filesystem and process APIs; a compatible `tar` executable is needed when running it. Neither the data nor model metadata imports the CLI or has a Node engine requirement. Install scripts must be explicitly permitted in package managers that block them. Vite, if used by the consumer, can resolve GLB URLs using its own asset import syntax:

```ts
import modelUrl from '@evrima-assets/models/characters/stegosaurus/model.glb?url';
```

Raw JSON is also exported by the data package: `@evrima-assets/data/characters.json`, `@evrima-assets/data/mutations.json`, `@evrima-assets/data/freshwater.json`, `@evrima-assets/data/contours.json`, `@evrima-assets/data/roads.json`, `@evrima-assets/data/mud.json`, `@evrima-assets/data/walls.json`, `@evrima-assets/data/zones.json` (all three zone groups), `@evrima-assets/data/zones/{migration,patrol,sanctuaries}.json`, `@evrima-assets/data/gastroliths/grid.json`, and `@evrima-assets/data/gastroliths/patches.json`. TypeScript-aware resolvers that honor package exports can use the accompanying declarations. Use your runtime's JSON import syntax.

Other runtimes and bundlers may resolve or serve the same package subpath directly. The CLI is not exported to browser code. Use the same CLI for a manual download:

```sh
npx --ignore-scripts @evrima-assets/models@0.1.1 --output ./assets
```

`--output` is the directory in which `characters/` is created. The invoked package version determines the exact archive; the CLI does not look up `latest` at runtime. It caches the verified archive and refuses to overwrite an unmanaged character directory.

### Gateway topography

Run **Update Evrima assets** manually on the branch to render with only **Render only the Gateway topographic PNG** selected. Download `Gateway.png` from the `gateway-topography-<server build>` workflow artifact.

GitHub Actions caches the native height grid, sea level, and water triangles by server build and extraction source. Changes to `tools/render_topography.py` reuse this cache when available, skipping the server installation, exporter, and terrain extraction. A cache miss rebuilds the inputs before rendering. Only the PNG is uploaded as a workflow artifact.

The 38,400 × 38,400 PNG spans the full 12,192 m landscape at 31.75 cm per pixel. Heights are interpolated between native samples 1.5 m apart. Only below-sea-level terrain connected to the grid boundary is shaded as ocean. North is up. Parallel sunlight at 295° azimuth and 16° elevation models late afternoon in the southern tropics and casts long shadows from ridges across valleys and water. Shadow edges soften with distance from the blocking ridge, using an effective angular width of 1.8° for cartographic readability. Local relief at three scales remains visible in shade. A thin blue line marks the water’s edge, and subtle grain affects colour only. Lake and swamp planes and river splines are sampled against the landscape to estimate water depth and shade the shallows. The renderer does not use the simplified contour or freshwater exports. The image contains no contour lines, labels, or markers. This mode skips character extraction, snapshot commits, and publication.

### Skin editor

Run the viewer locally:

```sh
cd site
npm ci
npm run dev
```

Extract a release's `characters.tar.gz` into `site/public/`, without its top-level `characters/` directory, before starting Vite. The editor imports model metadata from `packages/models/src` and loads the selected model, textures, and animations on demand. Run `npm run build` to type-check the source and build the static Pages output in `site/dist/`.

### Releases

All update runs share one queue. Only one runs at a time, and up to 100 can wait. A scheduled check cannot displace a queued tag run.

Pushes to `main` that touch `tools/` or the update workflow compare stage fingerprints against the recorded game builds. Only affected stages rebuild. Branch pushes never publish npm packages or GitHub releases. Hourly checks at minute 17 UTC also detect new game builds. Both paths commit generated package sources, datasets, the manifest, and the character archive checksum to `main` before any release. Developer commits since the latest release pause automatic publication while extraction continues.

For developer releases, **push a tag only**. The workflow attaches the generated archive to a draft before publishing. GitHub prevents adding assets to an immutable release after publication.

Wait for the push workflow to finish and pull the prepared snapshot if extraction inputs changed. Push a stable tag such as `v1.2.0` at the prepared tip of `main`, using a higher version than the last release. Tag runs use the pushed commit even if `main` advances while queued. They skip Steam and extraction. They build both packages from the tagged files and verify the character archive against `packages/models/characters.sha256`. Publication never commits to `main`.

Unpublished character archives are stored as checksum-named Actions artifacts for up to 90 days. Scheduled checks recover missing archives from cache or extraction. Manual runs validate extraction without publishing unless resuming a prepared release.

Scheduled releases compare character, mutation, migration zone, patrol zone, sanctuary, model, and animation bank keys with the published snapshot. Removing or renaming a key increments the major version. Adding keys without removals increments the minor version. Other content changes increment the patch version. Identical output only updates build provenance. These rules also apply before 1.0.

The workflow packs both npm packages and the verified binary archive into a temporary Actions artifact. The publish job creates and publishes the GitHub release containing `characters.tar.gz`, then publishes both npm versions to `latest` without waiting for npm to serve them, and leaves the tagged commit unchanged. The npm tarballs are not GitHub release assets. Published releases, tags, and npm versions are never replaced. Scheduled publication skips any version number already used by a tag or an npm package.

The workflow uses npm trusted publishing (GitHub Actions OIDC) exclusively. No npm token or secret is required.

The packages are already bootstrapped. Both trusted publishers use GitHub Actions, owner `Violation-VON`, repository `evrima-assets`, workflow `update-assets.yaml`, no environment, and allow direct publishing.

[Update Evrima assets](https://github.com/Violation-VON/evrima-assets/actions/workflows/update-assets.yaml) has three jobs:
- `extract` detects changes, reuses cached assets when possible, and prepares releases.
- `publish` publishes changed assets automatically using OIDC.
- `deploy` builds the current `site/` on `main` against the released model metadata and verified archive. Viewer changes deploy independently of package releases.

On a snapshot cache miss, the workflow compares per-stage fingerprints with the published manifest. Gateway changes reuse the verified character archive. Client updates rebuild character assets and reuse server datasets unless character directory IDs change. Server updates rebuild all server datasets and reuse the published character archive. SteamCMD installations must match the requested server build before caching or extraction. Shared extractor changes, missing stage fingerprints, and forced runs also trigger full extraction.

New releases and Pages deployments wait until both npm packages are available and their integrity values match the release. For a failed publication, rerun the failed publish job. Alternatively, run the workflow on the default branch with `resume_run_id` set to the completed run's numeric ID (the number following `/actions/runs/` in its URL). Both paths reuse the original coordinated-release artifact; the latter skips extraction even if the original workflow failed. Resume automatic releases before advancing `main`.

npm requires newly configured trusted publishers to complete their first successful publication within its validation window. If that window expires before the next release, reconfigure the trusted publishers before publishing again.

GitHub and npm do not offer a shared atomic transaction. The publish job verifies already-published versions and existing release assets before continuing. Do not delete or overwrite the tag or publish different bytes at the same version.
