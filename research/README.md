# Gateway gravel collision evidence

Research based on `main` at `7e232704692b27516daebc0454ee6f0fc7b7bde2`.

Server Steam build: `27525464` (Evrima 0.22.198).

- [Runtime world and asset census](https://github.com/Violation-VON/evrima-assets/actions/runs/51396718531)
- [Physical material inventory](https://github.com/Violation-VON/evrima-assets/actions/runs/51397603407)
- [Cooked collision extraction](https://github.com/Violation-VON/evrima-assets/actions/runs/51398312851)
- [Independent grid reproduction and native dispatch](https://github.com/Violation-VON/evrima-assets/actions/runs/51400407514)
- [Native gastrolith ingestion caller](https://github.com/Violation-VON/evrima-assets/actions/runs/51401315798)

`gateway-gravel.json` contains the exact native collision cells referencing
`PM_Gravel` (surface type 19). This is a research result, not a published
npm catalogue. The native grazing code confirms that surface type 19 is the gastrolith ingestion surface.

The runtime and cooked inventories agree on all 1,024 component paths and
their ordered physical material references. The 32 × 32 components each
contain 254 × 254 cells, with world-space dimensions of 150 × 150 Unreal
units. Of these components, 258 reference gravel. All 258 cooked payloads
were decoded, and their height orientation was checked against 93 runtime
landscape collision hits. The result contains 1,122,985 gravel cells.

Coordinates are native Unreal world coordinates. Each row is
`[y, [[startX, endX], ...]]`, in grid indices relative to `origin`.
Intervals have an exclusive end; adjacent intervals across component
boundaries are merged without dropping any cells. No thresholding,
sampling, community location data, or positional guesses are used.

Regenerate the data by downloading the collision evidence ZIP from the
third run and executing:

```sh
python tools/decode-gateway-gravel.py gastrolith-evidence.zip research/gateway-gravel.json
```

## Native gameplay verification

On this exact server build, the reflected
`TIGameplayAbilityGraze:FireTypeTrace` dispatch jumps to RVA `0x5783860`.
It calls the surface-trace helper at RVA `0x5794b80`. The latter reads
the physical surface byte at the same physical-material offset used by
`GameplayStatics:GetSurfaceType`.

The native grazing caller at RVA `0x576b4a0` calls the same trace helper,
stores the returned type, and compares it with decimal 19 at RVA
`0x576b5b1`. Its type-19 branch calls the independently resolved native
`TICharacterBase:StartGastrolithHungerDeplet` implementation
(RVA `0x5b26970`) at RVA `0x576b71c`, after additional character-state
and positional checks. Surface type 5 takes a separate branch.

Thus the entire landscape mask is based on the game's actual gastrolith
surface selection, not on visual gravel or external map markers. The
Lua trace diagnostic did not marshal the physical-material result
successfully (it returned default surface 0); the native caller evidence
establishes the connection instead.

The result covers the complete Gateway *landscape* collision grid.
Non-landscape meshes with surface 19 have not been comprehensively
audited. The mask is horizontal, not a 3D mesh, and does not guarantee
that a particular character can consume gastroliths at every cell under
all runtime conditions. No production extractor or npm package has been
changed.
