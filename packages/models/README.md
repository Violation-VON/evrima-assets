# Evrima character models

Character model metadata and web-ready GLB meshes, WebP textures, and animation clips for The Isle: Evrima. The metadata is dependency-free ESM with TypeScript declarations.

## Installation

```sh
npm install @evrima-assets/models
```

The package's postinstall command downloads the character archive matching the exact package version from GitHub Releases, verifies its SHA-256 checksum, and extracts it into the package's `characters/` directory. A compatible `tar` executable is required. Package managers that block installation scripts require explicit permission to run the downloader.

## Usage

```ts
import { models, animationBanks, sharedTextures } from "@evrima-assets/models";
import type { CharacterModel, Animation, Texture } from "@evrima-assets/models";
```

Model metadata is indexed by model identifier. Animation clips are grouped into shared skeleton banks. Paths are relative to the installed package and character files are available through the `@evrima-assets/models/characters/*` export.

For example, Vite can resolve a model asset URL:

```ts
import modelUrl from "@evrima-assets/models/characters/stegosaurus/model.glb?url";
```

Other runtimes and bundlers can use their own asset resolution mechanism. Geometry uses the `EXT_meshopt_compression` glTF extension, so configure a compatible decoder.

## Manual download

To install the metadata without running installation scripts and extract the archive to a separate directory:

```sh
npm install --ignore-scripts @evrima-assets/models
npm exec --ignore-scripts -- evrima-assets --output ./assets
```

This creates `./assets/characters/`. The locally installed CLI uses the package version and pinned archive checksum; it refuses to overwrite an unmanaged character directory.

[Interactive model viewer](https://violation-von.github.io/evrima-assets/) · [Repository documentation](https://github.com/Violation-VON/evrima-assets) · [@evrima-assets/data](https://www.npmjs.com/package/@evrima-assets/data)
