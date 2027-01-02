"""Validate the readable scene in the current job workspace."""
import json
from pathlib import Path, PureWindowsPath
import sys


def stages(root):
    root = root.resolve()
    files = json.loads((root / 'stages.json').read_text(encoding='utf-8-sig'))
    if not isinstance(files, list) or not files:
        raise ValueError('Expected a non-empty list of world stages')
    paths = []
    for name in files:
        if not isinstance(name, str) or PureWindowsPath(name).anchor or '\\' in name:
            raise ValueError(f'Invalid stage path {name!r}')
        path = (root / name).resolve()
        if (not path.is_relative_to(root) or not path.is_file()
                or path.suffix.lower() not in ('.usd', '.usda', '.usdc')):
            raise ValueError(f'Missing or invalid scene file {name}')
        paths.append(path)
    if len(set(paths)) != len(paths):
        raise ValueError('Duplicate world stages')
    return paths


def source(root):
    if (root / 'stages.json').is_file():
        stages(root)
        return 'usd'
    if (root / 'Mappings.usmap').is_file() and (root / 'TheIsle/Content').is_dir():
        if any(f.suffix.lower() in {'.pak', '.utoc', '.ucas'} for f in root.rglob('*')):
            raise ValueError('Only loose package files are supported')
        if any((root / 'TheIsle/Content').rglob('*.umap')):
            return 'loose'
    raise ValueError('Expected USD stages or loose world packages with mappings')


if __name__ == '__main__':
    print('format=' + source(Path(sys.argv[1])))
