"""Evrima client asset extraction with dedicated-server mappings."""
from __future__ import annotations

import argparse
import collections
import fnmatch
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import struct
import subprocess
import sys
import time
import urllib.request
import zipfile

CLIENT_APP = 376210
CLIENT_DEPOT = 376212
TOOLS = Path(__file__).resolve().parent
ROOT = TOOLS.parent
CONFIG = json.loads((TOOLS / 'config.json').read_text(encoding='utf-8'))
HEX = re.compile(r'(?i)(?<![0-9a-f])(?:0x)?[0-9a-f]{64}(?![0-9a-f])')
ASSET_TYPES = {'.glb', '.png', '.hdr', '.json', '.mat', '.props'}


def redact(text: str) -> str:
    return HEX.sub('[redacted hex]', text)


def sha256(path: Path) -> str:
    with path.open('rb') as file:
        return hashlib.file_digest(file, 'sha256').hexdigest()


def write_json(path: Path, data) -> None:
    path.write_text(json.dumps(data, indent=2, sort_keys=True, ensure_ascii=False) + '\n', encoding='utf-8', newline='\n')


def run(args, *, cwd=None, timeout=600, log=None, quiet=False, check=True):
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
    if check and proc.returncode:
        raise RuntimeError(f'{Path(str(args[0])).name} exited with {proc.returncode}; see sanitised logs')
    return proc.stdout


def download(url, destination: Path, expected=None):
    destination.parent.mkdir(parents=True, exist_ok=True)
    request = urllib.request.Request(url, headers={'User-Agent': 'evrima-assets-ci'})
    with urllib.request.urlopen(request, timeout=120) as source, destination.open('wb') as target:
        shutil.copyfileobj(source, target)
    if expected and sha256(destination).lower() != expected.lower():
        raise RuntimeError(f'Checksum mismatch for {destination.name}')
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
    if not build.isdigit():
        raise RuntimeError('Invalid Steam build ID')
    if depot_id is not None:
        entry = info['depots'][str(depot_id)]['manifests'][branch.lower()]
        manifest = entry['gid'] if isinstance(entry, dict) else entry
        if not manifest.isdigit():
            raise RuntimeError('Invalid client manifest ID')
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
    candidates = list(server.rglob(f'appmanifest_{cfg["app_id"]}.acf'))
    candidates += list(steam.parent.rglob(f'appmanifest_{cfg["app_id"]}.acf'))
    if not candidates:
        raise RuntimeError('Installed Steam appmanifest not found')
    for path in candidates:
        actual = vdf(path.read_text(encoding='utf-8-sig'))['appstate']['buildid']
        if actual != expected:
            raise RuntimeError(f'Build changed during installation ({expected} -> {actual}); retry next run')
    shipping = server/'TheIsle/Binaries/Win64/TheIsleServer-Win64-Shipping.exe'
    paks = server/'TheIsle/Content/Paks'
    if not shipping.is_file() or not list(paks.glob('*WindowsServer.pak')):
        raise RuntimeError('Expected Evrima WindowsServer installation layout not found')
    stamp.write_text(expected, encoding='ascii')
    return server, shipping, paks


def release_asset(repo, tag, predicate, work, expected=None):
    req = urllib.request.Request(f'https://api.github.com/repos/{repo}/releases/tags/{tag}',
                                 headers={'User-Agent': 'evrima-assets-ci', 'Accept': 'application/vnd.github+json'})
    with urllib.request.urlopen(req, timeout=60) as response:
        release = json.load(response)
    asset = one((a for a in release['assets'] if predicate(a['name'])), f'{repo} release asset')
    digest = asset.get('digest') or ''
    if not expected and digest.startswith('sha256:'):
        expected = digest.removeprefix('sha256:')
    archive = download(asset['browser_download_url'], work/asset['name'], expected)
    return archive, {'release': tag, 'asset': asset['name'], 'sha256': sha256(archive)}


def scanner_keys(text):
    return sorted({'0x' + key.lower() for key in re.findall(r'(?i)\bKey:\s*0x([0-9a-f]{64})\b', text)})


def get_keys(shipping, work, cfg, logs):
    revision = '1c9017c23fa2717e3c1e8e5193bfa48d02cb3f8b'
    scanner = os.environ.get('EVRIMA_SCANNER')
    if not scanner or not Path(scanner).is_file():
        raise RuntimeError('EVRIMA_SCANNER must point to the source-built AES scanner')
    # Never cache, upload or commit scanner output or generated JSON.
    out = run([Path(scanner), shipping], cwd=work, timeout=300, quiet=True)
    keys = scanner_keys(out)
    print(f'Scanner reported {len(keys)} candidates; archive mounting will validate them.', flush=True)
    return keys, revision


def valid_usmap(path):
    if path.stat().st_size < 32:
        return False
    with path.open('rb') as file:
        return file.read(2) == b'\xc4\x30'


