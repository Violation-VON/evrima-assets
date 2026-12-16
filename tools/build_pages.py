"""Package the viewer and its dependencies from the extracted asset library."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parent.parent


def read_json(path):
    return json.loads(path.read_text(encoding='utf-8-sig'))


def copy_asset(stage, dest, path):
    url = (Path('assets') / path).as_posix()
    target = dest / url
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(stage / path, target)
    return url


def texture_entry(stage, dest, texture):
    return {**texture, 'path': copy_asset(stage, dest, texture['path'])}


def species_entry(stage, dest, species, file_sizes):
    skin = species['skin']
    parameters = skin.get('parameters', {})
    model = species['model']
    entry = {
        'id': species['id'],
        'name': species['name'],
        'model': copy_asset(stage, dest, model),
        'bytes': file_sizes[model],
        'textures': [texture_entry(stage, dest, texture) for texture in species['textures']
                     if texture['path'].lower().endswith('.png')],
        'morphTargets': species['morphTargets'],
        'skinBindings': skin['bindings'],
        'skinScalars': parameters.get('Scalars', {}),
        'skinColors': parameters.get('Colors', {}),
        'skinMasked': parameters.get('Switches', {}).get('IsOpacity', False),
    }
    for material in species['materials']:
        data = read_json(stage / material['path'])
        colors = data.get('Parameters', {}).get('Colors', {})
        textures = data.get('Textures', {})
        if 'Color_Iris_Primary' in colors or 'Iris Texture' in textures:
            entry['eyeColors'] = colors
            entry['eyeScalars'] = data.get('Parameters', {}).get('Scalars', {})
            entry['eyeTextures'] = textures
    for metadata in species['metadata']:
        if metadata.get('kind') == 'visualGrowthCurve':
            entry['visualGrowthCurve'] = metadata['keys']
        if metadata['name'].casefold() == f"att_{species['id']}_scale.json":
            props = read_json(stage / metadata['path'])[0]['Properties']
            ordinary = props.get('FloatCurves', {}).get('Keys', [])
            prime = props.get('FloatCurves[1]', {}).get('Keys', [])
            entry['scaleCurves'] = {'ordinary': ordinary, 'prime': prime or ordinary}
    return entry


def build(stage, manifest_path, three, dest):
    manifest = read_json(manifest_path)
    if dest.exists():
        shutil.rmtree(dest)
    shutil.copytree(ROOT / 'site', dest)
    vendor = dest / 'vendor/three'
    (vendor / 'build').mkdir(parents=True)
    for name in ('three.module.js', 'three.core.js'):
        shutil.copyfile(three / 'build' / name, vendor / 'build' / name)
    shutil.copytree(three / 'examples/jsm', vendor / 'examples/jsm')
    shutil.copyfile(three / 'LICENSE', vendor / 'LICENSE')

    file_sizes = {item['path']: item['bytes'] for item in manifest['files']}
    shared = {
        'textures': [texture_entry(stage, dest, texture) for texture in manifest['shared']['textures']
                     if texture['path'].lower().endswith('.png')]
    }
    skin_table = next((item for item in manifest['shared']['metadata']
                       if item['name'] == 'DT_SkinDataList.json'), None)
    catalog = {
        'build_id': manifest['build_id'],
        'server_build_id': manifest['server_build_id'],
        'animation_count': manifest['animation_count'],
        'client_manifest': manifest['client_manifest'],
        'viewer_revision': os.environ.get('EVRIMA_VIEWER_FINGERPRINT', os.environ.get('GITHUB_SHA', 'local')),
        'extraction_fingerprint': manifest.get('extraction_fingerprint'),
        'shared': shared,
        'skin_table': copy_asset(stage, dest, skin_table['path']) if skin_table else None,
        'species': [species_entry(stage, dest, species, file_sizes)
                    for species in manifest['species']],
    }
    (dest / 'catalog.json').write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + '\n',
                                       encoding='utf-8', newline='\n')
    (dest / '.nojekyll').touch()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('stage', type=Path)
    parser.add_argument('manifest', type=Path)
    parser.add_argument('three', type=Path)
    parser.add_argument('dest', type=Path)
    args = parser.parse_args()
    build(args.stage, args.manifest, args.three, args.dest)
