"""Discover Gateway world partitions and export their shared USD assets."""
import json
import os
from pathlib import Path
import re
import subprocess
import sys

ROOT = 'TheIsle/Content/TheIsle/Maps/Game/Gateway/Gateway.umap'


def packages(listing):
    paths = {line.strip().replace('\\', '/') for line in listing.splitlines()}
    paths = sorted(p for p in paths if re.fullmatch(r'[\w./ -]+\.umap', p, re.I)
                   and p.startswith(ROOT.rsplit('/', 1)[0] + '/')
                   and '..' not in p.split('/'))
    if ROOT not in paths or len(paths) < 2:
        raise RuntimeError('Gateway root or streaming cells missing')
    return [ROOT] + [p for p in paths if p != ROOT]


def export(work):
    cfg = json.loads((Path(__file__).parents[1] / 'config.json').read_text())
    out = work / 'scene'
    out.mkdir(exist_ok=True)
    cli = work.parent / 'evrima-cli' / 'CUE4Parse.CLI.exe'
    args = [cli, '-i', work / 'client/TheIsle/Content/Paks', '-g', cfg['engine'],
            '-m', work / 'Mappings.usmap']
    key = os.environ.pop('EVRIMA_CLIENT_KEY', '').strip()
    if key:
        args.extend(['-k', key])
    os.environ['GATEWAY_REUSE_EXPORTS'] = '1'

    def invoke(options):
        # Keep process arguments and exporter output out of Actions logs.
        try:
            proc = subprocess.run(args + options, cwd=cli.parent, timeout=3600,
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                  encoding='utf-8', errors='replace')
        except subprocess.TimeoutExpired:
            raise RuntimeError('World converter timed out') from None
        if proc.returncode:
            raise RuntimeError(f'World converter exited with {proc.returncode}')
        return proc.stdout

    selected = packages(invoke(['-l', '-f', 'auto', '-p', '*.umap']))
    stages = []
    batches = [selected[:1]] + [selected[i:i+48] for i in range(1, len(selected), 48)]
    for i, batch in enumerate(batches):
        print(f'World batch {i+1}/{len(batches)} ({len(batch)} packages)', flush=True)
        listing = work / 'packages.txt'
        listing.write_text('\n'.join(batch) + '\n', encoding='utf-8')
        invoke(['-c', listing, '-o', out, '-y', '-f', 'world', '--mesh-format', 'USD',
                '--mesh-quality', 'Highest', '--nanite-format', 'NaniteOnly',
                '--export-materials', 'true', '--texture-format', 'PNG'])
        for name in batch:
            path = Path(name)
            options = [path.with_suffix('.usda'), path.with_suffix('') / 'Gateway.usda']
            stage = next((p for p in options if (out / p).is_file()), None)
            if not stage:
                raise RuntimeError(f'Missing world stage for {name}')
            stages.append(stage.as_posix())
    (out / 'stages.json').write_text(json.dumps(stages), encoding='utf-8')


if __name__ == '__main__':
    export(Path(sys.argv[1]).resolve())
