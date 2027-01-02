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
        surface[40, 40] = 100
        horizon, width = shadow_height(surface, 1.5, 1.5)
        # 100 m at 16 degrees reaches just over 164 diagonal steps.
        self.assertGreater(horizon[204, 204], 0)
        self.assertLess(horizon[205, 205], 0)
        self.assertLess(horizon[203, 204], 0)
        self.assertGreater(width[200, 200], width[60, 60])
        self.assertGreater(shadow_strength(.5, width[60, 60]),
                           shadow_strength(.5, width[200, 200]))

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
            self.assertLess(pixels[32, 48, 1], pixels[34, 48, 1])
            self.assertLess(pixels[63, 48, 1], pixels[61, 48, 1])
            np.testing.assert_array_equal(pixels[34:62, 48], np.tile(pixels[40, 48], (28, 1)))
            np.savez_compressed(Path(work) / "test.npz", z=grid, origin=np.zeros(2),
                                step=[150, 150], sea=0, water=water)
            with np.load(Path(work) / "test.npz", allow_pickle=False) as data:
                render((data["z"], data["origin"], data["step"]), data["sea"].item(),
                       data["water"], path, size=99)
            with Image.open(path) as image:
                np.testing.assert_array_equal(pixels, np.asarray(image))


if __name__ == "__main__":
    unittest.main()
