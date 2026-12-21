import * as THREE from "three";
import type { RGB } from "./palette";

export type HSL = [hue: number, saturation: number, lightness: number];
export const clamp = (value: number) => Math.max(0, Math.min(1, value));
export const hue = (value: number) => ((value % 1) + 1) % 1;
export function mapRGB(rgb: RGB, transform: (value: number) => number): RGB {
    return [transform(rgb[0]), transform(rgb[1]), transform(rgb[2])];
}
export function hslToRgb([h, s, l]: HSL): RGB {
    const a = s * Math.min(l, 1 - l);
    const channel = (n: number) => {
        const k = (n + 12 * h) % 12;
        return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return [channel(0), channel(8), channel(4)];
}
export function rgbToHsl([r, g, b]: RGB, previousHue = 0): HSL {
    const max = Math.max(r, g, b),
        min = Math.min(r, g, b),
        d = max - min,
        l = (max + min) / 2;
    let h = previousHue;
    if (d)
        h = hue(
            (max === r
                ? (g - b) / d
                : max === g
                  ? (b - r) / d + 2
                  : (r - g) / d + 4) / 6,
        );
    return [h, d ? clamp(d / (1 - Math.abs(2 * l - 1))) : 0, l];
}
export function colorTuple(color: THREE.Color): RGB {
    return [color.r, color.g, color.b];
}
export const linearFromDisplay = (rgb: RGB): RGB =>
    colorTuple(new THREE.Color().setRGB(...rgb, THREE.SRGBColorSpace));
export const displayFromLinear = (rgb: RGB): RGB =>
    mapRGB(colorTuple(new THREE.Color(...rgb).convertLinearToSRGB()), clamp);
export const hexFromLinear = (rgb: RGB) =>
    "#" + new THREE.Color(...rgb).getHexString().toUpperCase();
export const linearFromHex = (hex: string): RGB =>
    colorTuple(new THREE.Color(hex));
