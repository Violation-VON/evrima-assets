"""Discover and convert client character assets."""
from __future__ import annotations

import collections
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

from extraction_io import run, sha256, write_json
from asset_metadata import material_for_role, material_role, material_slots, object_path, read_glb, read_json, scale_curves, texture_path

CLIENT_APP = 376210
CLIENT_DEPOT = 376212
TOOLS = Path(__file__).resolve().parent
ASSET_TYPES = {'.glb', '.png', '.webp', '.hdr', '.json', '.mat', '.props'}


def discover_assets(base, patterns, tool, logs):
    output = run(
        [*base, '-f', 'evrima-index', '-v',
         *[arg for pattern in patterns for arg in ('-p', pattern)]],
        cwd=tool, timeout=10800 if os.environ.get('EVRIMA_AERIAL_DIR') else 1800,
        log=logs/'native-index.log', quiet=True,
    )
    assets = {}
    for line in output.splitlines():
        if line.startswith('EVRIMA_ASSET '):
            asset = json.loads(line.removeprefix('EVRIMA_ASSET '))
            key = asset['exportPath'].casefold(), asset['kind']
            assets[key] = asset
    return sorted(assets.values(), key=lambda asset: asset['exportPath'].casefold())


def batches(items, size):
    for offset in range(0, len(items), size):
        yield items[offset:offset + size]


def client_files(work):
    client = work/'client'
    shipping = client/'TheIsle/Binaries/Win64/TheIsleClient-Win64-Shipping.exe'
    paks = client/'TheIsle/Content/Paks'
    return shipping, paks


def download_client(work, cfg, manifest):
    username = os.environ['STEAM_USERNAME']
    downloader = os.environ['EVRIMA_DOWNLOADER']
    client = work/'client'
    if client.exists():
        shutil.rmtree(client)
    filelist = work/'client-filelist.txt'
    filelist.write_text(
        'regex:^TheIsle[\\\\/]Content[\\\\/]Paks[\\\\/][^\\\\/]+\\.(?:pak|utoc|ucas|sig)$\n'
        'TheIsle/Binaries/Win64/TheIsleClient-Win64-Shipping.exe\n',
        encoding='utf-8')
    # Do not log downloader output: authentication errors can contain account details.
    # The session secret is scoped to this process/step and never written to a cache.
    print(f'Downloading authorised Windows client archives (manifest {manifest})', flush=True)
    proc = subprocess.run([downloader, '-app', str(CLIENT_APP), '-depot', str(CLIENT_DEPOT),
                           '-branch', cfg['branch'], '-manifest', manifest, '-username', username,
                           '-remember-password', '-os', 'windows', '-osarch', '64',
                           '-filelist', str(filelist), '-dir', str(client)],
                          cwd=work, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                          stderr=subprocess.STDOUT, encoding='utf-8', errors='replace', timeout=2400)
    if proc.returncode:
        if re.search(r'access token was rejected|steam guard|stored credentials|session does not match', proc.stdout, re.I):
            raise RuntimeError('Steam session rejected or requires renewal; replace the Steam session secret')
        raise RuntimeError(f'Authenticated client download failed (exit {proc.returncode})')
    shipping, paks = client_files(work)
    print(f'Client archives downloaded: {sum(p.stat().st_size for p in paks.iterdir() if p.is_file()):,} bytes', flush=True)


