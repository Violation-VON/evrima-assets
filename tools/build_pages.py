"""Package the viewer and its dependencies from the extracted asset library."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil

from asset_metadata import material_for_role, material_role, material_slots, object_path, read_glb, read_json, scale_curves, texture_path

ROOT = Path(__file__).resolve().parent.parent


def copy_asset(stage, dest, path):
    url = (Path('assets') / path).as_posix()
    target = dest / url
    target.parent.mkdir(parents=True, exist_ok=True)
    if not target.exists():
        shutil.copyfile(stage / path, target)
    return url


def texture_entry(stage, dest, texture):
    return {**texture, 'path': copy_asset(stage, dest, texture['path'])}


def species_entry(stage, dest, species, file_sizes, objects, skin_rows, shared_materials):
    skin = species['skin']
    parameters = skin.get('parameters', {})
    model = species['model']
    entry = {
        'id': species['id'],
        'name': species['name'],
        'displayName': species.get('displayName', species['name']),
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
    materials = [(item, read_json(stage / item['path'])) for item in [*species['materials'], *shared_materials]]
    slots = species.get('materialSlots') or material_slots(read_glb(stage / model))
    entry['materialRoles'] = {
        Path(item['name']).stem.casefold(): role
        for item, data in materials
        if (role := material_role(data))
    }
    eye = material_for_role(materials, slots, 'eyes')
    entry['eyeColors'] = eye.get('Parameters', {}).get('Colors', {})
    entry['eyeScalars'] = eye.get('Parameters', {}).get('Scalars', {})
    entry['eyeTextures'] = {name: texture_path(reference, objects)
                            for name, reference in eye.get('Textures', {}).items()}
    growth = next((item['keys'] for item in species['metadata']
                   if item.get('kind') == 'visualGrowthCurve'), None)
    if growth:
        entry['visualGrowthCurve'] = growth
    entry['scaleCurves'] = species.get('scaleCurves') or scale_curves(stage, species)
    row = skin_rows.get(species['name'].casefold(), {})
    entry['skinPatterns'] = []
    for index, pattern in enumerate(row.get('SpeciePatterns', [])):
        stages = pattern['Value'].get('Pattern', {})
        entry['skinPatterns'].append({
            'name': pattern['Key'],
            'nativeIndex': index,
            'row': pattern,
            'textures': {stage: texture_path(stages.get(stage.title() + 'Texture'), objects)
                         for stage in ('adult', 'juvenile', 'hatchling')},
        })
    return entry


def model_entries(species):
    models = species.get('models') or [species]
    for model in sorted(models, key=lambda model: model['model'] != species['model']):
        primary = model['model'] == species['model']
        variant = {**species, **model, 'name': species['name']}
        if not primary:
            variant['id'] = species['id'] + ':' + model['model']
            variant['displayName'] = species['name'] + ' — ' + model['name']
        yield variant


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
    skin_rows = {}
    if skin_table:
        table = read_json(stage / skin_table['path'])
        rows = next(item['Rows'] for item in table if item['Name'] == 'DT_SkinDataList')
        skin_rows = {name.casefold(): row for name, row in rows.items()}
    objects = {object_path(item['source_path']): item['path'] for item in manifest['files']
               if item['path'].lower().endswith('.png')}
    catalog = {
        'build_id': manifest['build_id'],
        'server_build_id': manifest['server_build_id'],
        'animation_count': manifest['animation_count'],
        'client_manifest': manifest['client_manifest'],
        'viewer_revision': os.environ.get('EVRIMA_VIEWER_FINGERPRINT', os.environ.get('GITHUB_SHA', 'local')),
        'extraction_fingerprint': manifest.get('extraction_fingerprint'),
        'shared': shared,
        'species': [species_entry(stage, dest, model, file_sizes, objects, skin_rows,
                                  manifest['shared']['materials'])
                    for species in manifest['species'] for model in model_entries(species)],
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
