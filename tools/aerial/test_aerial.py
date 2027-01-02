"""Small checks for package selection and tiled image orientation."""
from pathlib import Path
import tempfile
import unittest

from PIL import Image

from export import ROOT, packages
from stitch import stitch
from scene import select, source, stages


class AerialTest(unittest.TestCase):
    def test_select(self):
        item = dict(id=1, name='gateway-world-123', expired=False,
                    workflow_run=dict(head_repository_id=7, head_branch='main'))
        invalid = [dict(item, id=2, expired=True), dict(item, id=3, name='gateway-world-122'),
                   dict(item, id=4, workflow_run=dict(head_repository_id=8, head_branch='main')),
                   dict(item, id=5, workflow_run=dict(head_repository_id=7, head_branch='pr'))]
        self.assertEqual(select([item] + invalid, '123', 'main', 7), item)
        with self.assertRaises(RuntimeError):
            select(invalid, '123', 'main', 7)

    def test_input(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'world.usda').touch()
            index = root / 'stages.json'
            for bad in ['[]', '["../world.usda"]', '["missing.usda"]',
                        '["world.usda","world.usda"]', '["C:/world.usda"]']:
                index.write_text(bad)
                with self.assertRaises(ValueError):
                    stages(root)
            index.write_text('["world.usda"]')
            self.assertEqual(source(root), 'usd')
            index.unlink()
            (root / 'Mappings.usmap').touch()
            content = root / 'TheIsle/Content'
            content.mkdir(parents=True)
            (content / 'Gateway.umap').touch()
            self.assertEqual(source(root), 'loose')
            (content / 'client.pak').touch()
            with self.assertRaises(ValueError):
                source(root)

    def test_packages(self):
        cell = ROOT.replace('Gateway.umap', '_Generated_/ABC.umap')
        listing = '\n'.join([cell, ROOT, cell, 'Other/Example.umap', '../' + ROOT])
        self.assertEqual(packages(listing), [ROOT, cell])
        with self.assertRaises(RuntimeError):
            packages(ROOT)

    def test_assembly(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            for x in range(2):
                for y in range(2):
                    Image.new('RGB', (3, 3), (x, y, 42)).save(folder / f'{y:02}-{x:02}.png')
            stitch(folder, 2, 3)
            with Image.open(folder / 'Gateway-aerial.png') as image:
                self.assertEqual(image.size, (6, 6))
                for x in range(6):
                    for y in range(6):
                        self.assertEqual(image.getpixel((x, y)), (x//3, y//3, 42))


if __name__ == '__main__':
    unittest.main()
