"""Small numerical checks that require no game installation."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np
from PIL import Image

from render_topography import render, shadow_height, shadow_strength


class TopographyTest(unittest.TestCase):
    def test_shadow_scale(self):
        surface = np.zeros((250, 250), dtype=np.float32)
        surface[:, 40] = 100
        horizon, width = shadow_height(surface, 1.5, 1.5)
        # A 100 m ridge casts a shadow about 349 m along the ray.
        self.assertGreater(horizon[120, 250-1], -1e20)
        self.assertGreater(horizon[120, 250-1], 0)
        self.assertGreater(horizon[120, 200], 0)
        self.assertGreater(width[120, 200], width[120, 60])
        self.assertGreater(shadow_strength(.5, width[120, 60]),
                           shadow_strength(.5, width[120, 200]))
        # Check the transition to full sun on a wider terrain.
        surface = np.zeros((300, 330), dtype=np.float32)
        surface[:, 40] = 100
        horizon, width = shadow_height(surface, 1.5, 1.5)
        self.assertGreater(horizon[180, 250], 0)
        self.assertLess(horizon[180, 252], 0)
        self.assertFalse(np.any(shadow_height(np.zeros_like(surface), 1.5, 1.5)[0] > 0))

    def test_water_across_strips(self):
        grid = np.full((34, 34), 100., dtype=np.float32)
        points = np.array([[600, 1600, 300], [4300, 1600, 300],
                           [4300, 3200, 300], [600, 3200, 300]])
        water = points[[[0, 1, 2], [0, 2, 3]]]
        with TemporaryDirectory() as work:
            path = Path(work) / "map.png"
            render((grid, np.zeros(2), [150, 150]), 0, water, path, size=99)
            with Image.open(path) as image:
                pixels = np.asarray(image)
            # Both shores lie exactly on 32-row boundaries.
            self.assertLess(pixels[32, 48, 1], pixels[36, 48, 1])
            self.assertLess(pixels[63, 48, 1], pixels[59, 48, 1])
            np.testing.assert_array_equal(pixels[36:60, 48], np.tile(pixels[40, 48], (24, 1)))
            np.savez_compressed(Path(work) / "test.npz", z=grid, origin=np.zeros(2),
                                step=[150, 150], sea=0, water=water)
            with np.load(Path(work) / "test.npz", allow_pickle=False) as data:
                render((data["z"], data["origin"], data["step"]), data["sea"].item(),
                       data["water"], path, size=99)
            with Image.open(path) as image:
                np.testing.assert_array_equal(pixels, np.asarray(image))


if __name__ == "__main__":
    unittest.main()