def export_assets(paks, mappings, keys, work, cfg, logs):
    cli_path = os.environ['EVRIMA_CLI']
    cli = Path(cli_path).resolve()
    tool = cli.parent
    provenance = {'revision': cfg['exporter_revision'],
                  'sha256': sha256(cli), 'animation_tracks': 'raw-local-v1'}
    # Mount only original top-level archives: avoid the duplicate LogicMods chunks.
    mount = work/'paks'
    mount.mkdir(exist_ok=True)
    for path in paks.iterdir():
        if path.is_file() and path.suffix.lower() in {'.pak', '.utoc', '.ucas', '.sig'}:
            dst = mount/path.name
            if not dst.exists():
                try:
                    os.link(path, dst)
                except OSError:
                    shutil.copyfile(path, dst)
    base = [cli, '-i', mount, '-g', cfg['engine'], '-m', mappings]
    for key in keys:
        base.extend(['-k', key])
    # Discover native classes in the dinosaur namespaces and shared metadata scope.
    patterns = [*cfg['package_patterns'], *cfg['metadata_patterns']]
    assets = discover_assets(base, patterns, tool, logs)
    if os.environ.get('EVRIMA_AERIAL_DIR'):
        if not (Path(os.environ['EVRIMA_AERIAL_DIR']) / 'stages.json').is_file():
            raise RuntimeError('Gateway world export did not produce its stage index')
        return None
    stage = work/'staged-assets'
    stage.mkdir()
    # Read the client skin editor's roster before selecting models or skeletons.
    skin_table = next(asset for asset in assets
                      if asset['nativeType'] == 'DataTable' and asset['name'] == 'DT_SkinDataList')
    table_packages = work/'skin-table-package.txt'
    table_packages.write_text(skin_table['package'] + '\n', encoding='utf-8')
    run([*base, '-c', table_packages, '-o', stage, '-y', '-f', 'json', '-v'],
        cwd=tool, timeout=600, log=logs/'skin-table.log', quiet=True)
    table = read_json(next(stage.rglob('DT_SkinDataList.json')))
    roster = next(obj['Rows'] for obj in table if obj['Name'] == 'DT_SkinDataList')
    species = {name.casefold() for name in roster}
    print(f'Client skin roster: {len(species)} species', flush=True)
    assets = [asset for asset in assets
              if asset['kind'] not in {'model', 'character'} or
              (species_part(asset['package']) or '').casefold() in species]
    known = {asset['package'].casefold() for asset in assets}
    # Keep animations on the skeletons referenced by the roster's skin meshes.
    skeletons = {asset['skeleton'].casefold() for asset in assets
                 if asset['kind'] == 'model' and asset.get('skeleton')}
    assets = [asset for asset in assets
              if asset['kind'] != 'animation' or
              (asset.get('skeleton') and asset['skeleton'].casefold() in skeletons)]
    # The asset registry identifies native animation packages outside the
    # dinosaur directories. Resolve their original skeletons before exporting.
    registry = run([*base, '-f', 'evrima-registry', '-v'],
                   cwd=tool, timeout=1800, log=logs/'animation-registry.log', quiet=True)
    candidates = sorted({line.removeprefix('EVRIMA_PACKAGE ') for line in registry.splitlines()
                         if line.startswith('EVRIMA_PACKAGE ')})
    candidates = [path for path in candidates if path.casefold() not in known]
    if candidates:
        candidate_file = work/'registry-animations.txt'
        candidate_file.write_text('\n'.join(candidates) + '\n', encoding='utf-8')
        output = run([*base, '-f', 'evrima-index', '-v', '-c', candidate_file],
                     cwd=tool, timeout=1800, log=logs/'animation-index-extra.log', quiet=True)
        for line in output.splitlines():
            if line.startswith('EVRIMA_ASSET '):
                asset = json.loads(line.removeprefix('EVRIMA_ASSET '))
                if (asset['kind'] == 'animation' and asset.get('skeleton')
                        and asset['skeleton'].casefold() in skeletons):
                    assets.append(asset)
    assets = list({(asset['exportPath'].casefold(), asset['kind']): asset
                   for asset in assets}.values())
    index_path = work/'native-index.json'
    write_json(index_path, assets)
    # Each native class is routed to its own exporter. Mesh and material
    # export sessions also follow their actual material/texture dependencies.
    formats = {
        'model': ('evrima-model', 'Gltf2'),
        'animation': ('evrima-animation', 'UEFormat'),
        'material': ('evrima-material', 'Gltf2'),
        'texture': ('evrima-texture', 'Gltf2'),
        'metadata': ('json', 'Gltf2'),
    }
    for kind, (target_format, mesh_format) in formats.items():
        packages = sorted({asset['package'] for asset in assets if asset['kind'] == kind
                           and asset['package'] != skin_table['package']},
                          key=str.casefold)
        print(f'{kind}: {len(packages)} native packages', flush=True)
        for i, batch in enumerate(batches(packages, cfg['batch_size'])):
            path = work/f'{kind}-packages-{i}.txt'
            path.write_text('\n'.join(batch) + '\n', encoding='utf-8')
            run([*base, '-c', path, '-o', stage, '-y', '-f', target_format,
                 '--mesh-format', mesh_format, '--compression', 'None',
                 '--texture-format', 'Png', '--material-depth', 'AllLayersNoRef',
                 '--mesh-quality', 'Highest', '-v'],
                cwd=tool, timeout=1800, log=logs/f'{kind}-{i}.log', quiet=True)

    packages = sorted({asset['package'] for asset in assets}, key=str.casefold)
    run(['node', TOOLS/'animations.mjs', stage, index_path],
        timeout=None, log=logs/'animation-conversion.log')
    # No cooked packages, intermediate mesh formats, or raw animations are published.
    for file in stage.rglob('*'):
        if file.is_file() and file.suffix.lower() not in ASSET_TYPES:
            file.unlink()
    return stage, provenance, packages


