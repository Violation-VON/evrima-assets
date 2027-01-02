"""Render Gateway from landscape collision samples."""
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


def ocean_mask(z, sea_level):
    from scipy.ndimage import binary_propagation

    below = z <= sea_level
    edge = np.zeros_like(below)
    edge[[0, -1], :] = below[[0, -1], :]
    edge[:, [0, -1]] = below[:, [0, -1]]
    return binary_propagation(edge, mask=below)


def render(grid, sea_level, freshwater, path, size=38400):
    """Stream RGB scanlines with PNG Sub filtering, keeping only a strip in memory."""
    import struct
    import zlib
    from scipy.ndimage import map_coordinates

    z, _, step = grid
    dx, dy = np.asarray(step) / 100
    ocean = ocean_mask(z, sea_level)
    h = (z.astype(np.float32) - sea_level) / 100
    sy, sx = np.gradient(gaussian_filter(h, (1.5 / dy, 1.5 / dx)), dy, dx)
    # North-west light, positive world Y south.
    light = (1 + 0.8 * (sx + sy)) / np.sqrt(1 + sx*sx + sy*sy)
    shade = np.clip(0.52 + 0.48 * light, 0.52, 1.24)
    del sx, sy, light
    # Keep separate land and depth ramps to avoid bleeding across shorelines.
    levels = np.arange(-5000, 10001, dtype=np.float32) / 10
    land, sea = tint(levels, LAND), tint(levels, SEA)
    pixels = (np.arange(size) + 0.5) / size
    with path.open("wb") as out:
        def chunk(tag, data):
            out.write(struct.pack(">I", len(data)))
            out.write(tag)
            out.write(data)
            out.write(struct.pack(">I", zlib.crc32(data, zlib.crc32(tag))))

        out.write(b"\x89PNG\r\n\x1a\n")
        chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0))
        compressor = zlib.compressobj(3)
        for start in range(0, size, 32):
            coords = np.array(np.meshgrid(pixels[start:start+32] * (len(h)-1),
                                          pixels * (h.shape[1]-1), indexing="ij"))

            def sample(a):
                return map_coordinates(a, coords, order=1, output=np.float32)

            height = sample(h)
            index = np.clip(np.rint(height * 10) + 5000, 0, len(levels)-1).astype(np.int32)
            rgb = land[index] * sample(shade)[..., None]
            wet = sample(ocean)
            # Locate the coast at the interpolated crossing wherever the sea reaches.
            water = (wet > 0) & (height <= 0)
            rgb[water] = sea[index[water]]
            coverage = np.clip((sample(freshwater) - 0.5) * 4 + 0.5, 0, 1)[..., None]
            rgb += coverage * (np.array([65, 156, 196], dtype=np.float32) - rgb)
            data = np.clip(rgb, 0, 255).astype(np.uint8)
            data[:, 1:] -= data[:, :-1]
            rows = np.empty((len(data), size * 3 + 1), dtype=np.uint8)
            rows[:, 0] = 1
            rows[:, 1:] = data.reshape(len(data), -1)
            block = compressor.compress(rows)
            if block:
                chunk(b"IDAT", block)
        chunk(b"IDAT", compressor.flush())
        chunk(b"IEND", b"")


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
    render(grid, sea, water != 0, args.work / "Gateway.png")


if __name__ == "__main__":
    main()
