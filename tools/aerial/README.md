# Gateway aerial renderer

The local `./tools/aerial` action consumes a readable scene in `$RUNNER_TEMP/evrima-assets/input` on the same runner. It writes images to `$RUNNER_TEMP/evrima-assets/output`. No world data needs to be published. The action expects Windows, Python 3.13, and a checked-out repository.

## On-demand rendering

**Update Evrima assets** exposes an optional `aerial` choice for manual runs on a development branch or the default branch. The default is `off`. Set `force` to true for an aerial run and leave the release retry ID empty. Aerial mode selects the client world export only, skips character conversion and package generation, and disables release and site jobs. The normal concurrency group still serialises extraction. Aerial runs use a separate converter cache and skip saving the release snapshot cache.

The aerial build extends the existing client indexer. Before the readable catalogue goes out of scope, it exports the Gateway root and streaming cells in batches with shared mesh, material, and texture reuse. It records the converter’s actual stage paths in `stages.json` only after successful conversion. Blender imports independent stages, including their referenced worlds, in the same job. Only the resulting PNGs are uploaded as `gateway-aerial-preview` or `gateway-aerial-full`.

**Gateway aerial renderer test** separately compiles the integrated exporter and exercises the renderer with a synthetic textured scene. This test cannot establish Gateway coverage or visual fidelity.

| Mode | Output |
| --- | --- |
| `preview` | 2,048 px overview plus three 1,920 px crops at final pixel density near the port, enclosure, and forest |
| `full` | Overview and a 38,400 × 38,400 RGB PNG assembled from 400 orthographic tiles |
| `test` | Package and input tests, then a textured USD transfer between two Windows runners and a four-tile render with PNG checks |

## Scene input

The root of the input directory accepts either layout.

- A UTF-8 `stages.json` array of relative USD paths, for example `["Gateway.usda", "cells/01.usda"]`. Include all referenced meshes and textures with their relative paths preserved.
- Loose Unreal packages under `TheIsle/Content/`, including the root Gateway map and streaming cells, with matching `Mappings.usmap` at the input root. The optional converter creates USD stages in the runner workspace.

## Rendering

The scene uses Blender metres, a 12,192 m square centred on the world origin, north up, and 31.75 cm per output pixel. The camera moves over a fixed scene so neighbouring geometry can cast shadows into each tile. The converter keeps instanced plants and requests the textures bound to USD Preview Surface materials. Cycles uses a high north-west sun, cool sky fill, AgX grading, and a depth ramp below the 202.10 m sea level measured on the research build.

## Landscape layers

The component exporter writes each painted weight as a separate USD float primvar and records its layer name and texture path in a local `.layers.json` file. Texture selection checks the component override and material instance hierarchy for a single matching base colour, diffuse, or albedo parameter or asset name. For example, `Grass` matches `T_Grass_BC`. Ambiguous matches are left unresolved.

Blender normalises the interpolated weights per shading point. A shared world-space projection repeats every four metres to keep the texture continuous across component boundaries. This scale is an approximation. When none of a component’s layers resolve, an existing textured material takes precedence. Otherwise, missing layers receive approximate colours based on their names. The render log lists the resolved image or fallback for each layer.

## Experimental limitations

Preview still loads the full scene. The loose package path reuses cached converter binaries and shared mesh and texture conversions within the run. The USD path skips conversion. The full scene must fit in runner memory and disk. Client indexing has a three-hour limit during aerial runs. The entire extraction and rendering job has a six-hour limit. Neither limit has been verified against the live world.

USD Preview Surface cannot represent every Unreal landscape blend, procedural plant, water effect, or material function. Package discovery does not yet resolve duplicate HLOD cells. Confirm scale, orientation, vegetation, water level, and the three detail crops on the current game build before relying on the full output.
