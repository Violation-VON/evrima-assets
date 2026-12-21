import type { CharacterModel } from "@evrima-assets/models";
// Extracted material parameters are linear RGB, not sRGB.
const fields = {
    body: "color4CyanLayer",
    flank: "color3BlueLayer",
    underbelly: "color2GreenLayer",
    markings: "color5MagentaLayer",
    maleDisplay: "color1RedLayer",
    detail: "color6YellowLayer",
    eyes: "colorIrisPrimary",
    teeth: "teethColor",
    mouth: "mouthColor",
    claws: "clawColor",
};
export type ColorName = keyof typeof fields;
export type RGB = [number, number, number];
export type Palette = Record<ColorName, RGB>;
export type ColorSelections = Partial<Record<ColorName, RGB>>;
export const colourNames = Object.keys(fields) as ColorName[];
export function materialPalette(entry: CharacterModel): ColorSelections {
    const defaults: ColorSelections = {};
    for (const key of colourNames) {
        const field = fields[key];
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
    return Object.fromEntries(
        colourNames.map((key) => [key, [...(defaults[key] ?? [1, 1, 1])]]),
    ) as Palette;
}
// Selected input values are independent of material defaults and visibility.
export function inputPalette(
    defaults: ColorSelections,
    selections: ColorSelections,
) {
    const palette = initialPalette(defaults);
    for (const key of colourNames)
        if (selections[key]) palette[key] = [...selections[key]!];
    return palette;
}
export function effectivePalette(
    defaults: ColorSelections,
    selections: ColorSelections,
    regions: ReadonlySet<string>,
) {
    const palette = initialPalette(defaults);
    for (const key of colourNames)
        if (regions.has(key) && selections[key])
            palette[key] = [...selections[key]!];
    return palette;
}
export function mergeSelections(
    selections: ColorSelections,
    colours: Record<string, RGB>,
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
