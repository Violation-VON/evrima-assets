"""Write the TypeScript package data from the extracted snapshot."""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HEADER = "// Generated from extracted game data. Do not edit by hand.\n\n"


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def literal(value):
    return json.dumps(value, ensure_ascii=False, indent=4, allow_nan=False)


def zone_literal(value, indent=4, sort_keys=False):
    # Keep each coordinate tuple on one line for compact, point-by-point diffs.
    number = r"-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?"
    pattern = rf"\[\s*({number}),\s*({number}),\s*({number})\s*\]"
    return re.sub(pattern, r"[\1, \2, \3]", json.dumps(value, ensure_ascii=False, indent=indent, sort_keys=sort_keys, allow_nan=False))


def write(path, content):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")


def data_literal(value):
    # Serialize the extracted diet strings as their corresponding enum members.
    return re.sub(r'("diet": )"(herbivore|omnivore|carnivore)"',
                  lambda match: match[1] + "Diet." + match[2].upper(), literal(value))


def generate_data(data, output):
    src = output / "src"
    write(src / "characters.ts", HEADER + """export const enum Diet {
    HERBIVORE = "herbivore",
    OMNIVORE = "omnivore",
    CARNIVORE = "carnivore",
}

export interface Character {
    name: string;
    diet: Diet;
}

export const characters = """ + data_literal(data["characters"]) + " satisfies Record<string, Character>;\n")
    write(src / "mutations.ts", HEADER + """import { Diet } from "./characters.js";

export interface Mutation {
    description: string;
    diet: Diet | "any";
    exceptional: boolean;
    femaleOnly: boolean;
    requiresUnlock: boolean;
    values: [number, number, number];
}

export const mutations = """ + data_literal(data["mutations"]) + " satisfies Record<string, Mutation>;\n")
    zones = {
        "migrationZones": data["migration"],
        "patrolZones": data["patrol"],
        "sanctuaries": data["sanctuaries"],
    }
    write(src / "zones.ts", HEADER + """export type Vector = [x: number, y: number, z: number];

export interface Rotation {
    pitch: number;
    yaw: number;
    roll: number;
}

export interface Sphere {
    type: "sphere";
    center: Vector;
    radius: number;
}

export interface Box {
    type: "box";
    center: Vector;
    halfExtent: Vector;
    rotation: Rotation;
}

export interface Polygon {
    type: "polygon";
    points: Vector[];
}

export type Zone = Sphere | Box | Polygon;

""" + "\n".join(f"export const {name} = {zone_literal(value)} satisfies Record<string, Zone>;\n"
                 for name, value in zones.items()))
    write(output / "zones.json", zone_literal(zones) + "\n")


def schema_keys(mapping):
    """Lowercase the first character of fixed schema fields, not native parameter names."""
    return {key[0].lower() + key[1:]: value for key, value in mapping.items()}


def model_fields(model):
    model = dict(model)
    for field in ("eyeColors", "skinColors"):
        model[field] = {
            key: {channel.lower(): value[channel] for channel in ("R", "G", "B", "A")}
            for key, value in model[field].items()
        }
    growth = model["nativeGrowth"]
    if growth is not None:
        model["nativeGrowth"] = {**growth, "curve": [schema_keys(key) for key in growth["curve"]]}
    curves = model["scaleCurves"]
    if curves is not None:
        model["scaleCurves"] = {name: [schema_keys(key) for key in curve] for name, curve in curves.items()}
    graph = model["animationGraph"]
    model["animationGraph"] = {**graph, "blendSpaces": [
        {**blend, "interpolation": [schema_keys(value) for value in blend["interpolation"]]}
        for blend in graph["blendSpaces"]
    ]}
    model["skinPatterns"] = [
        {**pattern, "themes": [
            {"key": theme["Key"], "value": {"colorsBySection": [
                schema_keys(section) for section in theme["Value"]["ColorsBySection"]
            ]}}
            for theme in pattern["themes"]
        ]}
        for pattern in model["skinPatterns"]
    ]
    return model


def ident(value):
    if not re.fullmatch(r"[a-z0-9_]+(?:-[a-z0-9_]+)*", value):
        raise ValueError(f"Unexpected model or animation-bank identifier: {value}")
    return value


def generate_models(manifest, output):
    src = output / "src"
    banks = manifest["shared"]["animationBanks"]
    models = {entry["id"]: entry for entry in manifest["species"]}
    if len(models) != len(manifest["species"]):
        raise ValueError("Duplicate character model ID")
    # These directories contain generated snapshot modules only.
    for directory in (src / "characters", src / "animations"):
        directory.mkdir(parents=True, exist_ok=True)
        for previous in directory.glob("*.ts"):
            previous.unlink()
    imports = []
    bank_entries = []
    model_entries = []
    for bank, animations in sorted(banks.items()):
        bank = ident(bank)
        write(src / "animations" / f"{bank}.ts", HEADER +
              'import type { Animation } from "../models.js";\n\n' +
              f"export const animations: Animation[] = {literal(animations)};\n")
        alias = "bank_" + bank.replace("-", "_")
        imports.append(f'import {{ animations as {alias} }} from "./animations/{bank}.js";')
        bank_entries.append(f'    "{bank}": {alias},')
    for key, model in sorted(models.items()):
        key = ident(key)
        bank = ident(model["animationBank"])
        if bank not in banks:
            raise ValueError(f"Missing animation bank for {key}")
        value = literal(model_fields(model)).removesuffix("\n}") + ',\n    "animations": animations\n}'
        write(src / "characters" / f"{key}.ts", HEADER +
              'import type { CharacterModel } from "../models.js";\n' +
              f'import {{ animations }} from "../animations/{bank}.js";\n\n' +
              f"export const model: CharacterModel = {value};\n")
        imports.append(f'import {{ model as model_{key} }} from "./characters/{key}.js";')
        model_entries.append(f'    "{key}": model_{key},')
    write(src / "characters.ts", HEADER + 'import type { Animation, CharacterModel, Texture } from "./models.js";\n' +
          "\n".join(imports) + "\n\n" +
          "export const animationBanks = {\n" + "\n".join(bank_entries) + "\n} satisfies Record<string, Animation[]>;\n\n" +
          f"export const sharedTextures: Texture[] = {literal(manifest['shared']['textures'])};\n\n" +
          "export const models = {\n" + "\n".join(model_entries) + "\n} satisfies Record<string, CharacterModel>;\n")


def generate(stage: Path, manifest_path: Path, packages: Path = ROOT / "packages"):
    manifest = read(manifest_path)
    data = {key: read(stage / value) for key, value in manifest["data"].items()}
    generate_data(data, packages / "data")
    generate_models(manifest, packages / "models")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", type=Path)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--packages", type=Path, default=ROOT / "packages")
    args = parser.parse_args()
    generate(args.stage, args.manifest, args.packages)
