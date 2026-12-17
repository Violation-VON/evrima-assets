"""Resolve native extraction metadata into directly usable web assets."""
from asset_metadata import material_for_role, material_role, material_slots, object_path, read_glb, read_json, scale_curves, texture_path
from pathlib import Path

WEB_TEXTURES = {'.png', '.webp'}


def web_texture(path):
    return Path(path).suffix.lower() in WEB_TEXTURES


def texture_entry(texture):
    return {field: texture[field] for field in ('name', 'path')}

def species_entry(stage, species, file_sizes, objects, skin_rows, shared_materials):
    skin = species['skin']
    parameters = skin.get('parameters', {})
    model = species['model']
    entry = {
        'id': species['id'],
        'name': species['name'],
        'displayName': species.get('displayName', species['name']),
        'model': model,
        'bytes': file_sizes[model],
        'textures': [texture_entry(texture) for texture in species['textures']
                     if web_texture(texture['path'])],
        'morphTargets': species['morphTargets'],
        'skinBindings': {name: {'path': binding['path'] if binding['path'] and web_texture(binding['path']) else None}
                         for name, binding in skin['bindings'].items()},
        'skinScalars': parameters.get('Scalars', {}),
        'skinColors': parameters.get('Colors', {}),
        'skinMasked': parameters.get('BlendMode') == 1 or parameters.get('Switches', {}).get('IsOpacity', False),
        'opacityMaskClipValue': parameters.get('Properties', {}).get('OpacityMaskClipValue'),
        'nativeGrowth': species.get('nativeGrowth'),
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
    entry['scaleCurves'] = species.get('scaleCurves') or scale_curves(stage, species)
    row = skin_rows.get(species['name'].casefold(), {})
    entry['skinPatterns'] = []
    for index, pattern in enumerate(row.get('SpeciePatterns', [])):
        stages = pattern['Value'].get('Pattern', {})
        entry['skinPatterns'].append({
            'name': pattern['Key'],
            'nativeIndex': index,
            'themes': [
                {'Key': theme['Key'], 'Value': {'ColorsBySection': [
                    {'Key': section['Key'], 'texture': texture_path(section.get('Value'), objects)}
                    for section in theme['Value'].get('ColorsBySection', [])]}}
                for theme in pattern['Value'].get('Theme', [])],
            'textures': {stage: texture_path(stages.get(stage.title() + 'Texture'), objects)
                         for stage in ('adult', 'juvenile', 'hatchling')},
        })
    entry['animationBank'] = species.get('animationBank')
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


def prepare_catalogue(stage, manifest):
    file_sizes = {item['path']: item['bytes'] for item in manifest['files']}
    shared = {
        'animationBanks': manifest['shared']['animationBanks'],
        'textures': [texture_entry(texture) for texture in manifest['shared']['textures']
                     if web_texture(texture['path'])]
    }
    skin_table = next((item for item in manifest['shared']['metadata']
                       if item['name'] == 'DT_SkinDataList.json'), None)
    skin_rows = {}
    if skin_table:
        table = read_json(stage / skin_table['path'])
        rows = next(item['Rows'] for item in table if item['Name'] == 'DT_SkinDataList')
        skin_rows = {name.casefold(): row for name, row in rows.items()}
    objects = {object_path(item['source_path']): item['path'] for item in manifest['files']
               if web_texture(item['path'])}
    entries = [species_entry(stage, model, file_sizes, objects, skin_rows,
                             manifest['shared']['materials'])
               for species in manifest['species'] for model in model_entries(species)]
    # Retain exact texture paths across species, including shared dependencies.
    textures = {texture['path']: texture for texture in shared['textures']}
    for entry in entries:
        textures.update((texture['path'], texture) for texture in entry['textures'])
    used_textures = set()
    for entry in entries:
        referenced = {binding['path'] for binding in entry['skinBindings'].values()}
        referenced.update(entry['eyeTextures'].values())
        for pattern in entry['skinPatterns']:
            referenced.update(pattern['textures'].values())
            referenced.update(section['texture'] for theme in pattern['themes']
                              for section in theme['Value']['ColorsBySection'])
        used_textures.update(referenced - {None})
        local = {texture['path'] for texture in entry['textures']}
        shared_paths = {texture['path'] for texture in shared['textures']}
        entry['textures'].extend(textures[path] for path in sorted(
            (referenced & textures.keys()) - local - shared_paths))
    # Publish only textures linked by the model materials and skin data.
    for entry in entries:
        entry['textures'] = [texture for texture in entry['textures']
                             if texture['path'] in used_textures]
    shared['textures'] = [texture for texture in shared['textures']
                          if texture['path'] in used_textures]
    manifest['species'] = entries
    manifest['shared'] = shared
    # Raw JSON, material descriptions and engine metadata are intermediates.
    manifest['files'] = [item for item in manifest['files']
                         if Path(item['path']).suffix.lower() == '.glb' or item['path'] in used_textures]
    manifest['counts'] = {ext: sum(Path(item['path']).suffix.lower() == ext
                                   for item in manifest['files'])
                          for ext in ('.glb', '.png', '.webp')}
    manifest.pop('packages', None)
    manifest.pop('package_count', None)
    manifest['schema_version'] = 7
    retained = {item['path'] for item in manifest['files']}
    for path in stage.rglob('*'):
        if path.is_file() and path.relative_to(stage).as_posix() not in retained:
            path.unlink()
    return manifest
