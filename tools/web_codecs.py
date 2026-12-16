"""Fixed lossless image profile for browser assets."""
from PIL import Image


def optimise_textures(stage):
    for path in stage.rglob('*.png'):
        # Preserve non-8-bit and indexed formats without a colour conversion.
        with path.open('rb') as file:
            header = file.read(26)
        if header[24] != 8 or header[25] not in (2, 6):
            continue
        with Image.open(path) as image:
            if 'transparency' in image.info:
                image = image.convert('RGBA')
            image.save(path.with_suffix('.webp'), format='WEBP',
                       lossless=True, exact=True, method=4, quality=80,
                       icc_profile=image.info.get('icc_profile'))
        path.unlink()
