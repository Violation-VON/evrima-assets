import type { CharacterModel, SkinTheme } from "@evrima-assets/models";
import { colorNameForSection } from "./palette";
import type { RGB, ColorName, ColorSelections } from "./palette";

interface SkinCodeHeader {
    species: string;
    pattern: number;
    variation: number;
    theme: number;
}

export interface SkinCode extends SkinCodeHeader {
    colours: ColorSelections;
    alpha: Partial<Record<ColorName, string>>;
}

// The code serializes the selected theme's native color sections in reverse
// table order, not a fixed sequence of material parameters. The game-exported
// Maiasaura310766651FF422B39FF matches the Underbelly and Body palette pixels,
// respectively, for the two-section Pattern4 default theme.
export function skinCodeSections(theme: SkinTheme): ColorName[] {
    const sections = theme.value.colorsBySection.map(({ key }) => {
        const name = colorNameForSection(key);
        if (!name) throw new Error("Unsupported native color section: " + key);
        return name;
    });
    if (!sections.length || new Set(sections).size !== sections.length)
        throw new Error("Invalid native color section list");
    return sections.reverse();
}

const toLinear = (v: number) =>
    v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
const toSrgb = (v: number) =>
    v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
const byte = (v: number) =>
    Math.round(Math.max(0, Math.min(1, v)) * 255)
        .toString(16)
        .padStart(2, "0")
        .toUpperCase();
const digit = (v: number) => Number.isInteger(v) && v >= 0 && v <= 9;

function decodeColour(block: string): RGB {
    const channel = (i: number) =>
        toLinear(parseInt(block.slice(i, i + 2), 16) / 255);
    return [channel(0), channel(2), channel(4)];
}

function encodeColour(rgb: RGB, alpha: string) {
    if (!rgb.every(Number.isFinite) || !/^[0-9a-f]{2}$/i.test(alpha))
        throw new Error("Invalid skin color");
    return (
        rgb.map((v) => byte(toSrgb(Math.max(0, Math.min(1, v))))).join("") +
        alpha.toUpperCase()
    );
}

export function decodeSkinCode(
    input: string,
    entries: readonly CharacterModel[],
): SkinCode {
    const match = input
        .trim()
        .match(/^([A-Za-z]+)(\d)(\d)(\d)((?:[0-9a-f]{8})+)$/i);
    if (!match) throw new Error("Invalid native skin code");
    const [, speciesName, p, v, t, payload] = match;
    if (!speciesName || !p || !v || !t || !payload)
        throw new Error("Invalid native skin code");
    const pattern = Number(p),
        variation = Number(v),
        theme = Number(t);
    if (variation > 2)
        throw new Error("Pattern variation must be between 0 and 2");
    const entry = entries.find(
        (model) => model.name.toLowerCase() === speciesName.toLowerCase(),
    );
    if (!entry) throw new Error("Unknown species: " + speciesName);
    const nativeTheme = entry.skinPatterns?.find(
        (item) => item.nativeIndex === pattern,
    )?.themes[theme];
    if (!nativeTheme)
        throw new Error("Unknown native pattern or theme for " + entry.name);
    const sections = skinCodeSections(nativeTheme);
    const blocks = payload.toUpperCase().match(/.{8}/g) ?? [];
    if (blocks.length !== sections.length)
        throw new Error(
            "Expected " +
                sections.length +
                " color blocks for this pattern and theme, got " +
                blocks.length +
                ".",
        );
    const colours: ColorSelections = {};
    const alpha: SkinCode["alpha"] = {};
    for (const [i, name] of sections.entries()) {
        const block = blocks[i];
        if (!block) throw new Error("Missing native color block: " + name);
        colours[name] = decodeColour(block);
        alpha[name] = block.slice(6, 8);
    }
    return { species: entry.name, pattern, variation, theme, colours, alpha };
}

export function encodeSkinCode(
    { species, pattern, variation, theme, colours, alpha }: SkinCode,
    nativeTheme: SkinTheme,
): string {
    if (
        !/^[A-Za-z]+$/.test(species) ||
        ![pattern, variation, theme].every(digit) ||
        variation > 2
    )
        throw new Error("Invalid skin-code header");
    const blocks = skinCodeSections(nativeTheme).map((name) => {
        const color = colours[name];
        if (!color) throw new Error("Missing native skin color: " + name);
        return encodeColour(color, alpha[name] ?? "FF");
    });
    return species + pattern + variation + theme + blocks.join("");
}