def get_mappings(server, shipping, work, cfg, logs):
    archive, provenance = release_asset('UE4SS-RE/RE-UE4SS', cfg['ue4ss_tag'],
        lambda n: bool(re.fullmatch(r'UE4SS_v.*\.zip', n)), work)
    extract_zip(archive, shipping.parent)
    runtime = one(shipping.parent.rglob('UE4SS.dll'), 'UE4SS.dll').parent
    mods = runtime/'Mods'
    mods.mkdir(exist_ok=True)
    for marker in mods.glob('*/enabled.txt'):
        marker.unlink()
    # Disable all bundled mods, especially console/GUI mods.
    (mods/'mods.txt').write_text('AutoMappingsDumper : 1\n', encoding='utf-8')
    mod_scripts = mods/'AutoMappingsDumper/Scripts'
    mod_scripts.mkdir(parents=True, exist_ok=True)
    shutil.copy2(TOOLS/'dump-mappings.lua', mod_scripts/'main.lua')
    (mods/'AutoMappingsDumper/enabled.txt').touch()
    settings = runtime/'UE4SS-settings.ini'
    if settings.exists():
        text = settings.read_text(encoding='utf-8-sig')
        text = re.sub(r'(?mi)^\s*(ConsoleEnabled|GuiConsoleEnabled|DebugConsoleEnabled|DebugConsoleVisible)\s*=.*$', r'\1 = 0', text)
        settings.write_text(text, encoding='utf-8')
    for path in shipping.parent.rglob('*.usmap'):
        path.unlink()
    status = work/'mapping-status.txt'
    status.unlink(missing_ok=True)
    env = os.environ.copy()
    env['EVRIMA_MAPPING_STATUS'] = str(status)
    config_dir = server/'TheIsle/Saved/Config/WindowsServer'
    config_dir.mkdir(parents=True, exist_ok=True)
    # Match the working dedicated-server configuration in Violation-VON/dump.
    (config_dir/'Game.ini').write_text('[/Script/TheIsle.TIGameSession]\nMapName=Gateway\n', encoding='utf-8')
    engine_ini = download(
        'https://raw.githubusercontent.com/Violation-VON/dump/b9009df735036bd876a30117525f1d06a0742904/server/Engine.ini',
        config_dir/'Engine.ini')
    engine_text = engine_ini.read_text(encoding='utf-8-sig')
    eos_values = re.findall(r'(?mi)^DedicatedServerClient(?:Id|Secret)\s*=\s*(\S+)\s*$', engine_text)
    if len(eos_values) != 2 or '[EpicOnlineServices]' not in engine_text:
        raise RuntimeError('Expected EOS dedicated-server configuration missing')
    target = work/'Mappings.usmap'
    target.unlink(missing_ok=True)
    # Direct shipping process avoids leaving the wrapper's child alive.
    print('Launching Evrima dedicated server; waiting for UE4SS mapping dump.', flush=True)
    console_path = work/'server-console.log'
    with console_path.open('wb') as console:
        proc = subprocess.Popen([str(shipping), *cfg['server_args']], cwd=shipping.parent,
                                env=env, stdin=subprocess.DEVNULL, stdout=console, stderr=subprocess.STDOUT)
    try:
        deadline = time.monotonic() + cfg['mapping_timeout_seconds']
        while time.monotonic() < deadline:
            if status.exists():
                value = status.read_text(encoding='utf-8').strip()
                if value.startswith('error:'):
                    raise RuntimeError('UE4SS DumpUSMAP failed: ' + value[:500])
                if value == 'ok':
                    files = [p for p in shipping.parent.rglob('*.usmap') if valid_usmap(p)]
                    if not files:
                        files = [p for p in server.rglob('*.usmap') if valid_usmap(p)]
                    if len(files) != 1:
                        raise RuntimeError(f'USMAP dump returned but found {len(files)} valid mapping files')
                    if len(files) == 1:
                        source = files[0]
                        size = source.stat().st_size
                        time.sleep(2)
                        if source.stat().st_size == size:
                            shutil.copyfile(source, target)
                            print(f'Generated mapping file {source.name} ({size:,} bytes)', flush=True)
                            return target, provenance
            if proc.poll() is not None:
                raise RuntimeError(f'Server exited before mappings were ready ({proc.returncode})')
            time.sleep(2)
        raise RuntimeError('Timed out waiting for UE4SS mapping dump')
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


def package_list(output, cfg):
    result = set()
    for line in output.splitlines():
        path = line.strip().replace('\\', '/')
        if not re.fullmatch(r'[\w./ -]+\.uasset', path, re.I):
            continue
        lower = path.lower()
        if any(fnmatch.fnmatchcase(lower, x.lower()) for x in cfg['package_patterns']) and not any(
                fnmatch.fnmatchcase(lower, x.lower()) for x in cfg['exclude_patterns']):
            result.add(path)
    return sorted(result, key=str.casefold)


