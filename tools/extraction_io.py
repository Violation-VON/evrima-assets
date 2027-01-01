"""Shared extraction process and file handling."""
import hashlib
import json
from pathlib import Path
import re
import subprocess

HEX = re.compile(r'(?i)(?<![0-9a-f])(?:0x)?[0-9a-f]{64}(?![0-9a-f])')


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
