"""Render Gateway from landscape collision samples."""
from pathlib import Path
import argparse

import numpy as np
from scipy.ndimage import gaussian_filter


# Late-afternoon tropical sunlight (about 15° S, solar declination 18.7° N).
SUN_AZIMUTH = 295
SUN_ALTITUDE = 16
# Effective angular width for cartographic softness; larger than the solar disc.
SHADOW_ANGLE = 1.8
SHORE_RADIUS = 4


# Heights in metres relative to sea level, followed by sRGB colours.
LAND = [(0, "#569975"), (35, "#85ad70"), (90, "#b5bf79"),
        (150, "#d5bf82"), (230, "#cd975f"), (320, "#ab6946"),
        (395, "#925137"), (490, "#e6c9a6")]
SEA = [(-275, "#132944"), (-165, "#183152"), (-110, "#1e4868"), (-30, "#24778f"),
       (-6, "#58adb1"), (0, "#8ccac4")]
FRESH = [(0, "#94cfc9"), (1, "#78bec3"), (4, "#50a6b6"),
         (12, "#338ba7"), (35, "#287493")]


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


def shadow_height(h, dx, dy, altitude=SUN_ALTITUDE, azimuth=SUN_AZIMUTH):
    """Trace parallel sunlight rays in a sheared grid, in world metres."""
    angle = np.deg2rad(azimuth)
    if not 270 <= azimuth <= 315:
        raise ValueError("Sun azimuth must be between west and north-west")
    stride = dx / -np.sin(angle)
    fall = stride * np.tan(np.deg2rad(altitude))
    slope = np.cos(angle) * stride / dy
    rows, cols = h.shape
    # Resample each column into the sun-aligned grid once. Carry the
    # obstruction along each ray without repeatedly interpolating it.
    ray = np.arange(-int(np.ceil(slope * (cols - 1))) - 1, rows + 1)
    receiver = np.arange(rows)
    previous = np.full(len(ray), -1e20, dtype=np.float32)
    distance = np.full_like(previous, stride)
    horizon = np.empty_like(h)
    width = np.empty_like(h)
    angular_width = np.deg2rad(SHADOW_ANGLE) / np.cos(np.deg2rad(altitude))**2
    for x in range(cols):
        shift = slope * x
        y = ray + shift
        surface = np.interp(y, receiver, h[:, x], left=-1e20, right=-1e20)
        target = receiver - shift
        # The incoming horizon excludes the receiving column itself.
        horizon[:, x] = np.interp(target, ray, previous)
        width[:, x] = np.interp(target, ray, distance) * angular_width
        carried = previous > surface
        previous = (np.maximum(previous, surface) - fall).astype(np.float32)
        distance = np.where(carried, distance + stride, stride).astype(np.float32)
    return horizon, width


def shadow_strength(clearance, width):
    t = np.clip(.5 + clearance / np.maximum(width, .35), 0, 1)
    return t * t * (3 - 2*t)


def relief(h, dx, dy):
    # Combine broad landforms with fine ridges. Positive world Y points south.
    shade = np.zeros_like(h)
    fill = np.zeros_like(h)
    azimuth = np.deg2rad(SUN_AZIMUTH)
    east, south = -np.sin(azimuth), np.cos(azimuth)
    for radius, strength in ((1.2, .38), (12, .32), (65, .30)):
        surface = gaussian_filter(h, (radius / dy, radius / dx))
        sy, sx = np.gradient(surface, dy, dx)
        slope = np.sqrt(1 + 3 * (sx*sx + sy*sy))
        light = (1 + 2.55*(east*sx + south*sy)) / slope
        shade += strength * (np.clip(light, -.6, 1.7) - 1)
        # Indirect light still distinguishes ridges and gullies on back slopes.
        fill += .085 * np.tanh((h - surface) / (radius * .085))
        del surface, sy, sx, slope, light
    # Repeatable fine texture in reflectance only, independent of strip boundaries.
    grain = np.random.default_rng(42).standard_normal(h.shape, dtype=np.float32)
    fill += .019 * gaussian_filter(grain, (.65 / dy, .65 / dx))
    return np.tanh(shade), fill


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
        for i in range(max(0, y-SHORE_RADIUS) // 32,
                       min(size-1, v-1+SHORE_RADIUS) // 32 + 1):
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
    from scipy.ndimage import map_coordinates, minimum_filter

    z, origin, step = grid
    dx, dy = np.asarray(step) / 100
    ocean = ocean_mask(z, sea_level)
    h = (z.astype(np.float32) - sea_level) / 100
    shade, fill = relief(h, dx, dy)
    horizon, width = shadow_height(h, dx, dy)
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
            first = max(0, start-SHORE_RADIUS)
            coords = np.array(np.meshgrid(pixels[first:start+32+SHORE_RADIUS] * (len(h)-1),
                                          pixels * (h.shape[1]-1), indexing="ij"))

            def sample(a):
                return map_coordinates(a, coords, order=1, output=np.float32)

            height = sample(h)
            index = np.clip(np.rint(height * 10) + 5000, 0, len(levels)-1).astype(np.int32)
            rgb = land[index]
            light = sample(shade)[..., None]
            rgb *= 1 + np.minimum(light, 0) * [.38, .48, .50]
            rgb += np.maximum(light, 0) * ([280, 255, 213] - rgb) * .93
            rgb *= 1 + sample(fill)[..., None]
            wet = sample(ocean)
            water = (wet > 0) & (height <= 0)
            rgb[water] = sea[index[water]]
            ceiling = sample(horizon)
            # Water receives shadows at its surface, never on the submerged bed.
            penumbra = sample(width)
            shadow = shadow_strength(ceiling - np.where(water, 0, height), penumbra)
            coverage = water.astype(np.float32)
            rgb *= 1 - shadow[..., None] * np.array([.31, .33, .29], dtype=np.float32)
            strip = strips[start // 32]
            if strip:
                # Four subpixel tests resolve both mesh edges and shore crossings.
                gy, gx = np.gradient(height) if len(height) > 1 else (0, 0)
                base = rgb.copy()
                for ox, oy in ((-.25, -.25), (.25, -.25), (-.25, .25), (.25, .25)):
                    surface = water_surface(strip, first, height.shape, ox, oy)
                    depth = surface - (height + gx*ox + gy*oy)
                    fresh = (depth > 0) & (~water | (surface > 0))
                    coverage[fresh & ~water] += .25
                    colour = tint(depth[fresh], FRESH)
                    shade_water = shadow_strength(ceiling[fresh] - surface[fresh], penumbra[fresh])
                    colour *= 1 - shade_water[:, None] * [.26, .21, .15]
                    rgb[fresh] += .25 * (colour - base[fresh])
            # A fine blue line inside the combined water mask. Halo rows
            # keep the erosion continuous across strip boundaries.
            edge = coverage - minimum_filter(coverage, size=2*SHORE_RADIUS+1)
            rgb += .57 * edge[..., None] * ([17, 74, 106] - rgb)
            core = rgb[start-first:start-first+32]
            data = np.clip(np.rint(core), 0, 255).astype(np.uint8)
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
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", type=Path)
    args = parser.parse_args()
    with np.load(args.work / "topography.npz", allow_pickle=False) as data:
        grid = data["z"], data["origin"], data["step"]
        render(grid, data["sea"].item(), data["water"], args.work / "Gateway.png")


if __name__ == "__main__":
    main()