def select_preview_assets(paths):
    groups = collections.defaultdict(list)
    root = 'theisle/content/theisle/characters/dinosaurs/'
    for path in paths:
        if path.casefold().startswith(root):
            parts = path[len(root):].split('/')
            if len(parts) >= 2:
                groups[parts[0]].append(path)
    selected = set()
    clips = {'idle', 'idlestill', 'idle_still', 'idle2', 'walkf', 'walkf_v3',
             'runf', 'runf_aggressive', 'trotf', 'quad_idle', 'quad_walkf',
             'quad_runf', 'glidef', 'swimf', 'surface_swimf', 'underwater_swimf',
             'swim_surface_f', 'swim_idle', 'swimidle', 'idle_2', 'glide_forward', 'run_hopf'}
    flight_clips = {'flyf', 'flightf', 'flyforward', 'flightforward', 'fly', 'flight',
                    'flapf', 'flap', 'flapforward', 'flyidle', 'flightidle',
                    'glideidle', 'glide'}
    rest_clips = {'standtosit', 'sittostand', 'sitidle', 'sit_idle', 'sittosleep',
                  'sleepidle', 'sleeptosit', 'quad_standtosit', 'quad_sittostand'}
    for species, paths in sorted(groups.items()):
        body = [p for p in paths if PurePosixPath(p).stem.casefold() == f'sk_{species.casefold()}']
        if not body:
            continue
        animations = []
        for p in paths:
            name = PurePosixPath(p).stem
            match = re.fullmatch(rf'a_{re.escape(species)}_(?:adult|juvenile|hatchling|subadult|elder)_(.+)', name, re.I)
            if match and (match[1].casefold() in clips or
                          species.casefold() == 'pteranodon' and match[1].casefold().replace('_','') in flight_clips):
                animations.append(p)
        # Also include primary meshes with no usable locomotion clips. Asset
        # presence does not imply a species is enabled as a playable.
        for p in paths:
            name = PurePosixPath(p).stem
            match = re.fullmatch(rf'a_{re.escape(species)}_(?:adult|juvenile|hatchling|subadult)_(.+)', name, re.I)
            if (match and match[1].casefold() in rest_clips) or name.casefold() == f'a_{species.casefold()}_sit_idle':
                animations.append(p)

        skeletons = [p for p in paths if '/mesh/' in p.casefold() and PurePosixPath(p).stem.casefold().startswith('skel_')]
        materials = [p for p in paths if '/materials/' in p.casefold() and PurePosixPath(p).stem.casefold().startswith('mi_')]
        textures = [p for p in paths if '/textures/' in p.casefold() and not re.search(r'test|gore|(?:^|_)v?fx(?:_|$)', PurePosixPath(p).stem, re.I)]
        selected.update(body + animations + materials + textures)
        print(f'{species}: {len(body)} meshes, {len(animations)} preview clips, {len(textures)} textures, {len(materials)} materials, {len(skeletons)} skeletons', flush=True)
    return sorted(selected, key=str.casefold)


def mesh_packages(output, packages):
    # The pinned CLI reports types with package.Name (usually basename).
    # Reject ambiguous names instead of accidentally exporting an animation or skeleton as GLB.
    matches = collections.defaultdict(list)
    for package in packages:
        matches[PurePosixPath(package).name.lower()].append(package)
        matches[PurePosixPath(package).stem.lower()].append(package)
    result = set()
    for name in re.findall(r'\b(?:USkeletalMesh|UStaticMesh|SkeletalMesh|StaticMesh) found in ([^\r\n]+)', output):
        leaf = PurePosixPath(name.strip().replace('\\', '/')).name.lower()
        candidates = matches.get(leaf, [])
        if len(candidates) != 1:
            raise RuntimeError(f'Cannot unambiguously map mesh package {leaf} to archive path')
        result.add(candidates[0])
    return sorted(result, key=str.casefold)


def batches(items, size):
    # The upstream type-discovery log uses only the package filename.
    # Keep duplicate basenames in distinct batches so it remains unambiguous.
    groups = []
    for item in items:
        name = PurePosixPath(item).name.casefold()
        for group, names in groups:
            if len(group) < size and name not in names:
                group.append(item)
                names.add(name)
                break
        else:
            groups.append(([item], {name}))
    for group, _ in groups:
        yield group


def ensure_export_ok(out):
    if re.search(r'(?im)\b(?:Failed to export|Could not load standard asset|No matches, exiting|Unknown value|Format produced no files)\b|\[(?:ERR|FTL)\]', out):
        raise RuntimeError('CUE4Parse reported an export failure; see sanitised log')


