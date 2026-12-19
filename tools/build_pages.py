"""Package the viewer and its dependencies from the extracted asset library."""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path
import shutil

from asset_metadata import read_json

ROOT = Path(__file__).resolve().parent.parent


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

    # The published manifest already contains all browser-facing metadata.
    shutil.copytree(stage, dest / 'assets')
    def url(path):
        return (Path('assets') / path).as_posix()
    def texture_entry(texture):
        return {**texture, 'path': url(texture['path'])}
    catalog = {
        'build_id': manifest['build_id'],
        'server_build_id': manifest['server_build_id'],
        'animation_count': manifest['animation_count'],
        'client_manifest': manifest['client_manifest'],
        'viewer_revision': os.environ.get('EVRIMA_VIEWER_FINGERPRINT', os.environ.get('GITHUB_SHA', 'local')),
        'extraction_fingerprint': manifest.get('extraction_fingerprint'),
        'data': {key: url(path) for key, path in manifest.get('data', {}).items()},
        'shared': {
            'textures': [texture_entry(texture) for texture in manifest['shared']['textures']],
            'animationBanks': {bank: [{**clip, 'path': url(clip['path'])} for clip in clips]
                               for bank, clips in manifest['shared']['animationBanks'].items()},
        },
        'species': [{**entry, 'model': url(entry['model']),
                     'textures': [texture_entry(texture) for texture in entry['textures']]}
                    for entry in manifest['species']],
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
