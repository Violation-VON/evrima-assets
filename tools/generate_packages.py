"""Generate typed npm data directly from the published extraction snapshot."""
from __future__ import annotations

import argparse
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def literal(value):
    return json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False)


def generate(stage: Path, manifest_path: Path, output: Path):
    manifest = read(manifest_path)
    data = {key: read(stage / value) for key, value in manifest["data"].items()}
    output.mkdir(parents=True, exist_ok=True)
    roster = data["characters"]
    models = {entry["id"]: entry for entry in manifest["species"]}
    banks = manifest["shared"]["animationBanks"]
    if len(models) != len(manifest["species"]):
        raise ValueError("Duplicate character model ID")
    if set(models) - set(roster):
        raise ValueError(f"Unmatched model IDs: {sorted(set(models) - set(roster))}")
    # Reference the shared animation bank rather than copying all clips per model.
    entries = []
    for key, character in sorted(roster.items()):
        model = models.get(key)
        if model is None:
            value = literal(character)
        else:
            bank = model["animationBank"]
            if bank not in banks:
                raise ValueError(f"Missing animation bank for {key}")
            combined = {**model, **character}
            value = literal(combined)[:-1] + f',\n  "animations": animationBankData[{json.dumps(bank)}]\n' + '}'
        entries.append(f"  {json.dumps(key)}: {value}")
    character_text = (
        "import type { Animation, Character, Texture } from '../characters.js';\n"
        f"export const animationBankData: Record<string, Animation[]> = {literal(banks)};\n"
        f"export const sharedTextureData: Texture[] = {literal(manifest['shared']['textures'])};\n"
        "export const characterData: Record<string, Character> = {\n"
        + ",\n".join(entries) + "\n};\n"
    )
    (output / "characters.ts").write_text(character_text, encoding="utf-8", newline="\n")
    (output / "mutations.ts").write_text(
        "import type { Mutation } from '../mutations.js';\n"
        f"export const mutationData: Record<string, Mutation> = {literal(data['mutations'])};\n",
        encoding="utf-8", newline="\n")
    (output / "zones.ts").write_text(
        "import type { Zone } from '../zones.js';\n"
        + "".join(f"export const {name}Data: Record<string, Zone> = {literal(data[key])};\n"
                  for name, key in (("migration", "migration"), ("patrol", "patrol"), ("sanctuary", "sanctuaries"))),
        encoding="utf-8", newline="\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", type=Path)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--output", type=Path, default=ROOT / "packages/meta/src/generated")
    args = parser.parse_args()
    generate(args.stage, args.manifest, args.output)
