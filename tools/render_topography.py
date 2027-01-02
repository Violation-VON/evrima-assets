"""Render Gateway from landscape collision samples."""
from pathlib import Path
import argparse

import numpy as np
from scipy.ndimage import gaussian_filter


# Heights in metres relative to sea level, followed by sRGB colours.
LAND = [(0, "#88b499"), (35, "#a2c39a"), (90, "#bed09e"),
        (150, "#dbd6a8"), (230, "#d4b68c"), (320, "#b28c70"),
        (395, "#966e58"), (490, "#d9cbbb")]
SEA = [(-275, "#275979"), (-110, "#4184a5"), (-30, "#66b6c8"),
       (-6, "#96d4d7"), (0, "#c2e8df")]
FRESH = [(0, "#c2ece3"), (1, "#9edee0"), (4, "#78cbdd"),
         (12, "#62b5d3"), (35, "#4c9cbc")]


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


def shadow_height(h, dx, dy, altitude=16):
    """Height of the north-west terrain horizon at each receiving point, in metres."""
    fall = np.hypot(dx, dy) * np.tan(np.deg2rad(altitude))
    horizon = np.full_like(h, -np.inf)
    # Each step advances one diagonal cell to the south-east. Carry the highest
    # obstruction forward until the ray clears it, even across a flat valley.
    for y in range(1, len(h)):
        np.maximum(horizon[y-1, :-1], h[y-1, :-1], out=horizon[y, 1:])
        horizon[y, 1:] -= fall
    # A finite border keeps bilinear interpolation well defined.
    horizon[0] = h[0] - fall
    horizon[:, 0] = h[:, 0] - fall
    return horizon


def shadow_strength(clearance):
    # Feather the transition over a small vertical interval at the shadow edge.
    t = np.clip(clearance / 3.5, 0, 1)
    return t * t * (3 - 2*t)


def relief(h, dx, dy):
    # Combine broad landforms with fine ridges. Positive world Y points south.
    shade = np.zeros_like(h)
    for radius, strength in ((1.2, .38), (12, .32), (65, .30)):
        surface = gaussian_filter(h, (radius / dy, radius / dx))
        sy, sx = np.gradient(surface, dy, dx)
        slope = np.sqrt(1 + 3 * (sx*sx + sy*sy))
        light = (1 + 1.65*sx + 1.95*sy) / slope
        shade += strength * (np.clip(light, -.6, 1.7) - 1)
        if radius > 2:
            shade += .085 * np.tanh((h - surface) / (radius * .13))
        del surface, sy, sx, slope, light
    return np.clip(shade, -.82, .78)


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


def water_strips(triangles, origin, spacing, sea_level, size):
    strips = [[] for _ in range((size + 31) // 32)]
    for triangle in triangles:
        points = np.array(triangle)
        xy = (points[:, :2] - origin) / spacing - .5
        a, b, c = xy
        matrix = np.column_stack((b-a, c-a))
        if abs(np.linalg.det(matrix)) < 1e-10:
            continue
        x, y = np.maximum(0, np.ceil(xy.min(axis=0) - .25).astype(int))
        u, v = np.minimum(size, np.floor(xy.max(axis=0) + .25).astype(int) + 1)
        if u <= x or v <= y:
            continue
        z = (points[:, 2] - sea_level) / 100
        item = (x, y, u, v, a, np.linalg.inv(matrix), z)
        for i in range(y // 32, (v-1) // 32 + 1):
            strips[i].append(item)
    return strips


def water_surface(strip, start, shape, ox=0, oy=0):
    surface = np.full(shape, -np.inf, dtype=np.float32)
    for x, y, u, v, a, inverse, z in strip:
        y, v = max(y, start), min(v, start + shape[0])
        xx = np.arange(x, u) + ox - a[0]
        yy = np.arange(y, v)[:, None] + oy - a[1]
        s, t = [i*xx + j*yy for i, j in inverse]
        inside = (s >= -1e-8) & (t >= -1e-8) & (s+t <= 1.00000001)
        window = surface[y-start:v-start, x:u]
        height = z[0] + s*(z[1]-z[0]) + t*(z[2]-z[0])
        np.maximum(window, height, out=window, where=inside)
    return surface


def render(grid, sea_level, freshwater, path, size=38400):
    """Stream RGB scanlines with PNG Sub filtering, keeping only a strip in memory."""
    import struct
    import zlib
    from scipy.ndimage import map_coordinates

    z, origin, step = grid
    dx, dy = np.asarray(step) / 100
    ocean = ocean_mask(z, sea_level)
    h = (z.astype(np.float32) - sea_level) / 100
    shade = relief(h, dx, dy)
    horizon = shadow_height(h, dx, dy)
    spacing = np.asarray(step) * (np.array(z.shape[::-1]) - 1) / size
    strips = water_strips(freshwater, origin, spacing, sea_level, size)
    if not any(strips):
        raise ValueError("No freshwater geometry found")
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
            rgb = land[index]
            light = sample(shade)[..., None]
            # Cool diffuse shadows and warm highlights, without specular glare.
            rgb += np.minimum(light, 0) * (rgb - [33, 54, 72]) * .72
            rgb += np.maximum(light, 0) * ([255, 249, 226] - rgb) * .78
            wet = sample(ocean)
            water = (wet > 0) & (height <= 0)
            rgb[water] = sea[index[water]]
            ceiling = sample(horizon)
            # Water receives shadows at its surface, never on the submerged bed.
            shadow = shadow_strength(ceiling - np.where(water, 0, height))
            rgb *= 1 - shadow[..., None] * np.array([.34, .28, .21], dtype=np.float32)
            strip = strips[start // 32]
            if strip:
                # Four subpixel tests resolve both mesh edges and shore crossings.
                gy, gx = np.gradient(height) if len(height) > 1 else (0, 0)
                base = rgb.copy()
                for ox, oy in ((-.25, -.25), (.25, -.25), (-.25, .25), (.25, .25)):
                    surface = water_surface(strip, start, height.shape, ox, oy)
                    depth = surface - (height + gx*ox + gy*oy)
                    fresh = (depth > 0) & (~water | (surface > 0))
                    colour = tint(depth[fresh], FRESH)
                    shade_water = shadow_strength(ceiling[fresh] - surface[fresh])
                    colour *= 1 - shade_water[:, None] * [.26, .21, .15]
                    rgb[fresh] += .25 * (colour - base[fresh])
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
    from extract_surfaces import terrain

    gdal.UseExceptions()
    cooked, records = read_gateway(args.work / "collision-evidence")
    rows = [(r["kind"], r["path"].split("PersistentLevel.")[-1],
             {v["Name"]: v["Tag"] for v in r["props"]}) for r in records if "kind" in r]
    sea = ocean_elevation({name: props for _, name, props in rows})
    grid = terrain(args.work, cooked)
    del cooked, records
    render(grid, sea, water_triangles(rows), args.work / "Gateway.png")


if __name__ == "__main__":
    main()