def client_files(work):
    client = work/'client'
    shipping = client/'TheIsle/Binaries/Win64/TheIsleClient-Win64-Shipping.exe'
    paks = client/'TheIsle/Content/Paks'
    if not shipping.is_file() or not paks.is_dir() or not list(paks.glob('*.pak')):
        raise RuntimeError('Client depot did not supply the expected executable and archives')
    toc = list(paks.glob('*.utoc'))
    if not toc or any(not p.with_suffix('.ucas').is_file() for p in toc):
        raise RuntimeError('Client IoStore archive pairs are incomplete')
    return shipping, paks


def download_client(work, cfg, manifest):
    username = os.environ.get('STEAM_USERNAME')
    account_config = os.environ.get('STEAM_ACCOUNT_CONFIG')
    downloader = os.environ.get('EVRIMA_DOWNLOADER')
    if not username or not account_config or not downloader:
        raise RuntimeError('Steam client download requires STEAM_USERNAME and STEAM_ACCOUNT_CONFIG')
    if not manifest or not manifest.isdigit():
        raise RuntimeError('Client manifest ID is required')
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
                           '-filelist', str(filelist), '-dir', str(client), '-validate'],
                          cwd=work, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                          stderr=subprocess.STDOUT, encoding='utf-8', errors='replace', timeout=2400)
    if proc.returncode:
        if re.search(r'access token was rejected|steam guard|stored credentials|session does not match', proc.stdout, re.I):
            raise RuntimeError('Steam session rejected or requires renewal; replace the Steam session secret')
        raise RuntimeError(f'Authenticated client download failed (exit {proc.returncode})')
    shipping, paks = client_files(work)
    print(f'Client archives downloaded: {sum(p.stat().st_size for p in paks.iterdir() if p.is_file()):,} bytes', flush=True)


def probe_client_assets(base, tool, work, logs):
    os.environ['EVRIMA_PROBE'] = '1'
    root = 'TheIsle/Content/TheIsle/Characters/Dinosaurs/Pteranodon/'
    samples = [
        ('mesh', root+'Mesh/SK_Pteranodon.uasset', 'Gltf2', '.glb'),
        ('texture', root+'Textures/T_Pteranodon_N.uasset', 'UEFormat', '.png'),
        ('animation', root+'Animations/A_Pteranodon_Adult_Idle.uasset', 'UEFormat', '.ueanim'),
    ]
    failed = []
    for kind, package, fmt, extension in samples:
        dest = work/'probe'/kind
        if dest.exists():
            shutil.rmtree(dest)
        dest.mkdir(parents=True)
        print(f'Probing {kind}: {PurePosixPath(package).name}', flush=True)
        run([*base, '-l', '-f', 'csv', '-p', package], cwd=tool,
            timeout=120, log=logs/f'probe-{kind}-size.log', quiet=False)
        if kind == 'mesh':
            meta = work/'probe-metadata'
            meta.mkdir(exist_ok=True)
            run([*base, '-p', package, '-f', 'json', '-o', meta, '-y'],
                cwd=tool, timeout=120, log=logs/'probe-mesh-metadata.log', quiet=True, check=False)
            for path in meta.rglob('SK_Pteranodon.json'):
                doc = json.loads(path.read_text(encoding='utf-8-sig'))
                for obj in doc if isinstance(doc, list) else [doc]:
                    if isinstance(obj, dict) and 'LODModels' in obj:
                        print(f'Pteranodon parsed LOD count: {len(obj["LODModels"] or [])}', flush=True)
        try:
            out = run([*base, '-p', package, '-o', dest, '-y', '-v',
                       '--mesh-format', fmt, '--export-materials', 'false',
                       '--texture-format', 'Png'], cwd=tool, timeout=180,
                      log=logs/f'probe-{kind}.log', quiet=False)
            ensure_export_ok(out)
            exports = list(dest.rglob('*'+extension))
            if not exports or not all(p.stat().st_size for p in exports):
                raise RuntimeError(f'No non-empty {extension} export')
            if kind == 'mesh' and not any(read_glb(p).get('skins') for p in exports):
                raise RuntimeError('No skinned GLB')
            print(f'Probe passed: {kind}', flush=True)
        except (RuntimeError, subprocess.TimeoutExpired) as exc:
            failed.append(kind)
            print(f'Probe failed: {kind}: {redact(str(exc))}', flush=True)
    os.environ.pop('EVRIMA_PROBE', None)
    if failed:
        raise RuntimeError('Client asset probe failed: '+', '.join(failed)+
                           '. Inspect payload size and LOD/mip diagnostics before another bulk export.')


