"""Resolve a build-matched world scene and validate the stage list."""
import json
import os
from pathlib import Path, PureWindowsPath
import sys
import urllib.request


def select(artifacts, manifest, branch, repo_id):
    name = f'gateway-world-{manifest}'
    for artifact in sorted(artifacts, key=lambda a: a['id'], reverse=True):
        run = artifact.get('workflow_run') or {}
        if (artifact['name'] == name and not artifact['expired']
                and run.get('head_branch') == branch
                and run.get('head_repository_id') == repo_id):
            return artifact
    raise RuntimeError(f'No retained {name} from {branch}. A textured world export is missing.')


def resolve(manifest):
    if not manifest.isdecimal():
        raise ValueError('Expected a numeric client depot manifest')
    url = (f"{os.environ['GITHUB_API_URL']}/repos/{os.environ['GITHUB_REPOSITORY']}"
           f"/actions/artifacts?name=gateway-world-{manifest}&per_page=100")
    req = urllib.request.Request(url, headers={'Authorization': 'Bearer ' + os.environ['GH_TOKEN']})
    with urllib.request.urlopen(req, timeout=30) as response:
        artifacts = json.load(response)['artifacts']
    chosen = select(artifacts, manifest, os.environ['DEFAULT_BRANCH'],
                    int(os.environ['GITHUB_REPOSITORY_ID']))
    with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as output:
        print(f"artifact={int(chosen['id'])}", file=output)
        print(f"run={int(chosen['workflow_run']['id'])}", file=output)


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
    if sys.argv[1] == 'resolve':
        resolve(sys.argv[2])
    elif sys.argv[1] == 'inspect':
        print('format=' + source(Path(sys.argv[2])))
