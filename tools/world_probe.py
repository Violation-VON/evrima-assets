"""Experimental, local-only Gateway package discovery and world export."""
from __future__ import annotations

import argparse
import collections
import fnmatch
import json
import os
from pathlib import Path
import re
import shutil
import subprocess

from pipeline import CONFIG, ROOT, client_files, ensure_export_ok, get_keys, run, sha256, valid_usmap, write_json

REVISION = 'ab447bbcd4e11f426c41c417cacd937fab71c789'
GATEWAY = 'TheIsle/Content/TheIsle/Maps/Game/Gateway/Gateway.umap'
PATCHES = (
    ('Output format: raw, json, csv, png',
     'Output format: raw, json, csv, png, world (USD)'),
    ('if (targetFormat == "png") { // allow heightmap export',
     'if (targetFormat == "world") { break; }\n'
     '                        if (targetFormat == "png") { // allow heightmap export'),
    ('var results = await session.RunAsync(_exportDirectory, options);',
     'var results = await session.RunAsync(_exportDirectory, options);\n'
     '            if (format == "world" && results.Any(r => !r.Success))\n'
     '                throw new InvalidOperationException($"World export had {results.Count(r => !r.Success)} failed objects");'),
    ('// types below are only auto and texture',
     '''if (targetFormat == "world")
            {
                if (ext != ".umap" || !string.Equals(meshFormatStr, "USD", StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("World export requires a .umap and --mesh-format USD");
                var worlds = pkg.GetExports().OfType<CUE4Parse.UE4.Objects.Engine.UWorld>().ToArray();
                if (worlds.Length != 1)
                    throw new InvalidOperationException($"Expected one UWorld in {package.Path}, found {worlds.Length}");
                sessionObjects.Add(worlds[0]);
                counter++;
                return;
            }

            // types below are only auto and texture'''),
)


def patch_cli(source: Path) -> None:
    revision = subprocess.check_output(
        ['git', '-C', str(source), 'rev-parse', 'HEAD'], text=True).strip()
    if revision != REVISION:
        raise RuntimeError(f'Unsupported exporter revision: {revision}')
    program = source / 'CUE4Parse.CLI' / 'Program.cs'
    text = program.read_text(encoding='utf-8')
    for old, new in PATCHES:
        if text.count(old) != 1:
            raise RuntimeError(f'Expected exactly one source anchor: {old}')
        text = text.replace(old, new, 1)
    program.write_text(text, encoding='utf-8', newline='\n')


def map_packages(output: str) -> list[str]:
    paths = set()
    for line in output.splitlines():
        path = line.strip().replace('\\', '/')
        if (re.fullmatch(r'[\w./ -]+\.umap', path, re.I)
                and not path.startswith('/') and '..' not in path.split('/')):
            paths.add(path)
    return sorted(paths, key=str.casefold)


def summarise_json(directory: Path) -> dict:
    types = collections.Counter()
    files = 0
    for path in directory.rglob('*.json'):
        if not path.stat().st_size:
            raise RuntimeError(f'Empty JSON: {path}')
        doc = json.loads(path.read_text(encoding='utf-8-sig'))
        if not isinstance(doc, list):
            raise RuntimeError(f'Expected package export array: {path}')
        files += 1
        for obj in doc:
            if isinstance(obj, dict):
                types[str(obj.get('Type', '<unknown>'))] += 1
    if not files:
        raise RuntimeError('No JSON exports produced')
    return {'files': files, 'export_types': dict(types.most_common())}


