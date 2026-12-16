"""Minify JSON exports without altering string, number or other JSON tokens."""
import argparse
import hashlib
import json
from pathlib import Path
import re

TOKENS = re.compile(rb'"(?:[^"\\]+|\\.)*"|[ \t\r\n]+')


def compact(raw):
    return TOKENS.sub(lambda m: m[0] if m[0].startswith(b'"') else b'', raw.removeprefix(b'\xef\xbb\xbf'))


def optimise(stage, manifest_path):
    manifest = json.loads(manifest_path.read_text(encoding='utf-8'))
    saved = 0
    for item in manifest['files']:
        path = stage / item['path']
        if path.suffix.lower() != '.json':
            continue
        raw = path.read_bytes()
        if len(raw) != item['bytes'] or hashlib.sha256(raw).hexdigest() != item['sha256']:
            raise ValueError(f'Export checksum mismatch: {path}')
        data = compact(raw)
        if len(data) * 10 > len(raw) * 9:
            continue
        # The token-preserving transformation also preserves numeric precision.
        if json.loads(data) != json.loads(raw.decode('utf-8-sig')):
            raise ValueError(f'JSON content changed: {path}')
        path.write_bytes(data)
        item['bytes'] = len(data)
        item['sha256'] = hashlib.sha256(data).hexdigest()
        saved += len(raw) - len(data)
    if saved:
        manifest_path.write_text(json.dumps(manifest, indent=2, sort_keys=True, ensure_ascii=False)+'\n',
                                 encoding='utf-8', newline='\n')
    print(f'Lossless JSON optimisation saved {saved:,} bytes', flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('stage', type=Path)
    parser.add_argument('manifest', type=Path)
    args = parser.parse_args()
    optimise(args.stage, args.manifest)
