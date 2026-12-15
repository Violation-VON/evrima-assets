# Evrima asset library

Automatically extracted client models, textures, animations and native metadata. [Demo viewer](https://violation-von.github.io/evrima-assets/)

`assets/index.json` indexes discovered primary dinosaur models. Presence is not a claim that the species is currently playable.

```
assets/
  index.json
  <species>/
    index.json          # model, animation names/durations, morph targets, material bindings, pattern textures, palettes, metadata
    model.glb           # Three.js-compatible skinned GLB with embedded animations
    textures/           # original PNG maps and gradients
    materials/          # extracted Unreal material parameters
    metadata/           # extracted growth curves, tables and data assets
  shared/
    index.json
    textures/
    metadata/
manifest.json           # build, hashes, original package/source paths
```

All index paths are relative to `assets/`. Raw material and data JSON retains game references for provenance. Pattern inventories derived from filenames are distinguished from native game data; the demo shader and growth controller are approximations, not the original Unreal material graph or animation blueprint. Use Git LFS when cloning the assets.
