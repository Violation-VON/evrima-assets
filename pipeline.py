"""Server-only Evrima extraction. Run on a disposable Windows runner."""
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

ROOT = Path(__file__).resolve().parent
CONFIG = json.loads((ROOT / 'config.json').read_text(encoding='utf-8'))
HEX = re.compile(r'(?i)(?<![0-9a-f])(?:0x)?[0-9a-f]{64}(?![0-9a-f])')
ASSET_TYPES = {'.glb', '.gltf', '.bin', '.uemodel', '.ueanim', '.uepose', '.png', '.hdr', '.json', '.mat', '.props'}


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


def branch_build_id(output, app_id, branch):
    match = re.search(rf'"{app_id}"\s*\{{', output)
    if not match:
        raise RuntimeError('SteamCMD did not return app info')
    # Ignore the SteamCMD trailer after the root object.
    end = output.rfind('}')
    info = vdf(output[match.start():end+1])[str(app_id)]
    build = info['depots']['branches'][branch.lower()]['buildid']
    if not build.isdigit():
        raise RuntimeError('Invalid Steam build ID')
    return build


def steam_build(steam, cfg, logs):
    for attempt in range(1, 4):
        try:
            out = run([steam, '+login', 'anonymous', '+app_info_update', '1', '+app_info_print',
                       cfg['app_id'], '+quit'], cwd=steam.parent, timeout=180,
                      log=logs/f'steam-info-{attempt}.log', quiet=True)
            return branch_build_id(out, cfg['app_id'], cfg['branch'])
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
    source = work/'aes-dumper-rs'
    if not source.exists():
        run(['git', 'clone', '--depth', '1', '--branch', cfg['aes_scanner_ref'],
             'https://github.com/chadlrnsn/aes-dumper-rs.git', source], log=logs/'scanner-clone.log')
    revision = run(['git', 'rev-parse', 'HEAD'], cwd=source, quiet=True).strip()
    run(['cargo', 'build', '--locked', '--release', '-p', 'aes-dumper-cli'], cwd=source,
        timeout=1200, log=logs/'scanner-build.log')
    # The scanner prompts for Enter and writes a local JSON file. Closed stdin
    # handles the prompt. No scanner output or JSON is committed or uploaded.
    out = run([source/'target/release/aes-dumper.exe', shipping], cwd=work, timeout=300, quiet=True)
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
    shutil.copy2(ROOT/'dump-mappings.lua', mod_scripts/'main.lua')
    (mods/'AutoMappingsDumper/enabled.txt').touch()
    settings = runtime/'UE4SS-settings.ini'
    if settings.exists():
        text = settings.read_text(encoding='utf-8-sig')
        text = re.sub(r'(?mi)^\s*(ConsoleEnabled|GuiConsoleEnabled|DebugConsoleEnabled|DebugConsoleVisible)\s*=.*$', r'\1 = 0', text)
        settings.write_text(text, encoding='utf-8')
    for path in server.rglob('Mappings.usmap'):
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
    eos_values = re.findall(r'(?mi)^DedicatedServerClient(?:Id|Secret)\s*=\s*(\S+)\s*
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
                    files = [p for p in shipping.parent.rglob('Mappings.usmap') if valid_usmap(p)]
                    if not files:
                        files = [p for p in server.rglob('Mappings.usmap') if valid_usmap(p)]
                    if len(files) == 1:
                        source = files[0]
                        size = source.stat().st_size
                        time.sleep(2)
                        if source.stat().st_size == size:
                            shutil.copyfile(source, target)
                            print(f'Generated mapping file ({size:,} bytes)', flush=True)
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


def export_assets(paks, mappings, keys, work, cfg, logs):
    archive, provenance = release_asset('joric/CUE4Parse.CLI', cfg['cue4parse_tag'],
        lambda n: n == cfg['cue4parse_asset'], work, cfg['cue4parse_sha256'])
    tool = work/'cue4parse'
    extract_zip(archive, tool)
    cli = one((p for p in tool.rglob('*.exe') if 'cue4parse' in p.stem.lower()), 'CUE4Parse CLI executable')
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
    # The CLI also tries a zero key; unencrypted archives need no discovered key.
    output = run([*base, '-l', '-f', 'auto', *[a for p in cfg['package_patterns'] for a in ('-p', p)]],
                 cwd=tool, timeout=300, log=logs/'packages.log', quiet=True)
    packages = package_list(output, cfg)
    if not packages:
        raise RuntimeError('No dinosaur packages mounted: check archive encryption, engine version, and package scope')
    print(f'Discovered {len(packages)} matching asset packages.', flush=True)
    stage = work/'staged-assets'
    stage.mkdir()
    mesh_paths = set()
    for i, batch in enumerate(batches(packages, cfg['batch_size'])):
        path = work/f'packages-{i}.txt'
        path.write_text('\n'.join(batch)+'\n', encoding='utf-8')
        print(f'Exporting batch {i+1} ({len(batch)} packages)', flush=True)
        out = run([*base, '-c', path, '-o', stage, '-y', '--mesh-format', 'UEFormat',
                   '--texture-format', 'Png', '--material-depth', 'AllLayersNoRef', '--mesh-quality', 'Highest', '-v'],
                  cwd=tool, timeout=1800, log=logs/f'export-{i}.log', quiet=True)
        ensure_export_ok(out)
        mesh_paths.update(mesh_packages(out, batch))
    if not mesh_paths:
        raise RuntimeError('No skeletal/static mesh packages identified in export logs')
    # A separate pass is necessary: the pinned CLI does not support GLB animation
    # or standalone skeleton conversion. Export only classified mesh packages.
    for i, batch in enumerate(batches(sorted(mesh_paths), cfg['batch_size'])):
        path = work/f'meshes-{i}.txt'
        path.write_text('\n'.join(batch)+'\n', encoding='utf-8')
        out = run([*base, '-c', path, '-o', stage, '-y', '--mesh-format', 'Gltf2',
                   '--texture-format', 'Png', '--material-depth', 'AllLayersNoRef', '--mesh-quality', 'Highest', '-v'],
                  cwd=tool, timeout=1800, log=logs/f'glb-{i}.log', quiet=True)
        ensure_export_ok(out)
    # Do not publish audio, raw cooked packages, or unknown output types.
    for file in stage.rglob('*'):
        if file.is_file() and file.suffix.lower() not in ASSET_TYPES:
            file.unlink()
    if len(list(stage.rglob('*.glb'))) < len(mesh_paths):
        raise RuntimeError('Fewer GLB files than classified mesh packages')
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


def inventory(stage):
    files = []
    counts = collections.Counter()
    skinned = 0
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
            skinned += bool(doc.get('skins'))
        elif ext == '.json':
            with path.open(encoding='utf-8-sig') as file:
                json.load(file)
        elif ext == '.png':
            with path.open('rb') as file:
                if file.read(8) != b'\x89PNG\r\n\x1a\n':
                    raise RuntimeError(f'Invalid PNG: {path.name}')
        files.append({'path': path.relative_to(stage).as_posix(), 'bytes': size, 'sha256': sha256(path)})
    if not (skinned and counts['.png'] and counts['.ueanim'] and counts['.json']):
        raise RuntimeError(f'Incomplete export: {dict(counts)}, skinned GLBs={skinned}')
    return files, dict(sorted(counts.items())), skinned


def guard_removals(previous, files, allow):
    old = {f['path'] for f in previous.get('files', [])}
    new = {f['path'] for f in files}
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
    args = parser.parse_args()
    if os.name != 'nt':
        raise RuntimeError('Full extraction requires a Windows runner')
    work = args.work.resolve()
    work.mkdir(parents=True, exist_ok=True)
    logs = work/'logs'
    logs.mkdir(exist_ok=True)
    cfg = CONFIG
    previous_path = ROOT/'manifest.json'
    previous = json.loads(previous_path.read_text(encoding='utf-8')) if previous_path.exists() else {}
    steam = get_steam(work)
    build = steam_build(steam, cfg, logs)
    print(f'Current {cfg["branch"]} build: {build}; committed: {previous.get("build_id", "none")}', flush=True)
    if build == previous.get('build_id') and not args.force:
        output_changed(False)
        return
    # Never mix staged output or copied archives from different builds.
    for name in ('server', 'paks', 'staged-assets', 'cue4parse'):
        path = work/name
        if path.exists():
            shutil.rmtree(path)
    server, shipping, paks = install_server(steam, work, cfg, build, logs)
    keys, scanner = get_keys(shipping, work, cfg, logs)
    mappings, ue4ss = get_mappings(server, shipping, work, cfg, logs)
    stage, cli, packages = export_assets(paks, mappings, keys, work, cfg, logs)
    files, counts, skinned = inventory(stage)
    guard_removals(previous, files, args.allow_removals)
    manifest = {'schema_version': 1, 'app_id': cfg['app_id'], 'branch': cfg['branch'], 'build_id': build,
                'engine': cfg['engine'], 'tools': {'ue4ss': ue4ss, 'cue4parse': cli, 'aes_scanner_revision': scanner},
                'package_count': len(packages), 'packages': packages, 'counts': counts, 'skinned_glbs': skinned, 'files': files}
    print(f'Validated exports: {counts}; skinned GLBs: {skinned}', flush=True)
    if args.dry_run:
        print('Dry run: repository unchanged.', flush=True)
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
, engine_text)
    if len(eos_values) != 2 or '[EpicOnlineServices]' not in engine_text:
        raise RuntimeError('Expected EOS dedicated-server configuration missing')
    target = work/'Mappings.usmap'
    target.unlink(missing_ok=True)
    # Direct shipping process avoids leaving the wrapper's child alive.
    proc = subprocess.Popen([str(shipping), *cfg['server_args']], cwd=shipping.parent,
                            env=env, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        deadline = time.monotonic() + cfg['mapping_timeout_seconds']
        while time.monotonic() < deadline:
            if status.exists():
                value = status.read_text(encoding='utf-8').strip()
                if value.startswith('error:'):
                    raise RuntimeError('UE4SS DumpUSMAP failed: ' + value[:500])
                if value == 'ok':
                    files = [p for p in shipping.parent.rglob('Mappings.usmap') if valid_usmap(p)]
                    if not files:
                        files = [p for p in server.rglob('Mappings.usmap') if valid_usmap(p)]
                    if len(files) == 1:
                        source = files[0]
                        size = source.stat().st_size
                        time.sleep(2)
                        if source.stat().st_size == size:
                            shutil.copyfile(source, target)
                            print(f'Generated mapping file ({size:,} bytes)', flush=True)
                            return target, provenance
            if proc.poll() is not None:
                raise RuntimeError(f'Server exited before mappings were ready ({proc.returncode})')
            time.sleep(2)
        raise RuntimeError('Timed out waiting for UE4SS mapping dump')
    finally:
        if proc.poll() is None:
            subprocess.run(['taskkill', '/PID', str(proc.pid), '/T', '/F'], capture_output=True)
            proc.wait(timeout=30)
        # Keep a sanitised UE4SS log tail for diagnostics.
        for path in shipping.parent.rglob('UE4SS.log'):
            safe = redact(path.read_text(encoding='utf-8', errors='replace'))
            lines = [line for line in safe.splitlines() if 'AutoMappingsDumper' in line or re.search(r'(?i)error|failed|usmap', line)][-100:]
            print('UE4SS log tail:\n' + '\n'.join(lines), flush=True)
            (logs/'ue4ss-status.log').write_text('\n'.join(lines), encoding='utf-8')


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


def export_assets(paks, mappings, keys, work, cfg, logs):
    archive, provenance = release_asset('joric/CUE4Parse.CLI', cfg['cue4parse_tag'],
        lambda n: n == cfg['cue4parse_asset'], work, cfg['cue4parse_sha256'])
    tool = work/'cue4parse'
    extract_zip(archive, tool)
    cli = one((p for p in tool.rglob('*.exe') if 'cue4parse' in p.stem.lower()), 'CUE4Parse CLI executable')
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
    # The CLI also tries a zero key; unencrypted archives need no discovered key.
    output = run([*base, '-l', '-f', 'auto', *[a for p in cfg['package_patterns'] for a in ('-p', p)]],
                 cwd=tool, timeout=300, log=logs/'packages.log', quiet=True)
    packages = package_list(output, cfg)
    if not packages:
        raise RuntimeError('No dinosaur packages mounted: check archive encryption, engine version, and package scope')
    print(f'Discovered {len(packages)} matching asset packages.', flush=True)
    stage = work/'staged-assets'
    stage.mkdir()
    mesh_paths = set()
    for i, batch in enumerate(batches(packages, cfg['batch_size'])):
        path = work/f'packages-{i}.txt'
        path.write_text('\n'.join(batch)+'\n', encoding='utf-8')
        print(f'Exporting batch {i+1} ({len(batch)} packages)', flush=True)
        out = run([*base, '-c', path, '-o', stage, '-y', '--mesh-format', 'UEFormat',
                   '--texture-format', 'Png', '--material-depth', 'AllLayersNoRef', '--mesh-quality', 'Highest', '-v'],
                  cwd=tool, timeout=1800, log=logs/f'export-{i}.log', quiet=True)
        ensure_export_ok(out)
        mesh_paths.update(mesh_packages(out, batch))
    if not mesh_paths:
        raise RuntimeError('No skeletal/static mesh packages identified in export logs')
    # A separate pass is necessary: the pinned CLI does not support GLB animation
    # or standalone skeleton conversion. Export only classified mesh packages.
    for i, batch in enumerate(batches(sorted(mesh_paths), cfg['batch_size'])):
        path = work/f'meshes-{i}.txt'
        path.write_text('\n'.join(batch)+'\n', encoding='utf-8')
        out = run([*base, '-c', path, '-o', stage, '-y', '--mesh-format', 'Gltf2',
                   '--texture-format', 'Png', '--material-depth', 'AllLayersNoRef', '--mesh-quality', 'Highest', '-v'],
                  cwd=tool, timeout=1800, log=logs/f'glb-{i}.log', quiet=True)
        ensure_export_ok(out)
    # Do not publish audio, raw cooked packages, or unknown output types.
    for file in stage.rglob('*'):
        if file.is_file() and file.suffix.lower() not in ASSET_TYPES:
            file.unlink()
    if len(list(stage.rglob('*.glb'))) < len(mesh_paths):
        raise RuntimeError('Fewer GLB files than classified mesh packages')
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


def inventory(stage):
    files = []
    counts = collections.Counter()
    skinned = 0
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
            skinned += bool(doc.get('skins'))
        elif ext == '.json':
            with path.open(encoding='utf-8-sig') as file:
                json.load(file)
        elif ext == '.png':
            with path.open('rb') as file:
                if file.read(8) != b'\x89PNG\r\n\x1a\n':
                    raise RuntimeError(f'Invalid PNG: {path.name}')
        files.append({'path': path.relative_to(stage).as_posix(), 'bytes': size, 'sha256': sha256(path)})
    if not (skinned and counts['.png'] and counts['.ueanim'] and counts['.json']):
        raise RuntimeError(f'Incomplete export: {dict(counts)}, skinned GLBs={skinned}')
    return files, dict(sorted(counts.items())), skinned


def guard_removals(previous, files, allow):
    old = {f['path'] for f in previous.get('files', [])}
    new = {f['path'] for f in files}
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
    args = parser.parse_args()
    if os.name != 'nt':
        raise RuntimeError('Full extraction requires a Windows runner')
    work = args.work.resolve()
    work.mkdir(parents=True, exist_ok=True)
    logs = work/'logs'
    logs.mkdir(exist_ok=True)
    cfg = CONFIG
    previous_path = ROOT/'manifest.json'
    previous = json.loads(previous_path.read_text(encoding='utf-8')) if previous_path.exists() else {}
    steam = get_steam(work)
    build = steam_build(steam, cfg, logs)
    print(f'Current {cfg["branch"]} build: {build}; committed: {previous.get("build_id", "none")}', flush=True)
    if build == previous.get('build_id') and not args.force:
        output_changed(False)
        return
    # Never mix staged output or copied archives from different builds.
    for name in ('server', 'paks', 'staged-assets', 'cue4parse'):
        path = work/name
        if path.exists():
            shutil.rmtree(path)
    server, shipping, paks = install_server(steam, work, cfg, build, logs)
    keys, scanner = get_keys(shipping, work, cfg, logs)
    mappings, ue4ss = get_mappings(server, shipping, work, cfg, logs)
    stage, cli, packages = export_assets(paks, mappings, keys, work, cfg, logs)
    files, counts, skinned = inventory(stage)
    guard_removals(previous, files, args.allow_removals)
    manifest = {'schema_version': 1, 'app_id': cfg['app_id'], 'branch': cfg['branch'], 'build_id': build,
                'engine': cfg['engine'], 'tools': {'ue4ss': ue4ss, 'cue4parse': cli, 'aes_scanner_revision': scanner},
                'package_count': len(packages), 'packages': packages, 'counts': counts, 'skinned_glbs': skinned, 'files': files}
    print(f'Validated exports: {counts}; skinned GLBs: {skinned}', flush=True)
    if args.dry_run:
        print('Dry run: repository unchanged.', flush=True)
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
