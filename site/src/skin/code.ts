import type { RGB, ColorName, ColorSelections } from "./palette";
const base = [
    "underbelly",
    "body",
    "flank",
    "markings",
    "maleDisplay",
] as const;
type BaseName = (typeof base)[number];
type SkinColors = Record<BaseName, RGB> & ColorSelections;
interface EncodeSkinCode {
    species: string;
    pattern: number;
    variation: number;
    theme: number;
    colours: SkinColors;
    alpha?: Partial<Record<ColorName, string>>;
    extra?: string[];
    extraNames?: ColorName[] | null;
}
export interface SkinCode extends EncodeSkinCode {
    alpha: Partial<Record<ColorName, string>>;
    extra: string[];
    extraNames: ColorName[] | null;
}
// Publicly documented Evrima skin-code structure:
// species + pattern digit + variation digit + theme digit + RRGGBBAA blocks.
// Base order is invariant; optional sections precede it in reverse UI order.
// References: basic-experimental/The-Isle-Skin-Creator (index.html), Ultr4Dev/dino-game (README).
// The current game may add pattern/theme-specific sections. Do not guess their meaning.
const toLinear = (v: number) =>
    v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
const toSrgb = (v: number) =>
    v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
const byte = (v: number) =>
    Math.round(Math.max(0, Math.min(1, v)) * 255)
        .toString(16)
        .padStart(2, "0")
        .toUpperCase();
const validBlock = (v: unknown) =>
    typeof v === "string" && /^[0-9a-f]{8}$/i.test(v);
const digit = (v: number) => Number.isInteger(v) && v >= 0 && v <= 9;
function decodeColour(block: string): RGB {
    const channel = (i: number) =>
        toLinear(parseInt(block.slice(i, i + 2), 16) / 255);
    return [channel(0), channel(2), channel(4)];
}
function encodeColour(rgb: RGB, alpha = "FF") {
    if (!Array.isArray(rgb) || rgb.length !== 3 || !rgb.every(Number.isFinite))
        throw Error("Invalid linear RGB colour");
    return (
        rgb.map((v) => byte(toSrgb(Math.max(0, Math.min(1, v))))).join("") +
        byte(
            (Number.isFinite(Number.parseInt(alpha, 16))
                ? Number.parseInt(alpha, 16)
                : 255) / 255,
        )
    );
}
function decodeSkinCode(input: string): SkinCode {
    const match = input
        .trim()
        .match(/^([A-Za-z]+)(\d)(\d)(\d)((?:[0-9a-fA-F]{8}){5,10})$/);
    if (!match)
        throw Error(
            "Invalid native skin code: expected species, three digits and 5–10 RGBA blocks.",
        );
    const [, species, p, v, t, payload] = match;
    if (!species || !p || !v || !t || !payload)
        throw new Error("Invalid native skin code");
    const pattern = Number(p),
        variation = Number(v),
        theme = Number(t);
    if (variation > 2) throw Error("Pattern variation must be between 0 and 2");
    const blocks = payload.toUpperCase().match(/.{8}/g) ?? [];
    const extra = blocks.slice(0, -5);
    const [underbelly, body, flank, markings, maleDisplay] = blocks.slice(-5);
    if (!underbelly || !body || !flank || !markings || !maleDisplay)
        throw new Error("Missing required native skin color blocks");
    const required = { underbelly, body, flank, markings, maleDisplay };
    const colours: SkinColors = {
        underbelly: decodeColour(underbelly),
        body: decodeColour(body),
        flank: decodeColour(flank),
        markings: decodeColour(markings),
        maleDisplay: decodeColour(maleDisplay),
    };
    const alpha: Partial<Record<ColorName, string>> = {};
    for (const name of base) alpha[name] = required[name].slice(6, 8);
    return {
        species,
        pattern,
        variation,
        theme,
        colours,
        alpha,
        extra,
        extraNames: extra.length ? null : [],
    };
}
function encodeSkinCode({
    species,
    pattern,
    variation,
    theme,
    colours,
    alpha = {},
    extra,
    extraNames,
}: EncodeSkinCode) {
    if (
        !/^[A-Za-z]+$/.test(species) ||
        ![pattern, variation, theme].every(digit) ||
        variation > 2
    )
        throw Error("Invalid skin-code header");
    const names = extraNames === undefined ? [] : extraNames;
    const prefix =
        names === null
            ? (extra ?? [])
            : names.map((name) => {
                  const color = colours[name];
                  if (!color)
                      throw new Error("Missing optional skin color: " + name);
                  return encodeColour(color, alpha[name] ?? "FF");
              });
    if (prefix.some((x) => !validBlock(x)) || prefix.length > 5)
        throw Error("Invalid extra colour blocks");
    return (
        species +
        pattern +
        variation +
        theme +
        [
            ...prefix,
            ...base.map((name) =>
                encodeColour(colours[name], alpha[name] ?? "FF"),
            ),
        ].join("")
    );
}

export { decodeSkinCode, encodeSkinCode };
