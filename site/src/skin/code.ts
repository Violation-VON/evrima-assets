import type { RGB } from "./palette";
interface EncodeSkinCode {
    species: string;
    pattern: number;
    variation: number;
    theme: number;
    colours: Record<string, RGB>;
    alpha?: Record<string, string>;
    extra?: string[];
    extraNames?: string[] | null;
}
export interface SkinCode extends EncodeSkinCode {
    alpha: Record<string, string>;
    extra: string[];
    extraNames: string[] | null;
    unknownExtras: boolean;
}
// Publicly documented Evrima skin-code structure:
// species + pattern digit + variation digit + theme digit + RRGGBBAA blocks.
// Base order is invariant; optional sections precede it in reverse UI order.
// References: basic-experimental/The-Isle-Skin-Creator (index.html), Ultr4Dev/dino-game (README).
// The current game may add pattern/theme-specific sections. Do not guess their meaning.
const base = ["underbelly", "body", "flank", "markings", "maleDisplay"];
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
    return [0, 2, 4].map((i) =>
        toLinear(parseInt(block.slice(i, i + 2), 16) / 255),
    ) as RGB;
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
    const pattern = Number(p),
        variation = Number(v),
        theme = Number(t);
    if (variation > 2) throw Error("Pattern variation must be between 0 and 2");
    const blocks = payload.toUpperCase().match(/.{8}/g)!,
        extra = blocks.slice(0, -5);
    const mapped: string[] | null = extra.length ? null : [];
    const names = [...extra.map((_, i) => "extra" + i), ...base];
    const colours: Record<string, RGB> = {},
        alpha: Record<string, string> = {};
    names.forEach((name, i) => {
        colours[name] = decodeColour(blocks[i]);
        alpha[name] = blocks[i].slice(6, 8);
    });
    return {
        species,
        pattern,
        variation,
        theme,
        colours,
        alpha,
        extra,
        extraNames: mapped,
        unknownExtras: !mapped && extra.length > 0,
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
            : names.map((name) =>
                  encodeColour(colours[name], alpha[name] ?? "FF"),
              );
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
