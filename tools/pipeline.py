"""Evrima client asset extraction with dedicated-server mappings."""
from __future__ import annotations

import argparse
import collections
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import subprocess
import struct
import sys
import time
import urllib.request
import zipfile

from extraction_plan import GATEWAY, OUTPUTS, SURFACES, fingerprints
from web_catalog import prepare_catalogue
from generate_packages import zone_literal
from asset_metadata import material_for_role, material_role, material_slots, object_path, read_glb, read_json, scale_curves, texture_path

CLIENT_APP = 376210
CLIENT_DEPOT = 376212
TOOLS = Path(__file__).resolve().parent
ROOT = TOOLS.parent
CONFIG = json.loads((TOOLS / 'config.json').read_text(encoding='utf-8'))
HEX = re.compile(r'(?i)(?<![0-9a-f])(?:0x)?[0-9a-f]{64}(?![0-9a-f])')
ASSET_TYPES = {'.glb', '.png', '.webp', '.hdr', '.json', '.mat', '.props'}


def redact(text: str) -> str:
    return HEX.sub('[redacted hex]', text)


def sha256(path: Path) -> str:
    with path.open('rb') as file:
        return hashlib.file_digest(file, 'sha256').hexdigest()


def write_json(path: Path, data) -> None:
    path.write_text(json.dumps(data, indent=2, sort_keys=True, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')


def run(args, *, cwd=None, timeout=600, log=None, quiet=False):
    # Never print command lines: some contain transient encryption keys.
    proc = subprocess.run([str(x) for x in args], cwd=cwd, stdin=subprocess.DEVNULL,
                          stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                          encoding='utf-8', errors='replace', timeout=timeout)
    safe = redact(proc.stdout)
    if log is not None:
        log.parent.mkdir(parents=True, exist_ok=True)
        log.write_text(safe, encoding='utf-8')
    if not quiet and safe.strip():
        print(safe[-6000:], flush=True)
    if proc.returncode:
        raise RuntimeError(f'{Path(str(args[0])).name} exited with {proc.returncode}; see sanitised logs')
    return proc.stdout


def download(url, destination: Path):
    destination.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(url, headers={'User-Agent': 'evrima-assets-ci'})
    with urllib.request.urlopen(request, timeout=120) as source, destination.open('wb') as target:
        shutil.copyfileobj(source, target)
    return destination


def extract_zip(archive: Path, target: Path):
    target.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(archive) as z:
        for entry in z.infolist():
            if not (target / entry.filename).resolve().is_relative_to(target.resolve()):
                raise RuntimeError('Unsafe archive entry')
        z.extractall(target)


def one(items, description):
    items = list(items)
    if len(items) != 1:
        raise RuntimeError(f'Expected exactly one {description}, found {len(items)}')
    return items[0]


def vdf(text: str):
    """Parse quoted Valve KeyValues objects; tolerate comments and escaped quotes."""
    tokens = re.findall(r'"(?:\\.|[^"\\])*"|[{}]|//[^\n]*', text)
    tokens = [x for x in tokens if not x.startswith('//')]
    pos = 0

    def obj(nested=False):
        nonlocal pos
        result = {}
        while pos < len(tokens):
            key = tokens[pos]
            pos += 1
            if key == '}' and nested:
                return result
            if not key.startswith('"') or pos == len(tokens):
                raise ValueError('Malformed VDF')
            value = tokens[pos]
            pos += 1
            if value == '{':
                result[key[1:-1].lower()] = obj(True)
            elif value.startswith('"'):
                result[key[1:-1].lower()] = value[1:-1]
            else:
                raise ValueError('Malformed VDF value')
        if nested:
            raise ValueError('Unclosed VDF object')
        return result
    return obj()


def branch_build_id(output, app_id, branch, depot_id=None):
    match = re.search(rf'"{app_id}"\s*\{{', output)
    if not match:
        raise RuntimeError('SteamCMD did not return app info')
    # Ignore the SteamCMD trailer after the root object.
    end = output.rfind('}')
    info = vdf(output[match.start():end+1])[str(app_id)]
    build = info['depots']['branches'][branch.lower()]['buildid']
    if depot_id is not None:
        entry = info['depots'][str(depot_id)]['manifests'][branch.lower()]
        manifest = entry['gid'] if isinstance(entry, dict) else entry
        return build, manifest
    return build


def steam_build(steam, cfg, logs):
    for attempt in range(1, 4):
        try:
            out = run([steam, '+login', 'anonymous', '+app_info_update', '1', '+app_info_print',
                       cfg['app_id'], '+quit'], cwd=steam.parent, timeout=180,
                      log=logs/f'steam-info-{cfg["app_id"]}-{attempt}.log', quiet=True)
            return branch_build_id(out, cfg['app_id'], cfg['branch'], cfg.get('depot_id'))
        except (RuntimeError, ValueError, KeyError, subprocess.TimeoutExpired) as exc:
            if attempt == 3:
                raise
            print(f'Steam metadata attempt {attempt} failed: {redact(str(exc))}; retrying', flush=True)
            time.sleep(5)


def get_steam(work):
    steam = work/'steamcmd'/'steamcmd.exe'
    if not steam.exists():
        archive = download('https://steamcdn-a.akamaihd.net/client/installer/steamcmd.zip', work/'steamcmd.zip')
        extract_zip(archive, steam.parent)
    return steam


def install_server(steam, work, cfg, expected, logs):
    server = work/'server'
    shipping = server/'TheIsle/Binaries/Win64/TheIsleServer-Win64-Shipping.exe'
    stamp = server/'.evrima-build'
    if (stamp.is_file() and stamp.read_text(encoding='ascii').strip() == expected
            and shipping.is_file() and list((server/'TheIsle/Content/Paks').glob('*WindowsServer.pak'))):
        print(f'Reusing cached server build {expected}', flush=True)
        return server, shipping, server/'TheIsle/Content/Paks'
    if server.exists():
        shutil.rmtree(server)
    for attempt in range(1, 4):
        try:
            run([steam, '+force_install_dir', server, '+login', 'anonymous',
                 '+app_info_update', '1', '+app_update', cfg['app_id'], '-beta', cfg['branch'],
                 '+quit'], cwd=steam.parent, timeout=600, log=logs/f'steam-install-{attempt}.log')
            if not shipping.is_file():
                raise RuntimeError('SteamCMD did not install the server executable')
            break
        except (RuntimeError, subprocess.TimeoutExpired) as exc:
            if attempt == 3:
                raise
            print(f'Steam installation attempt {attempt} failed: {redact(str(exc))}; retrying', flush=True)
            time.sleep(5)
    shipping = server/'TheIsle/Binaries/Win64/TheIsleServer-Win64-Shipping.exe'
    paks = server/'TheIsle/Content/Paks'
    stamp.write_text(expected, encoding='ascii')
    return server, shipping, paks


def release_asset(repo, tag, predicate, work):
    req = urllib.request.Request(f'https://api.github.com/repos/{repo}/releases/tags/{tag}',
                                 headers={'User-Agent': 'evrima-assets-ci', 'Accept': 'application/vnd.github+json'})
    with urllib.request.urlopen(req, timeout=60) as response:
        release = json.load(response)
    asset = one((a for a in release['assets'] if predicate(a['name'])), f'{repo} release asset')
    archive = download(asset['browser_download_url'], work/asset['name'])
    return archive, {'release': tag, 'asset': asset['name'], 'sha256': sha256(archive)}


def scanner_keys(text):
    return sorted({'0x' + key.lower() for key in re.findall(r'(?i)\bKey:\s*0x([0-9a-f]{64})\b', text)})


def get_keys(shipping, work):
    revision = CONFIG['scanner_revision']
    scanner = os.environ['EVRIMA_SCANNER']
    # Never cache, upload or commit scanner output or generated JSON.
    out = run([Path(scanner), shipping], cwd=work, timeout=300, quiet=True)
    keys = scanner_keys(out)
    print(f'Scanner reported {len(keys)} candidates; using them for archive mounting.', flush=True)
    return keys, revision


def extract_native_data(server, shipping, work, cfg, logs):
    archive, provenance = release_asset('UE4SS-RE/RE-UE4SS', cfg['ue4ss_tag'],
        lambda n: n == cfg['ue4ss_asset'], work)
    extract_zip(archive, shipping.parent)
    runtime = one(shipping.parent.rglob('UE4SS.dll'), 'UE4SS.dll').parent
    mods = runtime/'Mods'
    mods.mkdir(exist_ok=True)
    for marker in mods.glob('*/enabled.txt'):
        marker.unlink()
    # Disable all bundled mods, especially console/GUI mods.
    (mods/'mods.txt').write_text('NativeDataExtractor : 1\n', encoding='utf-8')
    mod_scripts = mods/'NativeDataExtractor/Scripts'
    mod_scripts.mkdir(parents=True, exist_ok=True)
    shutil.copy2(TOOLS/'extract-native-data.lua', mod_scripts/'main.lua')
    (mods/'NativeDataExtractor/enabled.txt').touch()
    settings = runtime/'UE4SS-settings.ini'
    if settings.exists():
        text = settings.read_text(encoding='utf-8-sig')
        text = re.sub(r'(?mi)^\s*(ConsoleEnabled|GuiConsoleEnabled|DebugConsoleEnabled|DebugConsoleVisible)\s*=.*$', r'\1 = 0', text)
        settings.write_text(text, encoding='utf-8')
    for path in shipping.parent.rglob('*.usmap'):
        path.unlink()
    status = work/'native-data-status.txt'
    status.unlink(missing_ok=True)
    env = os.environ.copy()
    env['EVRIMA_NATIVE_DATA_STATUS'] = str(status)
    game_data = work/'game-data.json'
    game_data.unlink(missing_ok=True)
    env['EVRIMA_GAME_DATA'] = str(game_data)
    config_dir = server/'TheIsle/Saved/Config/WindowsServer'
    config_dir.mkdir(parents=True, exist_ok=True)
    # Match the working dedicated-server configuration in Violation-VON/dump.
    (config_dir/'Game.ini').write_text('[/Script/TheIsle.TIGameSession]\nMapName=Gateway\n', encoding='utf-8')
    engine_ini = download(
        'https://raw.githubusercontent.com/Violation-VON/dump/b9009df735036bd876a30117525f1d06a0742904/server/Engine.ini',
        config_dir/'Engine.ini')
    engine_text = engine_ini.read_text(encoding='utf-8-sig')
    eos_values = re.findall(r'(?mi)^DedicatedServerClient(?:Id|Secret)\s*=\s*(\S+)\s*$', engine_text)
    target = work/'Mappings.usmap'
    target.unlink(missing_ok=True)
    # Direct shipping process avoids leaving the wrapper's child alive.
    print('Launching Evrima dedicated server; waiting for native data and USMAP extraction.', flush=True)
    console_path = work/'server-console.log'
    with console_path.open('wb') as console:
        proc = subprocess.Popen([str(shipping), *cfg['server_args']], cwd=shipping.parent,
                                env=env, stdin=subprocess.DEVNULL, stdout=console, stderr=subprocess.STDOUT)
    try:
        deadline = time.monotonic() + cfg['mapping_timeout_seconds']
        progress_deadline = None
        last_progress = None
        while time.monotonic() < deadline:
            if status.exists():
                value = status.read_text(encoding='utf-8').strip()
                if value.startswith('error:'):
                    raise RuntimeError('Native data extraction failed: ' + value[:500])
                if value.startswith('progress:') and value != last_progress:
                    last_progress = value
                    progress_deadline = time.monotonic() + 120
                    print(value, flush=True)
                if value == 'ok':
                    files = [p for p in shipping.parent.rglob('*.usmap')]
                    if not files:
                        files = [p for p in server.rglob('*.usmap')]
                    source = files[0]
                    shutil.copyfile(source, target)
                    print(f'Extracted native game data and generated {source.name}', flush=True)
                    return target, provenance
            if proc.poll() is not None:
                raise RuntimeError(f'Server exited before extraction completed ({proc.returncode})')
            if progress_deadline is not None and time.monotonic() >= progress_deadline:
                raise RuntimeError(f'Native data extraction stalled at {last_progress}')
            time.sleep(2)
        raise RuntimeError(f'Timed out waiting for UE4SS extraction; last stage: {last_progress or "mapping generation"}')
    finally:
        if proc.poll() is None:
            subprocess.run(['taskkill', '/PID', str(proc.pid), '/T', '/F'], capture_output=True)
            proc.wait(timeout=30)
        # Collect startup diagnostics even when the mod was never loaded.
        sources = [('server-console.log', console_path)]
        sources += [('ue4ss-' + p.name, p) for p in runtime.glob('*.log')]
        sources += [('server-' + p.name, p) for p in (server/'TheIsle/Saved/Logs').glob('*.log')]
        for name, path in sources:
            if not path.is_file():
                continue
            safe = redact(path.read_text(encoding='utf-8-sig', errors='replace'))
            for value in eos_values:
                safe = re.sub(re.escape(value), '[redacted EOS value]', safe, flags=re.I)
            (logs/name).write_text(safe, encoding='utf-8')
            if safe.strip():
                print(f'{name} tail:\n' + '\n'.join(safe.splitlines()[-80:]), flush=True)


def discover_assets(base, patterns, tool, logs):
    output = run(
        [*base, '-f', 'evrima-index', '-v',
         *[arg for pattern in patterns for arg in ('-p', pattern)]],
        cwd=tool, timeout=1800, log=logs/'native-index.log', quiet=True,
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



def native_float32(value):
    """Shortest decimal that preserves the exact native single-precision value."""
    original = struct.pack('!f', value)
    for digits in range(1, 10):
        candidate = float(format(value, f'.{digits}g'))
        if struct.pack('!f', candidate) == original:
            return int(candidate) if candidate.is_integer() else candidate
    raise ValueError(f'Cannot round-trip native float32: {value}')


def mutation_catalogue(native):
    # Decode the native enum without inferring which slots accept a mutation.
    types = {
        'Generic': ('any', False),
        'Herbivore': ('herbivore', False),
        'Carnivore': ('carnivore', False),
        'GenericExceptional': ('any', True),
        'HerbivoreExceptional': ('herbivore', True),
        'CarnivoreExceptional': ('carnivore', True),
    }
    result = {}
    for name, row in native.items():
        kind = row['MutationType']
        prefix = 'ETIMutationTypes::'
        if not kind.startswith(prefix) or kind.removeprefix(prefix) not in types:
            raise ValueError(f'Unknown native mutation type: {kind}')
        diet, exceptional = types[kind.removeprefix(prefix)]
        if row['sex'] not in {'any', 'female'}:
            raise ValueError(f'Mutation sex restriction cannot be represented as femaleOnly: {name}')
        result[name] = {
            'description': row['MutationDescription'],
            'diet': diet,
            'values': [native_float32(row[field]) for field in
                       ('EffectValue', 'EffectValueLife2', 'EffectValueLife3')],
            'requiresUnlock': row['bHasRequirement'],
            'femaleOnly': row['sex'] == 'female',
            'exceptional': exceptional,
        }
    if not result:
        raise ValueError('Native mutation catalogue is empty')
    return result


def add_game_data(stage, manifest, source):
    data = read_json(source)
    # Use the same ID as the model's character directory, not the display name.
    directories = {entry['name'].casefold(): PurePosixPath(entry['model']).parts[1]
                   for entry in manifest['species']}
    characters = {}
    for name, entry in data['characters'].items():
        character_id = directories.get(name.casefold(), name.casefold())
        if character_id in characters:
            raise ValueError(f'Duplicate character ID: {character_id}')
        characters[character_id] = entry
    outputs = {'characters': ('characters.json', characters),
               'mutations': ('mutations.json', mutation_catalogue(data['mutations']))}
    for category in ('migration', 'patrol', 'sanctuaries'):
        outputs[category] = (f'zones/{category}.json', data['zones'][category])
    if any(entry['diet'] not in {'herbivore', 'omnivore', 'carnivore'}
           for entry in data['characters'].values()):
        raise ValueError('Character catalogue contains a non-selection diet')
    # Replace the gameplay data inventory without duplicating existing entries.
    old_data_paths = set(manifest.get('data', {}).values())
    manifest['files'] = [item for item in manifest['files'] if item['path'] not in old_data_paths]
    for relative in old_data_paths - {relative for relative, _ in outputs.values()}:
        (stage / relative).unlink(missing_ok=True)
    manifest['data'] = {}
    for category, (relative, value) in outputs.items():
        path = stage / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        serialized = (zone_literal(value, indent=2, sort_keys=True) if category in {'migration', 'patrol', 'sanctuaries'}
                      else json.dumps(value, indent=2, sort_keys=True, ensure_ascii=False, allow_nan=False))
        path.write_text(serialized + '\n', encoding='utf-8', newline='\n')
        manifest['data'][category] = relative
        manifest['files'].append({'path': relative, 'bytes': path.stat().st_size,
                                  'source_path': ('TIGameModeBase.LifecycleMutations; TICharacterBase.GetAllEnabledLifecycleMutations' if category == 'mutations'
                                                  else 'Gateway runtime reflection')})
    manifest['counts']['.json'] = len(outputs)
    manifest['schema_version'] = 11


def reuse_data(previous, stage, manifest, group):
    inventory = {item["path"]: item for item in previous["files"]}
    for key in OUTPUTS[group]:
        relative = previous["data"][key]
        source = ROOT / "assets" / relative
        target = stage / relative
        if source.is_symlink() or source.stat().st_size != inventory[relative]["bytes"]:
            raise ValueError(f"Invalid published data: {relative}")
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(source, target)
        manifest["data"][key] = relative
        manifest["files"].append(inventory[relative])
        manifest["counts"][".json"] += 1


def output_changed(value):
    if os.getenv('GITHUB_OUTPUT'):
        with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as file:
            file.write(f'changed={str(value).lower()}\n')


def publish_snapshot(stage, manifest, manifest_path):
    destination = manifest_path.parent / 'assets'
    replacement = destination.with_name('.work-assets-next')
    backup = destination.with_name('.work-assets-previous')
    replacement_manifest = manifest_path.with_name('.work-manifest-next.json')
    if backup.exists():
        if destination.exists():
            shutil.rmtree(backup)
        else:
            backup.rename(destination)
    shutil.rmtree(replacement, ignore_errors=True)
    shutil.copytree(stage, replacement)
    write_json(replacement_manifest, manifest)
    had_destination = destination.exists()
    if had_destination:
        destination.rename(backup)
    try:
        replacement.rename(destination)
        replacement_manifest.replace(manifest_path)
    except OSError:
        shutil.rmtree(destination, ignore_errors=True)
        if had_destination:
            backup.rename(destination)
        raise
    shutil.rmtree(backup, ignore_errors=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--work', type=Path, default=ROOT/'.work')
    parser.add_argument('--force', action='store_true')
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--phase', choices=('build', 'server', 'native-data', 'client', 'extract', 'publish'), default='extract')
    parser.add_argument('--build-id')
    parser.add_argument('--client-build-id')
    parser.add_argument('--client-manifest')
    args = parser.parse_args()
    if os.name != 'nt':
        raise RuntimeError('Full extraction requires a Windows runner')
    work = args.work.resolve()
    work.mkdir(parents=True, exist_ok=True)
    logs = work/'logs'
    logs.mkdir(exist_ok=True)
    cfg = CONFIG
    previous_path = ROOT/'manifest.json'
    if args.phase == 'publish':
        manifest = json.loads((work / 'export-manifest.json').read_text(encoding='utf-8'))
        publish_snapshot(work / 'staged-assets', manifest, previous_path)
        return
    previous = json.loads(previous_path.read_text(encoding='utf-8')) if previous_path.exists() else {}
    if args.phase == 'client':
        download_client(work, cfg, args.client_manifest)
        return
    steam = get_steam(work)
    build = args.build_id or steam_build(steam, cfg, logs)
    client_build, client_manifest = args.client_build_id, args.client_manifest
    if args.phase in ('build', 'extract') and not (client_build and client_manifest):
        client_build, client_manifest = steam_build(
            steam, dict(cfg, app_id=CLIENT_APP, depot_id=CLIENT_DEPOT), logs)
    print(f'Current server build: {build}; client: {client_build or "not requested"}', flush=True)
    snapshot_changed = (
        client_build != previous.get('build_id')
        or build != previous.get('server_build_id')
        or client_manifest != previous.get('client_manifest')
        or os.environ.get('EVRIMA_EXTRACT_FINGERPRINT') != previous.get('extraction_fingerprint')
    )
    if args.phase == 'build':
        needed = args.force or snapshot_changed
        with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as file:
            file.write(f'build_id={build}\nclient_build_id={client_build}\nclient_manifest={client_manifest}\nneeded={str(needed).lower()}\n')
        return
    if args.phase == 'extract' and not args.force and not snapshot_changed:
        output_changed(False)
        return
    selected = os.environ.get("EVRIMA_STAGES") if args.phase == "extract" else None
    rebuild = set(selected.split(",")) if selected else {"models", *OUTPUTS}
    for name in (("paks", "staged-assets") if "models" in rebuild else ("paks",)):
        path = work/name
        if path.exists():
            shutil.rmtree(path)
    server, shipping, paks = install_server(steam, work, cfg, build, logs)
    if args.phase == 'server':
        return
    mappings = work/'Mappings.usmap'
    mapping_info = work/'native-data-provenance.json'
    if mappings.is_file() and mapping_info.is_file() and (work/'game-data.json').is_file():
        ue4ss = json.loads(mapping_info.read_text(encoding='utf-8'))
        print(f'Reusing cached native data and mappings for build {build}', flush=True)
    else:
        mappings, ue4ss = extract_native_data(server, shipping, work, cfg, logs)
        write_json(mapping_info, ue4ss)
    if args.phase == 'native-data':
        return
    from extract_gateway import extract_gateway, ocean_elevation
    from extract_walls import extract_walls
    from extract_gastroliths import extract_gastroliths, add_gastrolith_data
    server_keys, _ = get_keys(shipping, work)
    if rebuild.intersection(GATEWAY):
        cooked, records = extract_gateway(work, paks, mappings, server_keys, run, cfg)
        sea_level = ocean_elevation({
            r["path"].split("PersistentLevel.")[-1]: {v["Name"]: v["Tag"] for v in r["props"]}
            for r in records if "kind" in r
        })
        if "gastroliths" in rebuild:
            gastroliths = extract_gastroliths(work, cooked)
        del cooked
        wall_records = [r for r in records if r.get("id", "").startswith("SM_Perimeter_") or r.get("kind") in ("SceneComponent", "SplineMeshComponent")]
        del records
        if rebuild.intersection(SURFACES):
            geo = os.environ.get("EVRIMA_GEO")
            command = [Path(os.environ["CONDA"]) / "Scripts" / "conda.exe", "run", "--prefix", geo, "python"] if geo else [sys.executable]
            run([*command, TOOLS / "extract_surfaces.py", work, sea_level, *sorted(rebuild.intersection(SURFACES))], timeout=900, log=logs / "surfaces.log")
    else:
        sea_level = previous["sea_level"]
    if "models" in rebuild:
        client_shipping, client_paks = client_files(work)
        keys, scanner = get_keys(client_shipping, work)
        stage, cli, packages = export_assets(client_paks, mappings, sorted(set(keys + server_keys)), work, cfg, logs)
        source_paths, species, shared = normalise(stage)
        files, counts, skinned, animation_count = inventory(stage, source_paths)
        manifest = {'schema_version': 5, 'species': species, 'shared': shared, 'app_id': CLIENT_APP, 'branch': cfg['branch'], 'build_id': client_build,
                    'client_depot_id': CLIENT_DEPOT, 'client_manifest': client_manifest,
                    'server_app_id': cfg['app_id'], 'server_build_id': build,
                    'engine': cfg['engine'], 'tools': {'ue4ss': ue4ss, 'cue4parse': cli, 'aes_scanner_revision': scanner},
                    'package_count': len(packages), 'packages': packages, 'counts': counts, 'skinned_glbs': skinned, 'animation_count': animation_count,
                    'extraction_fingerprint': os.environ.get('EVRIMA_EXTRACT_FINGERPRINT'), 'files': files}
        manifest = prepare_catalogue(stage, manifest)
        from web_codecs import optimise_textures
        manifest = optimise_textures(stage, manifest)
    else:
        # The workflow has already verified and restored the published archive.
        stage = work / "staged-assets"
        manifest = read_json(work / "export-manifest.json")
        old_data = set(manifest["data"].values())
        manifest["files"] = [f for f in manifest["files"] if f["path"] not in old_data]
        for relative in old_data:
            (stage / relative).unlink()
        shutil.rmtree(stage / "gastroliths", ignore_errors=True)
        manifest["data"] = {}
        manifest["counts"][".json"] = 0
        manifest["extraction_fingerprint"] = os.environ["EVRIMA_EXTRACT_FINGERPRINT"]
    manifest["stage_fingerprints"] = fingerprints(build, client_build, client_manifest)
    manifest["sea_level"] = sea_level
    # Character IDs depend on the directories in the resolved model catalogue.
    if "models" in rebuild or "gameplay" in rebuild:
        add_game_data(stage, manifest, work / "game-data.json")
    else:
        reuse_data(previous, stage, manifest, "gameplay")
    for group in GATEWAY:
        if group not in rebuild:
            reuse_data(previous, stage, manifest, group)
        elif group == "gastroliths":
            add_gastrolith_data(gastroliths, stage, manifest)
        elif group == "walls":
            extract_walls(wall_records, stage, manifest)
        else:
            path = stage / f"{group}.json"
            shutil.copyfile(work / path.name, path)
            manifest["data"][group] = path.name
            manifest["files"].append({"path": path.name, "bytes": path.stat().st_size,
                                      "source_path": "Gateway meshes and landscape collision"})
            manifest["counts"][".json"] += 1
    print(f"Web assets: {manifest['counts']}; skinned GLBs: {manifest['skinned_glbs']}; glTF animations: {manifest['animation_count']}", flush=True)
    write_json(work/'export-manifest.json', manifest)
    if args.dry_run:
        print('Extracted snapshot available for Pages; repository assets unchanged.', flush=True)
        output_changed(False)
        return
    publish_snapshot(stage, manifest, previous_path)
    output_changed(True)


if __name__ == '__main__':
    try:
        main()
    except subprocess.TimeoutExpired as exc:
        # TimeoutExpired includes the complete command, potentially including keys.
        print(f'Error: external command timed out after {exc.timeout} seconds', file=sys.stderr)
        sys.exit(1)
    except Exception as exc:
        print('Error: ' + redact(str(exc)), file=sys.stderr)
        sys.exit(1)
