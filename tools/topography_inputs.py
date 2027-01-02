"""Prepare the numeric terrain and water cache for Gateway."""
from pathlib import Path
import argparse

import numpy as np


def water_triangles(rows):
    """Use world-space surface planes and river ribbons before polygon simplification."""
    from extract_gateway import world, curve

    objects = {name: props for _, name, props in rows}
    for kind, name, props in rows:
        if kind in ("BP_AquaticSurface_Lake_C", "BP_AquaticSurface_Lake_Swamp_C"):
            m = world(name + ".PlaneOverWater", objects)
            plane = np.array([[-50,-50,0], [50,-50,0], [50,50,0], [-50,50,0]])
            a, b, c, d = plane @ m[:3, :3].T + m[:3, 3]
            yield a, b, c
            yield a, c, d
        elif kind == "SplineMeshComponent" and name.startswith("BP_FlowmapRiverSystem"):
            p = props["SplineParams"]
            m = world(name, objects)
            line = curve(p, 128)
            side = np.gradient(line[:, :2], axis=0)[:, ::-1] * [-1, 1]
            side /= np.linalg.norm(side, axis=1)[:, None]
            width = 625 * np.linspace(p["StartScale"]["X"], p["EndScale"]["X"], len(line))
            offset = np.column_stack((side * width[:, None], np.zeros(len(line))))
            left, right = [(line + sign*offset) @ m[:3, :3].T + m[:3, 3] for sign in (-1, 1)]
            for a, b, c, d in zip(left, right, right[1:], left[1:]):
                yield a, b, c
                yield a, c, d


def main():
    import os
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    parser.add_argument("--prepare", action="store_true")
    args = parser.parse_args()
    if args.prepare:
        from extract_gateway import extract_gateway
        from pipeline import CONFIG, get_keys, get_steam, install_server, run

        work = args.work
        _, shipping, paks = install_server(get_steam(work), work, CONFIG,
                                           os.environ["BUILD_ID"], work / "logs")
        keys, _ = get_keys(shipping, work)
        extract_gateway(work, paks, work / "Mappings.usmap", keys, run, CONFIG)
        return

    from osgeo import gdal
    from extract_gateway import ocean_elevation, read_gateway
    from extract_surfaces import terrain

    gdal.UseExceptions()
    cooked, records = read_gateway(args.work / "collision-evidence")
    rows = [(r["kind"], r["path"].split("PersistentLevel.")[-1],
             {v["Name"]: v["Tag"] for v in r["props"]}) for r in records if "kind" in r]
    sea = ocean_elevation({name: props for _, name, props in rows})
    grid = terrain(args.work, cooked)
    del cooked, records
    z, origin, step = grid
    water = np.asarray(list(water_triangles(rows)), dtype=np.float64)
    if not water.size or not np.isfinite(water).all() or not np.isfinite(z).all():
        raise ValueError("Missing or invalid topography inputs")
    np.savez_compressed(args.work / "topography.npz", z=z, origin=origin,
                        step=step, sea=sea, water=water)


if __name__ == "__main__":
    main()
