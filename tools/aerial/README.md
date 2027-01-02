# Gateway aerial renderer

The local `./tools/aerial` action consumes a readable scene in `$RUNNER_TEMP/evrima-assets/input` on the same runner. It writes images to `$RUNNER_TEMP/evrima-assets/output`. No world data needs to be published. The action expects Windows, Python 3.13, and a checked-out repository.

The manual **Gateway aerial renderer test** workflow exercises the action with synthetic data. Live Gateway rendering is pending a source of readable world data in the job workspace.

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

## Experimental limitations

Preview still loads the full scene. The loose package path reuses cached converter binaries and shared mesh and texture conversions within the run. The USD path skips conversion. The full scene must fit in runner memory and disk.

USD Preview Surface cannot represent every Unreal landscape blend, procedural plant, water effect, or material function. Package discovery does not yet resolve duplicate HLOD cells. Confirm scale, orientation, vegetation, water level, and the three detail crops on the current game build before relying on the full output.
