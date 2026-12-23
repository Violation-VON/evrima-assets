# Gateway gravel collision evidence

Research based on `main` at `7e232704692b27516daebc0454ee6f0fc7b7bde2`.

Server Steam build: `27525464` (Evrima 0.22.198).

- [Runtime world and asset census](https://github.com/Violation-VON/evrima-assets/actions/runs/51396718531)
- [Physical material inventory](https://github.com/Violation-VON/evrima-assets/actions/runs/51397603407)
- [Cooked collision extraction](https://github.com/Violation-VON/evrima-assets/actions/runs/51398312851)
- [Native surface verification](https://github.com/Violation-VON/evrima-assets/actions/runs/51400407514)

`gateway-gravel.json` contains the exact native collision cells referencing
`PM_Gravel` (surface type 19). This is a research result, not a published
gastrolith catalogue.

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

The gameplay condition for ingesting gastroliths requires separate
verification. Gravel material membership alone does not establish that
every cell is a usable gastrolith location, including inaccessible terrain
or cells obscured by other collision.
