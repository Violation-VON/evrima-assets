import type { RGB } from "./palette";
import type { HSL } from "./colors";
import {
    clamp,
    hue,
    hslToRgb,
    rgbToHsl,
    linearFromDisplay,
    displayFromLinear,
    hexFromLinear,
    linearFromHex,
    mapRGB,
} from "./colors";
import { $ } from "../ui/dom";
import { canvasContext } from "../ui/canvas";
import { GradientBank, nearestSample, pixelColor } from "./gradients";

function drag(element: HTMLElement, callback: (event: PointerEvent) => void) {
    element.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;
        element.setPointerCapture(event.pointerId);
        callback(event);
    });
    element.addEventListener("pointermove", (event) => {
        if (element.hasPointerCapture(event.pointerId)) callback(event);
    });
}

export function createColourPicker(
    gradients: GradientBank,
    onChange: (rgb: RGB) => void,
    onModeChange: (paletteMode: boolean) => void,
) {
    const wheel = $("colourWheel"),
        marker = $("colourWheelMarker"),
        brightness = $("colourBrightness");
    const hex = $("colourHex"),
        preview = $("colourPreview"),
        gradient = $("colourGradient");
    const gradientMarker = $("colourGradientMarker"),
        gradientStatus = $("colourGradientStatus");
    const rgbFields = [$("colourR"), $("colourG"), $("colourB")] as const;
    const values = canvasContext(wheel);
    const samples = canvasContext(gradient, { willReadFrequently: true });
    const brightnessParent = brightness.parentElement;
    if (!brightnessParent) throw new Error("Missing brightness slider wrapper");
    const brightnessStyle = brightnessParent.style;
    const imageData = values.createImageData(wheel.width, wheel.height);
    let hsl: HSL = [0, 0, 1];
    let linear: RGB = [1, 1, 1];
    let gradientURL: string | null = null;
    let displayedGradient: ImageData | null = null;
    let request = 0;
    let enabled = false;
    let wheelLightness: number | null = null;
    // At half lightness, the wheel spans neutral grey to fully saturated hues.
    // The other lightness levels interpolate this image towards black or white.
    for (let y = 0; y < wheel.height; y++)
        for (let x = 0; x < wheel.width; x++) {
            const dx = ((x + 0.5) / wheel.width) * 2 - 1,
                dy = ((y + 0.5) / wheel.height) * 2 - 1;
            const s = clamp(Math.hypot(dx, dy)),
                i = (y * wheel.width + x) * 4;
            const rgb = hslToRgb([
                hue(Math.atan2(dy, dx) / (2 * Math.PI) + 0.25),
                s,
                0.5,
            ]);
            imageData.data.set(
                [...rgb.map((v) => Math.round(v * 255)), 255],
                i,
            );
        }
    function drawWheel(lightness: number) {
        if (wheelLightness === lightness) return;
        wheelLightness = lightness;
        values.putImageData(imageData, 0, 0);
        values.fillStyle = lightness < 0.5 ? "#000" : "#fff";
        values.globalAlpha = Math.abs(2 * lightness - 1);
        values.fillRect(0, 0, wheel.width, wheel.height);
        values.globalAlpha = 1;
    }

    function syncFields(skip: HTMLInputElement | null = null) {
        const value = hexFromLinear(linear);
        preview.style.backgroundColor = value;
        preview.setAttribute("aria-label", value);
        const angle = (hsl[0] - 0.25) * 2 * Math.PI;
        marker.style.left = 50 + 50 * hsl[1] * Math.cos(angle) + "%";
        marker.style.top = 50 + 50 * hsl[1] * Math.sin(angle) + "%";
        brightness.value = String(hsl[2]);
        brightnessStyle.setProperty(
            "--bright-colour",
            "rgb(" +
                hslToRgb([hsl[0], hsl[1], 0.5])
                    .map((v) => Math.round(v * 255))
                    .join(" ") +
                ")",
        );
        drawWheel(hsl[2]);
        if (skip !== hex) hex.value = value;
        for (const i of [0, 1, 2] as const)
            if (skip !== rgbFields[i])
                rgbFields[i].value = linear[i].toFixed(6);
    }
    function change(
        rgb: RGB,
        {
            fromHSL = false,
            skip = null,
            fromGradient = false,
        }: {
            fromHSL?: boolean;
            skip?: HTMLInputElement | null;
            fromGradient?: boolean;
        } = {},
    ) {
        linear = mapRGB(rgb, clamp);
        if (!fromHSL) hsl = rgbToHsl(displayFromLinear(linear), hsl[0]);
        if (!fromGradient) gradientMarker.hidden = true;
        syncFields(skip);
        onChange([...linear]);
    }
    function changeHSL(next: HSL) {
        hsl = next;
        change(linearFromDisplay(hslToRgb(hsl)), { fromHSL: true });
    }
    drag(wheel, (event) => {
        if (!enabled) return;
        const r = wheel.getBoundingClientRect(),
            dx = ((event.clientX - r.left) / r.width) * 2 - 1,
            dy = ((event.clientY - r.top) / r.height) * 2 - 1;
        changeHSL([
            hue(Math.atan2(dy, dx) / (2 * Math.PI) + 0.25),
            clamp(Math.hypot(dx, dy)),
            hsl[2],
        ]);
    });
    brightness.addEventListener("input", () => {
        if (enabled) changeHSL([hsl[0], hsl[1], Number(brightness.value)]);
    });
    hex.addEventListener("input", () => {
        const raw = hex.value.trim().replace(/^#/, "");
        if (/^[0-9a-f]{6}$/i.test(raw))
            change(linearFromHex("#" + raw), { skip: hex });
    });
    hex.addEventListener("blur", () => syncFields());
    $("copyColour").addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText(hexFromLinear(linear));
        } catch {
            hex.select();
        }
    });
    for (const i of [0, 1, 2] as const) {
        const field = rgbFields[i];
        field.addEventListener("input", () => {
            if (
                field.value.trim() === "" ||
                !Number.isFinite(field.valueAsNumber)
            )
                return;
            const next: RGB = [...linear];
            next[i] = clamp(field.valueAsNumber);
            change(next, { skip: field });
        });
        field.addEventListener("blur", () => syncFields());
    }
    const buttons = [$("customColourTab"), $("paletteColourTab")];
    function tab(index: number) {
        for (const [i, button] of buttons.entries())
            button.setAttribute("aria-selected", String(index === i));
        $("customColourPanel").hidden = index !== 0;
        $("paletteColourPanel").hidden = index !== 1;
    }
    buttons.forEach((button, index) =>
        button.addEventListener("click", () => {
            if (button.getAttribute("aria-selected") === "true") return;
            tab(index);
            onModeChange(index === 1);
        }),
    );
    tab(0);
    syncFields();
    drag(gradient, (event) => {
        if (!enabled || !displayedGradient) return;
        const r = gradient.getBoundingClientRect(),
            u = clamp((event.clientX - r.left) / r.width),
            v = clamp((event.clientY - r.top) / r.height);
        const x = Math.min(gradient.width - 1, Math.floor(u * gradient.width)),
            y = Math.min(gradient.height - 1, Math.floor(v * gradient.height));
        const colour = pixelColor(
            displayedGradient,
            (y * gradient.width + x) * 4,
        );
        if (!colour) return;
        gradientMarker.style.left = ((x + 0.5) / gradient.width) * 100 + "%";
        gradientMarker.style.top = ((y + 0.5) / gradient.height) * 100 + "%";
        gradientMarker.hidden = false;
        change(colour, { fromGradient: true });
    });
    function markGradient() {
        const sample = displayedGradient
            ? nearestSample(displayedGradient, linear)
            : null;
        gradientMarker.hidden = !sample || sample.distance > 1e-5;
        if (!gradientMarker.hidden && sample) {
            gradientMarker.style.left = sample.x * 100 + "%";
            gradientMarker.style.top = sample.y * 100 + "%";
        }
    }
    function setGradient(url: string | null) {
        if (url === gradientURL) return;
        gradientURL = url;
        displayedGradient = null;
        gradient.hidden = true;
        gradientMarker.hidden = true;
        const token = ++request;
        gradientStatus.textContent = url
            ? "Loading palette…"
            : "No gradient for this colour";
        if (!url) return;
        const draw = (pixels: ImageData | null) => {
            if (token !== request) return;
            if (!pixels) {
                gradientStatus.textContent = "Palette unavailable";
                return;
            }
            gradient.width = pixels.width;
            gradient.height = pixels.height;
            samples.putImageData(pixels, 0, 0);
            displayedGradient = pixels;
            gradient.hidden = false;
            gradientStatus.textContent = "";
            markGradient();
        };
        const cached = gradients.get(url);
        if (cached) draw(cached);
        else void gradients.load(url).then(draw);
    }
    return {
        setColour(rgb: RGB) {
            if (rgb.every((value, i) => value === linear[i])) return;
            linear = [...rgb];
            hsl = rgbToHsl(displayFromLinear(linear), hsl[0]);
            syncFields();
            markGradient();
        },
        setGradient,
        setEnabled(value: boolean, visible: boolean) {
            enabled = value;
            $("skinColourPicker").hidden = !visible;
        },
    };
}