def probe(args) -> None:
    work = args.work.resolve()
    out = args.output.resolve()
    # Do not reuse stale outputs or touch the publication tree.
    if out == ROOT or ROOT / 'assets' in (out, *out.parents) or ROOT / 'site' in (out, *out.parents):
        raise RuntimeError('Choose an output outside assets/ and site/')
    if out.exists():
        raise RuntimeError('Output already exists; choose a fresh directory')
    cli = Path(os.environ['EVRIMA_CLI']).resolve()
    if not cli.is_file():
        raise RuntimeError('EVRIMA_CLI must point to a built exporter')
    mappings = work / 'Mappings.usmap'
    if not mappings.is_file() or not valid_usmap(mappings):
        raise RuntimeError('Build-matched Mappings.usmap required')
    shipping, paks = client_files(work)
    keys, _ = get_keys(shipping, work, CONFIG, work / 'logs')
    out.mkdir(parents=True)
    logs = out / 'logs'
    mount = out / 'mount'
    mount.mkdir()
    try:
        # Match the existing pipeline: mount only original top-level files.
        for path in paks.iterdir():
            if path.is_file() and path.suffix.lower() in {'.pak', '.utoc', '.ucas', '.sig'}:
                # Fail rather than silently copy potentially huge archives.
                os.link(path, mount / path.name)
        base = [cli, '-i', mount, '-g', CONFIG['engine'], '-m', mappings]
        for key in keys:
            base.extend(['-k', key])
        def invoke(extra, name, timeout=300):
            result = run([*base, *extra], cwd=cli.parent, timeout=timeout,
                         log=logs / (name + '.log'), quiet=True)
            ensure_export_ok(result)
            return result
        maps = map_packages(invoke(['-l', '-f', 'auto', '-p', '*.umap'], 'discovery'))
        if not maps:
            raise RuntimeError('No map packages mounted')
        candidates = [p for p in maps if 'gateway' in p.casefold()]
        write_json(out / 'inventory.json', {
            'engine': CONFIG['engine'], 'cli_sha256': sha256(cli),
            'mappings_sha256': sha256(mappings), 'maps': maps,
            'gateway_name_candidates': candidates,
        })
        print(f'{len(maps)} maps, {len(candidates)} Gateway-name candidates')
        if args.mode == 'list':
            return
        selected = sorted({p for p in maps if any(
            fnmatch.fnmatchcase(p.casefold(), pattern.casefold())
            for pattern in (args.package or [GATEWAY]))}, key=str.casefold)
        if not selected or len(selected) > args.limit:
            raise RuntimeError(f'Selected {len(selected)} maps; expected 1 to {args.limit}')
        write_json(out / 'selection.json', selected)
        packages = out / 'packages.txt'
        packages.write_text('\n'.join(selected) + '\n', encoding='utf-8')
        dest = out / args.mode
        dest.mkdir()
        if args.mode == 'json':
            invoke(['-c', packages, '-o', dest, '-y', '-f', 'json'], 'json', 900)
            summary = summarise_json(dest)
            if summary['files'] != len(selected):
                raise RuntimeError('JSON file count does not match package selection')
        else:
            invoke(['-c', packages, '-o', dest, '-y', '-v', '-f', 'world',
                    '--mesh-format', 'USD', '--mesh-quality', args.quality,
                    '--export-materials', 'false'], 'usd', 1800)
            stages = [p for p in dest.rglob('*.usda') if p.stat().st_size]
            if not stages:
                raise RuntimeError('No USD stages; was the opt-in CLI patch built?')
            summary = {'mesh_quality': args.quality, 'usda_files': len(stages), 'bytes': sum(p.stat().st_size for p in stages),
                       'validation': 'presence only; inspect composition and missing dependencies'}
        write_json(out / 'summary.json', summary)
        print(json.dumps(summary, indent=2))
    finally:
        shutil.rmtree(mount)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest='command', required=True)
    patch = sub.add_parser('patch-cli', help='Expose the pinned upstream USD world exporter')
    patch.add_argument('source', type=Path)
    inspect = sub.add_parser('probe', help='Discover or export a bounded selection of local maps')
    inspect.add_argument('--work', type=Path, default=ROOT / '.work')
    inspect.add_argument('--output', type=Path, required=True, help='Fresh directory on the archive volume')
    inspect.add_argument('--mode', choices=('list', 'json', 'usd'), default='list')
    inspect.add_argument('--package', action='append', help='Exact map path or glob; repeatable')
    inspect.add_argument('--limit', type=int, default=1)
    inspect.add_argument('--quality', choices=('Lowest', 'Highest', 'All'), default='Lowest',
                         help='Mesh LOD selection for USD (not landscape decimation)')
    args = parser.parse_args()
    if args.command == 'patch-cli':
        patch_cli(args.source.resolve())
    else:
        if args.limit < 1:
            parser.error('--limit must be positive')
        probe(args)


if __name__ == '__main__':
    main()