def export_assets(paks, mappings, keys, work, cfg, logs):
    cli_path = os.environ.get('EVRIMA_CLI')
    if not cli_path:
        raise RuntimeError('EVRIMA_CLI must point to the source-built CUE4Parse CLI')
    cli = Path(cli_path).resolve()
    tool = cli.parent
    if not cli.is_file():
        raise RuntimeError('Source-built CUE4Parse CLI executable missing')
    provenance = {'revision': 'ab447bbcd4e11f426c41c417cacd937fab71c789',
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
    probe_client_assets(base, tool, work, logs)
    # The CLI also tries a zero key; unencrypted archives need no discovered key.
    discovery = dict(cfg, package_patterns=[*cfg['package_patterns'],
        'TheIsle/Content/TheIsle/Core/Characters/Dinosaurs/*Growth*.uasset',
        'TheIsle/Content/TheIsle/Core/Characters/Dinosaurs/*Scale*.uasset',
        'TheIsle/Content/TheIsle/Core/Characters/Dinosaurs/*AttributeCurves.uasset',
        'TheIsle/Content/TheIsle/Core/Characters/Dinosaurs/*BalanceAttributes.uasset',
        'TheIsle/Content/TheIsle/Core/Characters/Dinosaurs/DA_DinosaurAssets*.uasset',
        'TheIsle/Content/TheIsle/*Customiz*.uasset',
        'TheIsle/Content/TheIsle/*Customis*.uasset',
        'TheIsle/Content/TheIsle/*Skin*.uasset',
        'TheIsle/Content/TheIsle/*Pattern*.uasset',
        'TheIsle/Content/TheIsle/*Palette*.uasset'])
    output = run([*base, '-l', '-f', 'auto', *[a for p in discovery['package_patterns'] for a in ('-p', p)]],
                 cwd=tool, timeout=300, log=logs/'packages.log', quiet=True)
    available = package_list(output, discovery)
    packages = select_preview_assets(available)
    species = {PurePosixPath(p).stem[3:].casefold() for p in packages if PurePosixPath(p).stem.casefold().startswith('sk_')}
    metadata_packages = []
    for p in available:
        name = PurePosixPath(p).stem
        core = '/core/characters/dinosaurs/' in p.casefold()
        if core and (re.fullmatch(r'curve_.*growth.*', name, re.I)
                     or re.fullmatch(r'att_.*_scale', name, re.I)
                     or re.fullmatch(r'dt_.*(?:attributecurves|balanceattributes)', name, re.I)
                     or re.fullmatch(r'da_dinosaurassets(?:simplified)?', name, re.I)):
            metadata_packages.append(p)
        elif re.fullmatch(r'(?:dt|da)_.*(?:customiz|customis|skin|pattern|palette).*', name, re.I):
            metadata_packages.append(p)
    metadata_packages = sorted(set(metadata_packages),key=str.casefold)
    print(f'Located {len(metadata_packages)} native metadata packages', flush=True)
    if not packages:
        raise RuntimeError('No dinosaur packages mounted: check archive encryption, engine version, and package scope')
    print(f'Discovered {len(packages)} matching asset packages.', flush=True)
    stage = work/'staged-assets'
    stage.mkdir()
    animations = [p for p in packages if PurePosixPath(p).stem.casefold().startswith('a_')]
    models = [p for p in packages if PurePosixPath(p).stem.casefold().startswith('sk_')]
    if not animations or not models:
        raise RuntimeError('No primary meshes or animation clips selected')
    animation_set = set(animations)
    rest = [p for p in packages if p not in animation_set]
    # UEAnim is a private intermediate; export the primary meshes directly as GLB.
    for fmt, group in [('UEFormat', animations), ('Gltf2', rest)]:
        for i, batch in enumerate(batches(group, cfg['batch_size'])):
            path = work/f'{fmt}-packages-{i}.txt'
            path.write_text('\n'.join(batch)+'\n', encoding='utf-8')
            print(f'Exporting {fmt} batch {i+1} ({len(batch)} packages)', flush=True)
            out = run([*base, '-c', path, '-o', stage, '-y', '--mesh-format', fmt,
                       '--compression', 'None', '--texture-format', 'Png',
                       '--material-depth', 'AllLayersNoRef', '--mesh-quality', 'Highest', '-v'],
                      cwd=tool, timeout=1800, log=logs/f'{fmt}-export-{i}.log', quiet=True)
            ensure_export_ok(out)
    for i, batch in enumerate(batches(metadata_packages,cfg['batch_size'])):
        metadata_list = work/f'metadata-packages-{i}.txt'
        metadata_list.write_text('\n'.join(batch)+'\n', encoding='utf-8')
        out = run([*base, '-c', metadata_list, '-o', stage, '-y', '-f', 'json'],
                  cwd=tool, timeout=300, log=logs/f'metadata-{i}.log', quiet=True)
        ensure_export_ok(out)
    packages = sorted(set(packages + metadata_packages), key=str.casefold)
    run(['node', TOOLS/'animations.mjs', stage, len(animations), len(models)],
        timeout=1200, log=logs/'animation-conversion.log')
    # No cooked packages, intermediate mesh formats, or raw animations are published.
    for file in stage.rglob('*'):
        if file.is_file() and file.suffix.lower() not in ASSET_TYPES:
            file.unlink()
    return stage, provenance, packages


def read_glb(path):
    with path.open('rb') as file:
        header = file.read(12)
        if len(header) != 12:
            raise ValueError(f'Truncated GLB: {path.name}')
        magic, version, length = struct.unpack('<4sII', header)
        if magic != b'glTF' or version != 2 or length != path.stat().st_size:
            raise ValueError(f'Invalid GLB header: {path.name}')
        chunk = file.read(8)
        if len(chunk) != 8:
            raise ValueError(f'Missing GLB JSON chunk: {path.name}')
        size, kind = struct.unpack('<I4s', chunk)
        if kind != b'JSON' or size > length - 20:
            raise ValueError(f'Invalid GLB JSON chunk: {path.name}')
        return json.loads(file.read(size))


def species_part(path):
    parts=Path(path).parts
    return next((parts[i+1] for i,p in enumerate(parts[:-1]) if p.casefold()=='dinosaurs'), None)


def source_object(path):
    s=Path(path).with_suffix('').as_posix()
    if s.startswith('TheIsle/Content/'):
        return ('/Game/'+s[len('TheIsle/Content/'):]).casefold()
    if s.startswith('Engine/Content/'):
        return ('/Engine/'+s[len('Engine/Content/'):]).casefold()
    return None


def curve_keys(path):
    data=json.loads(path.read_text(encoding='utf-8-sig'))
    if isinstance(data,list):
        for obj in data:
            if isinstance(obj,dict) and obj.get('Type')=='CurveFloat':
                keys=obj.get('Properties',{}).get('FloatCurve',{}).get('Keys',[])
                if keys and all('Time' in k and 'Value' in k for k in keys):
                    return sorted(keys,key=lambda k:k['Time'])
    return None


def normalise(stage):
    stage=Path(stage)
    dest=stage.with_name(stage.name+'-library')
    if dest.exists():
        shutil.rmtree(dest)
    dest.mkdir()
    original=sorted((p for p in stage.rglob('*') if p.is_file()),key=lambda p:p.as_posix().casefold())
    models={}
    for p in original:
        if p.suffix.lower()=='.glb':
            name=species_part(p.relative_to(stage))
            if not name or name.casefold() in models:
                raise ValueError(f'Unexpected primary model {p.name}')
            models[name.casefold()]=name
    groups={slug:{'id':slug,'name':name,'model':None,'textures':[],'materials':[],'metadata':[],
                  'animations':[],'morphTargets':[],'skin':{'bindings':{},'patternTextures':[],'palettes':[]}}
            for slug,name in sorted(models.items())}
    shared={'textures':[],'materials':[],'metadata':[]}
    source_paths={}
    object_paths={}
    used=set()
    for src in original:
        rel=src.relative_to(stage)
        name=species_part(rel)
        slug=name.casefold() if name and name.casefold() in groups else 'shared'
        entry=groups.get(slug,shared)
        ext=rel.suffix.lower()
        parts=list(rel.parts)
        lower=[p.casefold() for p in parts]
        if ext=='.glb':
            target=Path(slug)/'model.glb'
            category='model'
        elif ext in {'.png','.hdr'}:
            category='textures'
            tail=parts[lower.index('textures')+1:] if 'textures' in lower else [rel.name]
            target=Path(slug)/category/Path(*tail)
        elif ext in {'.json','.mat','.props'}:
            category='materials' if ('materials' in lower and rel.stem.casefold().startswith(('mi_','m_'))) else 'metadata'
            target=Path(slug)/category/rel.name
        else:
            raise ValueError('Unexpected retained asset '+rel.as_posix())
        if target.as_posix().casefold() in used:
            suffix=hashlib.sha256(rel.as_posix().encode()).hexdigest()[:10]
            target=target.with_name(target.stem+'-'+suffix+target.suffix)
        key=target.as_posix()
        if key.casefold() in used:
            raise ValueError('Library path collision '+key)
        used.add(key.casefold())
        output=dest/target
        output.parent.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(src,output)
        source_paths[key]=rel.as_posix()
        obj=source_object(rel)
        if obj: object_paths[obj]=key
        if category=='model':
            entry['model']=key
            doc=read_glb(src)
            entry['morphTargets']=sorted({n for m in doc.get('meshes',[]) for n in m.get('extras',{}).get('targetNames',[])})
            entry['animations']=[{'name':a['name'],'duration':max((doc['accessors'][s['input']].get('max',[0])[0] for s in a.get('samplers',[])),default=0)}
                                 for a in doc.get('animations',[])]
        else:
            item={'name':rel.name,'path':key,'source':rel.as_posix()}
            entry[category].append(item)
            if category=='metadata' and ext=='.json' and re.search(r'visual_?growth',rel.stem,re.I):
                keys=curve_keys(src)
                if keys:
                    item['keys']=keys
                    item['kind']='visualGrowthCurve'
    for slug,entry in groups.items():
        if not entry['model']:
            raise ValueError('Missing model for '+slug)
        body=None
        for mat in entry['materials']:
            if not mat['path'].endswith('.json'):continue
            data=json.loads((dest/mat['path']).read_text(encoding='utf-8-sig'))
            if not isinstance(data,dict):continue
            if re.search(r'_body\.json$',mat['name'],re.I) or 'Adult_Base_ColorOverlay' in data.get('Textures',{}):
                body=data
                break
        if body:
            for parameter,reference in body.get('Textures',{}).items():
                if not isinstance(reference,str):
                    continue
                package=reference.split('.',1)[0].casefold()
                entry['skin']['bindings'][parameter]={'source':reference,'path':object_paths.get(package)}
            entry['skin']['parameters']=body.get('Parameters',{})
        for t in entry['textures']:
            stem=Path(t['name']).stem
            if re.search(r'pattern',stem,re.I) and not re.search(r'palette|mask',stem,re.I):
                n=re.search(r'pattern_?(?:adult_?)?(\d+)',stem,re.I)
                stage_name='hatchling' if re.search(r'hatch|hatcl',stem,re.I) else 'juvenile' if re.search(r'juv',stem,re.I) else 'adult'
                entry['skin']['patternTextures'].append({**t,'stage':stage_name,
                    'filenamePatternNumber':int(n.group(1)) if n else None})
            if re.search(r'gradient|palette',t['source'],re.I):
                entry['skin']['palettes'].append(t)
        entry['availability']='present-in-client'
    shutil.rmtree(stage)
    dest.rename(stage)
    return source_paths, list(groups.values()), shared


def compact_manifest(work):
    """One-time schema migration of the already validated snapshot, without Steam."""
    stage = work/'staged-assets'
    path = work/'export-manifest.json'
    manifest = json.loads(path.read_text(encoding='utf-8'))
    if manifest.get('schema_version') != 3 or manifest.get('extraction_fingerprint') != 'v4-morph-seams-6e8d56a6d93c1cb1b4ede1026a4bd066bbf00ed760ada949e6e6f3aef1305850':
        raise RuntimeError('Unexpected legacy snapshot; do not migrate an unverified export')
    for item in manifest['files']:
        p = stage/item['path']
        if p.stat().st_size != item['bytes'] or sha256(p) != item['sha256']:
            raise RuntimeError('Legacy snapshot checksum mismatch: '+item['path'])
    index = json.loads((stage/'index.json').read_text(encoding='utf-8'))
    manifest['species'] = [json.loads((stage/s['index']).read_text(encoding='utf-8')) for s in index['species']]
    manifest['shared'] = json.loads((stage/index['shared']).read_text(encoding='utf-8'))
    generated = {'index.json',index['shared'],*(s['index'] for s in index['species'])}
    for item in manifest['files']:
        if item['path'] in generated and item.get('source_path'):
            raise RuntimeError('Refusing to delete native metadata')
    for p in generated:
        (stage/p).unlink()
    manifest['files'] = [f for f in manifest['files'] if f['path'] not in generated]
    manifest['counts'] = dict(sorted(collections.Counter(PurePosixPath(f['path']).suffix.lower() for f in manifest['files']).items()))
    manifest['schema_version'] = 4
    manifest['extraction_fingerprint'] = os.environ['EVRIMA_EXTRACT_FINGERPRINT']
    write_json(path, manifest)
    print(f"Consolidated {len(generated)} generated indexes into the manifest; preserved {len(manifest['species'])} species", flush=True)


def inventory(stage, source_paths):
    files = []
    counts = collections.Counter()
    skinned = 0
    animation_count = 0
    for path in sorted(stage.rglob('*'), key=lambda p: p.as_posix().casefold()):
        if not path.is_file():
            continue
        size = path.stat().st_size
        if not size:
            raise RuntimeError(f'Empty export: {path.name}')
        ext = path.suffix.lower()
        counts[ext] += 1
        if ext == '.glb':
            doc = read_glb(path)
            if not doc.get('meshes'):
                raise RuntimeError(f'GLB has no meshes: {path.name}')
            if not doc.get('skins'):
                raise RuntimeError(f'GLB has no skin: {path.name}')
            skinned += 1
            animation_count += len(doc.get('animations', []))
        elif ext == '.json':
            with path.open(encoding='utf-8-sig') as file:
                json.load(file)
        elif ext == '.png':
            with path.open('rb') as file:
                if file.read(8) != b'\x89PNG\r\n\x1a\n':
                    raise RuntimeError(f'Invalid PNG: {path.name}')
        relative=path.relative_to(stage).as_posix()
        item={'path': relative, 'bytes': size, 'sha256': sha256(path)}
        if relative in source_paths: item['source_path']=source_paths[relative]
        files.append(item)
    if not (skinned and counts['.png'] and animation_count and counts['.json']):
        raise RuntimeError(f'Incomplete export: {dict(counts)}, skinned GLBs={skinned}')
    return files, dict(sorted(counts.items())), skinned, animation_count


def guard_removals(previous, files, allow):
    old = {f.get('source_path',f['path']) for f in previous.get('files', []) if f.get('source_path') or not f['path'].endswith('index.json')}
    new = {f['source_path'] for f in files if f.get('source_path')}
    removed = sorted(old-new)
    if not removed or allow:
        return
    # Normal renames/deletions are automatic. Large or type-specific drops
    # are suspicious and must not overwrite the last successful snapshot.
    old_types = collections.Counter(PurePosixPath(p).suffix.lower() for p in old)
    removed_types = collections.Counter(PurePosixPath(p).suffix.lower() for p in removed)
    if len(removed) > max(5, len(old) * 0.10) or any(
            n > max(2, old_types[ext] * 0.20) for ext, n in removed_types.items()):
        raise RuntimeError(f'{len(removed)} previously exported files missing; inspect change or use allow_removals. Examples: {removed[:5]}')


def output_changed(value):
    if os.getenv('GITHUB_OUTPUT'):
        with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as file:
            file.write(f'changed={str(value).lower()}\n')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--work', type=Path, default=ROOT/'.work')
    parser.add_argument('--force', action='store_true')
    parser.add_argument('--allow-removals', action='store_true')
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--phase', choices=('build', 'server', 'mappings', 'client', 'extract', 'compact'), default='extract')
    parser.add_argument('--build-id')
    parser.add_argument('--client-build-id')
    parser.add_argument('--client-manifest')
    args = parser.parse_args()
    if args.phase == 'compact':
        compact_manifest(args.work.resolve())
        return
    if os.name != 'nt':
        raise RuntimeError('Full extraction requires a Windows runner')
    work = args.work.resolve()
    work.mkdir(parents=True, exist_ok=True)
    logs = work/'logs'
    logs.mkdir(exist_ok=True)
    cfg = CONFIG
    previous_path = ROOT/'manifest.json'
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
    if args.phase == 'build':
        needed = (args.force or client_build != previous.get('build_id')
                  or build != previous.get('server_build_id')
                  or client_manifest != previous.get('client_manifest'))
        with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as file:
            file.write(f'build_id={build}\nclient_build_id={client_build}\nclient_manifest={client_manifest}\nneeded={str(needed).lower()}\n')
        return
    if args.phase == 'extract' and not args.force and client_build == previous.get('build_id') and build == previous.get('server_build_id'):
        output_changed(False)
        return
    for name in ('paks', 'staged-assets'):
        path = work/name
        if path.exists():
            shutil.rmtree(path)
    server, shipping, paks = install_server(steam, work, cfg, build, logs)
    if args.phase == 'server':
        return
    mappings = work/'Mappings.usmap'
    mapping_info = work/'mapping-provenance.json'
    if mappings.is_file() and valid_usmap(mappings) and mapping_info.is_file():
        ue4ss = json.loads(mapping_info.read_text(encoding='utf-8'))
        print(f'Reusing cached mappings for build {build}', flush=True)
    else:
        mappings, ue4ss = get_mappings(server, shipping, work, cfg, logs)
        write_json(mapping_info, ue4ss)
    if args.phase == 'mappings':
        return
    client_shipping, client_paks = client_files(work)
    keys, scanner = get_keys(client_shipping, work, cfg, logs)
    server_keys, _ = get_keys(shipping, work, cfg, logs)
    stage, cli, packages = export_assets(client_paks, mappings, sorted(set(keys + server_keys)), work, cfg, logs)
    source_paths, species, shared = normalise(stage)
    files, counts, skinned, animation_count = inventory(stage, source_paths)
    guard_removals(previous, files, args.allow_removals)
    manifest = {'schema_version': 4, 'species': species, 'shared': shared, 'app_id': CLIENT_APP, 'branch': cfg['branch'], 'build_id': client_build,
                'client_depot_id': CLIENT_DEPOT, 'client_manifest': client_manifest,
                'server_app_id': cfg['app_id'], 'server_build_id': build,
                'engine': cfg['engine'], 'tools': {'ue4ss': ue4ss, 'cue4parse': cli, 'aes_scanner_revision': scanner},
                'package_count': len(packages), 'packages': packages, 'counts': counts, 'skinned_glbs': skinned, 'animation_count': animation_count,
                'extraction_fingerprint': os.environ.get('EVRIMA_EXTRACT_FINGERPRINT'), 'files': files}
    print(f'Validated exports: {counts}; skinned GLBs: {skinned}; glTF animations: {animation_count}', flush=True)
    write_json(work/'export-manifest.json', manifest)
    if args.dry_run:
        print('Validated snapshot available for Pages; repository assets unchanged.', flush=True)
        output_changed(False)
        return
    # Validation completes before touching the committed output tree.
    destination = ROOT/'assets'
    if destination.exists():
        shutil.rmtree(destination)
    shutil.copytree(stage, destination)
    write_json(previous_path, manifest)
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
