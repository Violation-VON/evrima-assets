"""Fixed role-specific WebP profiles for published skin assets."""
from pathlib import Path
from PIL import Image


CONTINUOUS = {
    'Base_NormalMap': 90,
    'Detail_NormalMap': 90,
    'Base_RoughAlbedoCavityMap': 85,
}


def optimise_textures(stage, manifest):
    quality = {}
    exact = set()
    for entry in manifest['species']:
        for name, binding in entry['skinBindings'].items():
            path = binding['path']
            if not path:
                continue
            if name in CONTINUOUS:
                quality[path] = max(quality.get(path, 0), CONTINUOUS[name])
        exact.update(entry['eyeTextures'].values())
        for pattern in entry['skinPatterns']:
            exact.update(pattern['textures'].values())
            exact.update(section['texture'] for theme in pattern['themes']
                         for section in theme['Value']['ColorsBySection'])
    # Aliases of the continuous native bindings refer to the same texture.
    # Explicit masks, patterns, and palettes remain lossless.
    for entry in manifest['species']:
        for name, binding in entry['skinBindings'].items():
            if name.startswith('Base_VFX_Mask') or name in ('Base_Mask', 'Adult_Base_ColorOverlay',
                                                          'Juvenile_Base_ColorOverlay', 'Hatchling_Base_ColorOverlay'):
                exact.add(binding['path'])
    renamed = {}
    for item in manifest['files']:
        relative = item['path']
        path = stage / relative
        if path.suffix.lower() != '.png':
            continue
        with path.open('rb') as file:
            header = file.read(26)
        if header[24] != 8 or header[25] not in (2, 6):
            continue
        output = path.with_suffix('.webp')
        lossy = relative in quality and relative not in exact
        with Image.open(path) as image:
            if 'transparency' in image.info:
                image = image.convert('RGBA')
            image.save(output, format='WEBP', lossless=not lossy, exact=True,
                       method=4, quality=quality[relative] if lossy else 80,
                       icc_profile=image.info.get('icc_profile'))
        renamed[relative] = output.relative_to(stage).as_posix()
        item['bytes'] = output.stat().st_size
        path.unlink()

    def rewrite(value):
        if isinstance(value, dict):
            result = {key: rewrite(item) for key, item in value.items()}
            original = value.get('path')
            if isinstance(original, str) and original in renamed and value.get('name') == Path(original).name:
                result['name'] = Path(renamed[original]).name
            return result
        if isinstance(value, list):
            return [rewrite(item) for item in value]
        if isinstance(value, str):
            return renamed.get(value, value)
        return value

    manifest = rewrite(manifest)
    manifest['counts'] = {ext: sum(Path(item['path']).suffix.lower() == ext
                                  for item in manifest['files'])
                          for ext in ('.glb', '.png', '.webp')}
    return manifest
