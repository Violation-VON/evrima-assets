import type { CharacterModel } from "@evrima-assets/models";
// Extracted material parameters are linear RGB, not sRGB.
const fields = [
    ["body", "color4CyanLayer"],
    ["flank", "color3BlueLayer"],
    ["underbelly", "color2GreenLayer"],
    ["markings", "color5MagentaLayer"],
    ["maleDisplay", "color1RedLayer"],
    ["detail", "color6YellowLayer"],
    ["eyes", "colorIrisPrimary"],
    ["teeth", "teethColor"],
    ["mouth", "mouthColor"],
    ["claws", "clawColor"],
] as const;
export type ColorName = (typeof fields)[number][0];
export type RGB = [number, number, number];
export type Palette = Record<ColorName, RGB>;
const sectionNames: Readonly<Partial<Record<string, ColorName>>> = {
    "male display": "maleDisplay",
    markings: "markings",
    flank: "flank",
    body: "body",
    underbelly: "underbelly",
    teeth: "teeth",
    mouth: "mouth",
    claws: "claws",
    accents: "detail",
    accent: "detail",
    detail: "detail",
    eyes: "eyes",
};

export function colorNameForSection(section: string): ColorName | undefined {
    return sectionNames[section.toLowerCase()];
}

export type ColorSelections = Partial<Record<ColorName, RGB>>;
export const colourNames = fields.map(([name]) => name);
export function materialPalette(entry: CharacterModel): ColorSelections {
    const defaults: ColorSelections = {};
    for (const [key, field] of fields) {
        const c =
            key === "eyes"
                ? entry.eyeColors?.[field]
                : entry.skinColors?.[field];
        if (c && [c.r, c.g, c.b].every(Number.isFinite))
            defaults[key] = [c.r, c.g, c.b];
    }
    return defaults;
}
// White is a neutral render value when native parameters are unavailable.
export function initialPalette(defaults: ColorSelections): Palette {
    const color = (key: ColorName): RGB => [...(defaults[key] ?? [1, 1, 1])];
    return {
        body: color("body"),
        flank: color("flank"),
        underbelly: color("underbelly"),
        markings: color("markings"),
        maleDisplay: color("maleDisplay"),
        detail: color("detail"),
        eyes: color("eyes"),
        teeth: color("teeth"),
        mouth: color("mouth"),
        claws: color("claws"),
    };
}
// Selected input values are independent of material defaults and visibility.
export function inputPalette(
    defaults: ColorSelections,
    selections: ColorSelections,
) {
    const palette = initialPalette(defaults);
    for (const key of colourNames) {
        const value = selections[key];
        if (value) palette[key] = [...value];
    }
    return palette;
}
export function effectivePalette(
    defaults: ColorSelections,
    selections: ColorSelections,
    regions: ReadonlySet<string>,
) {
    const palette = initialPalette(defaults);
    for (const key of colourNames) {
        const value = selections[key];
        if (regions.has(key) && value) palette[key] = [...value];
    }
    return palette;
}
export function mergeSelections(
    selections: ColorSelections,
    colours: ColorSelections,
    regions: ReadonlySet<string>,
) {
    for (const key of colourNames) {
        const value = colours[key];
        if (
            regions.has(key) &&
            Array.isArray(value) &&
            value.length === 3 &&
            value.every(Number.isFinite)
        )
            selections[key] = [...value];
    }
}
