# Gateway aerial map

Run **Gateway aerial map** manually in Actions. The job resolves the current Evrima server build and Windows client depot manifest on each request. It shares the asset workflow’s concurrency group and has read-only repository access. It does not publish releases or update snapshots.

| Mode | Output |
| --- | --- |
| `preview` (default) | 2,048 px overview plus three 1,920 px crops at final pixel density near the port, enclosure, and forest |
| `full` | Overview and a 38,400 × 38,400 RGB PNG assembled from 400 orthographic tiles |
| `test` | Converter compilation, package selection, PNG assembly, and a textured USD round trip without game downloads |

Preview and full require the existing `STEAM_USERNAME` and `STEAM_ACCOUNT_CONFIG` repository secrets plus an authorised `EVRIMA_CLIENT_KEY` accepted by the converter. The job checks configuration before downloading the client. A game update that rotates the archive key requires updating that secret.

The scene uses Blender metres, a 12,192 m square centred on the world origin, north up, and 31.75 cm per output pixel. The camera moves over a fixed scene so neighbouring geometry can cast shadows into each tile. The converter keeps instanced plants and requests the textures bound to USD Preview Surface materials. Cycles uses a high north-west sun, cool sky fill, AgX grading, and a depth ramp below the 202.10 m sea level measured on the research build.

## Experimental limitations

Preview still converts the world. The job reuses cached tools and build-matched mappings, and reuses shared mesh and texture conversions within the run. The public workflow does not cache or upload native scene files. A subsequent run rebuilds the scene. The full scene must fit in runner memory and disk, and the job stops after 115 minutes.

USD Preview Surface cannot represent every Unreal landscape blend, procedural plant, water effect, or material function. Package discovery does not yet resolve duplicate HLOD cells. Confirm scale, orientation, vegetation, water level, and the three detail crops on the current game build before relying on the full output.