def species_part(path):
    parts=Path(path).parts
    return next((parts[i+1] for i,p in enumerate(parts[:-1]) if p.casefold()=='dinosaurs'), None)


def visual_growth_keys(data, name):
    if not isinstance(data, list) or not re.search(r'visual_?growth', name, re.I):
        return None
    for obj in data:
        if obj.get('Type') == 'CurveFloat':
            keys = obj.get('Properties', {}).get('FloatCurve', {}).get('Keys', [])
            return sorted(keys, key=lambda key: key['Time'])
    return None


def normalise(stage):
    character_classes = [asset for asset in read_json(Path(stage).parent / 'native-index.json')
                         if asset['kind'] == 'character']
    stage = Path(stage)
    dest = stage.with_name(stage.name + '-library')
    shutil.rmtree(dest, ignore_errors=True)
    dest.mkdir()
    animation_index = read_json(stage / 'animation-index.json')
    (stage / 'animation-index.json').unlink()
    original = sorted((p for p in stage.rglob('*') if p.is_file() and p.relative_to(stage).parts[0] != 'animations'),
                      key=lambda p: p.as_posix().casefold())
    models = {}
    for path in original:
        if path.suffix.lower() != '.glb':
            continue
        name = species_part(path.relative_to(stage)) or path.stem
        models.setdefault(name.casefold(), {'name': name, 'paths': []})['paths'].append(path)
    primary = {}
    for slug, group in models.items():
        # Prefer the mesh with the most native morph targets, then geometry.
        # All other meshes are retained and exposed as variants.
        def model_rank(path):
            doc = read_glb(path)
            morphs = sum(len(mesh.get('extras', {}).get('targetNames', []))
                         for mesh in doc.get('meshes', []))
            vertices = sum(doc['accessors'][primitive['attributes']['POSITION']]['count']
                           for mesh in doc.get('meshes', []) for primitive in mesh.get('primitives', [])
                           if 'POSITION' in primitive.get('attributes', {}))
            return morphs, vertices
        primary[slug] = max(group['paths'], key=model_rank)
    groups = {
        slug: {
            'id': slug, 'name': group['name'], 'model': None, 'models': [], 'textures': [], 'materials': [],
            'metadata': [], 'animations': [], 'morphTargets': [], 'materialSlots': [],
            'skin': {'bindings': {}},
        }
        for slug, group in sorted(models.items())
    }
    shared = {'textures': [], 'materials': [], 'metadata': []}
    source_paths, object_paths, material_data = {}, {}, {}
    used = set()

    for src in original:
        rel = src.relative_to(stage)
        name = species_part(rel)
        slug = name.casefold() if name and name.casefold() in groups else 'shared'
        entry = groups.get(slug, shared)
        ext = rel.suffix.lower()
        data = read_json(src) if ext == '.json' else None
        parts = list(rel.parts)
        lower = [part.casefold() for part in parts]

        if ext == '.glb':
            slug = (name or src.stem).casefold()
            entry = groups[slug]
            category = 'model'
            target = Path(slug) / 'model.glb' if src == primary[slug] else Path(slug) / 'models' / rel.name
        elif ext in {'.png', '.webp', '.hdr'}:
            category = 'textures'
            tail = parts[lower.index('textures') + 1:] if 'textures' in lower else [rel.name]
            target = Path(slug) / category / Path(*tail)
        else:
            category = ('materials' if isinstance(data, dict) and 'Parameters' in data
                        and 'Textures' in data else 'metadata')
            target = Path(slug) / category / rel.name

        target = Path('characters') / target
        if target.as_posix().casefold() in used:
            suffix = hashlib.sha256(rel.as_posix().encode()).hexdigest()[:10]
            target = target.with_name(target.stem + '-' + suffix + target.suffix)
        key = target.as_posix()
        used.add(key.casefold())
        output = dest / target
        output.parent.mkdir(parents=True, exist_ok=True)
        if ext == '.json':
            output.write_bytes(src.read_bytes().replace(b'\r\n', b'\n'))
        else:
            shutil.copyfile(src, output)
        source_paths[key] = rel.as_posix()

        if category == 'textures':
            object_paths[object_path(rel)] = key
        if category == 'model':
            doc = read_glb(src)
            variant = {
                'name': rel.stem, 'model': key, 'source': rel.as_posix(),
                'materialSlots': material_slots(doc),
                'morphTargets': sorted({
                    name for mesh in doc.get('meshes', [])
                    for name in mesh.get('extras', {}).get('targetNames', [])
                }),
                'animationBank': animation_index['modelBanks'].get(rel.as_posix()),
            }
            entry['models'].append(variant)
            if src == primary[slug]:
                entry.update({field: variant[field] for field in
                              ('model', 'materialSlots', 'morphTargets', 'animationBank')})
        else:
            item = {'name': rel.name, 'path': key, 'source': rel.as_posix()}
            entry[category].append(item)
            if category == 'materials':
                material_data[key] = data
                item['role'] = material_role(data)
            elif category == 'metadata':
                keys = visual_growth_keys(data, rel.stem)
                if keys:
                    item.update(keys=keys, kind='visualGrowthCurve')

    for entry in groups.values():
        native_classes = [asset for asset in character_classes
                          if (species_part(asset['package']) or '').casefold() == entry['id']]
        materials = [(item, material_data[item['path']]) for item in
                     [*entry['materials'], *shared['materials']]]
        for variant in entry['models']:
            # Match the class's configured morph references to the actual mesh.
            variant['nativeGrowth'] = None
            targets = set(variant['morphTargets'])
            bindings = []
            for character in native_classes:
                morphs = {stage: name for stage, name in character['morphs'].items()
                          if name in targets}
                curve = (character.get('visualCurve') or {}).get('Properties', {}).get('FloatCurve', {}).get('Keys', [])
                if not morphs and not curve:
                    continue
                data = {'morphs': morphs, 'flags': character['flags'],
                        'curve': sorted(curve, key=lambda key: key['Time'])}
                if data not in bindings:
                    bindings.append(data)
            if bindings:
                native = {}
                for field in ('morphs', 'flags'):
                    values = collections.defaultdict(set)
                    for binding in bindings:
                        for key, value in binding[field].items():
                            values[key].add(value)
                    native[field] = {key: next(iter(items)) for key, items in values.items()
                                     if len(items) == 1}
                curves = {json.dumps(binding['curve'], sort_keys=True)
                          for binding in bindings if binding['curve']}
                native['curve'] = json.loads(next(iter(curves))) if len(curves) == 1 else []
                variant['nativeGrowth'] = native
            named_curves = [item['keys'] for item in entry['metadata']
                            if item.get('kind') == 'visualGrowthCurve']
            if len(named_curves) == 1 and not (variant['nativeGrowth'] or {}).get('curve'):
                variant['nativeGrowth'] = {**(variant['nativeGrowth'] or {}), 'curve': named_curves[0]}
            if variant['model'] == entry['model']:
                entry['nativeGrowth'] = variant['nativeGrowth']
            body = material_for_role(materials, variant['materialSlots'], 'body')
            variant['skin'] = {
                'bindings': {
                    parameter: {'source': reference, 'path': texture_path(reference, object_paths)}
                    for parameter, reference in body.get('Textures', {}).items()
                    if isinstance(reference, str)
                },
                'parameters': body.get('Parameters', {}),
            }
            if variant['model'] == entry['model']:
                entry['skin'] = variant['skin']
        entry['scaleCurves'] = scale_curves(dest, entry)
        entry['availability'] = 'present-in-client'

    for bank, clips in animation_index['banks'].items():
        for clip in clips:
            path = clip['path']
            relative = (Path('characters') / path).as_posix()
            target = dest / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.move(stage / path, target)
            clip['path'] = relative
            source_paths[relative] = path
    shared['animationBanks'] = animation_index['banks']
    shutil.rmtree(stage)
    dest.rename(stage)
    return source_paths, list(groups.values()), shared


def inventory(stage, source_paths):
    files = []
    counts = collections.Counter()
    skinned = animation_count = 0
    for path in sorted(stage.rglob('*'), key=lambda p: p.as_posix().casefold()):
        if not path.is_file():
            continue
        counts[path.suffix.lower()] += 1
        if path.suffix.lower() == '.glb':
            doc = read_glb(path)
            if path.relative_to(stage).parts[:2] != ('characters', 'animations'):
                skinned += 1
            animation_count += len(doc.get('animations', []))
        relative = path.relative_to(stage).as_posix()
        files.append({'path': relative, 'bytes': path.stat().st_size,
                      'source_path': source_paths[relative]})
    return files, dict(sorted(counts.items())), skinned, animation_count
