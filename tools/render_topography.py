"""Render Gateway at the native spacing of the landscape collision samples."""
from pathlib import Path
import argparse

import numpy as np
from scipy.ndimage import gaussian_filter


# Heights in metres relative to sea level, followed by sRGB colours.
LAND = [(0, "#83b978"), (40, "#9ac57b"), (95, "#bdd18a"),
        (150, "#dcd297"), (220, "#ddbb82"), (300, "#bd8c5e"),
        (380, "#996648"), (475, "#744a38")]
SEA = [(-275, "#194673"), (-100, "#286fa0"), (-35, "#459cc2"),
       (0, "#87d1d9")]


def tint(height, ramp):
    levels, colours = zip(*ramp)
    rgb = np.array([list(bytes.fromhex(c[1:])) for c in colours])
    return np.stack([np.interp(height, levels, band) for band in rgb.T],
                    axis=-1).astype(np.float32)


def render(grid, sea_level, freshwater):
    z, origin, step = grid
    dx, dy = np.asarray(step) / 100
    image = np.empty((*z.shape, 3), dtype=np.uint8)
    # Keep intermediate arrays bounded, with overlap for the smoothing kernel.
    sigma = (3 / dy, 3 / dx)
    margin = int(np.ceil(4 * sigma[0])) + 1
    for start in range(0, len(z), 128):
        stop = min(start + 128, len(z))
        first = max(0, start - margin)
        h = (z[first:stop + margin].astype(np.float32) - sea_level) / 100
        rows = slice(start - first, stop - first)
        sy, sx = np.gradient(gaussian_filter(h, sigma), dy, dx)
        sy, sx = sy[rows], sx[rows]
        # North-west light, with positive world Y pointing south.
        light = (1 + 0.8 * (sx + sy)) / np.sqrt(1 + sx*sx + sy*sy)
        height = h[rows]
        rgb = tint(height, LAND)
        rgb *= np.clip(0.52 + 0.48 * light, 0.52, 1.24)[..., None]
        ocean = height <= 0
        rgb[ocean] = tint(height[ocean], SEA)
        rgb[freshwater[start:stop] != 0] = (65, 156, 196)
        image[start:stop] = np.clip(rgb, 0, 255)
    return image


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
    from extract_surfaces import extract, terrain

    gdal.UseExceptions()
    cooked, records = read_gateway(args.work / "collision-evidence")
    rows = [(r["kind"], r["path"].split("PersistentLevel.")[-1],
             {v["Name"]: v["Tag"] for v in r["props"]}) for r in records if "kind" in r]
    sea = ocean_elevation({name: props for _, name, props in rows})
    grid = terrain(args.work, cooked)
    del cooked, records
    water = extract(*grid, rows, mask_only=True)
    image = render(grid, sea, water)
    ds = gdal.GetDriverByName("MEM").Create("", image.shape[1], image.shape[0], 3)
    for i in range(3):
        ds.GetRasterBand(i + 1).WriteArray(image[:, :, i])
    gdal.GetDriverByName("PNG").CreateCopy(str(args.work / "Gateway.png"), ds).FlushCache()


if __name__ == "__main__":
    main()
