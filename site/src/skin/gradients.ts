import { canvasContext } from "../ui/canvas";
import type { RGB } from "./palette";
import { displayFromLinear, linearFromDisplay, mapRGB } from "./colors";

/** A gradient becomes cacheable only when its decoded pixel data exists. */
export class GradientBank {
    private readonly loaded = new Map<string, ImageData>();
    private readonly pending = new Map<string, Promise<ImageData | null>>();

    get(url: string): ImageData | undefined {
        return this.loaded.get(url);
    }

    load(url: string): Promise<ImageData | null> {
        const loaded = this.loaded.get(url);
        if (loaded) return Promise.resolve(loaded);
        const pending = this.pending.get(url);
        if (pending) return pending;
        const request = new Promise<ImageData>((resolve, reject) => {
            const image = new Image();
            image.onload = () => {
                try {
                    const canvas = document.createElement("canvas");
                    canvas.width = image.naturalWidth;
                    canvas.height = image.naturalHeight;
                    const context = canvasContext(canvas, {
                        willReadFrequently: true,
                    });
                    context.drawImage(image, 0, 0);
                    resolve(
                        context.getImageData(0, 0, canvas.width, canvas.height),
                    );
                } catch (error) {
                    reject(error);
                }
            };
            image.onerror = () =>
                reject(new Error("Palette image unavailable: " + url));
            image.src = url;
        })
            .then((pixels) => {
                this.loaded.set(url, pixels);
                return pixels;
            })
            .catch((error) => {
                console.warn("Palette could not be sampled", url, error);
                return null;
            })
            .finally(() => this.pending.delete(url));
        this.pending.set(url, request);
        return request;
    }

    preload(urls: Iterable<string>) {
        for (const url of new Set(urls)) void this.load(url);
    }
}

export function pixelColor(pixels: ImageData, index: number): RGB | null {
    const [red, green, blue] = pixels.data.subarray(index, index + 3);
    return red === undefined || green === undefined || blue === undefined
        ? null
        : linearFromDisplay([red / 255, green / 255, blue / 255]);
}

// Project to a real gradient sample, using display-space RGB distance.
export function nearestSample(pixels: ImageData, rgb: RGB) {
    const target = mapRGB(displayFromLinear(rgb), (v) => v * 255);
    const { data, width, height } = pixels;
    let best = -1,
        minimum = Infinity;
    for (let i = 0; i < data.length; i += 4) {
        const r = data[i],
            g = data[i + 1],
            b = data[i + 2],
            alpha = data[i + 3];
        if (r === undefined || g === undefined || b === undefined || !alpha)
            continue;
        const distance =
            (r - target[0]) ** 2 + (g - target[1]) ** 2 + (b - target[2]) ** 2;
        if (distance < minimum) {
            best = i;
            minimum = distance;
            if (distance < 1e-8) break;
        }
    }
    const colour = pixelColor(pixels, best);
    if (best < 0 || !colour) return null;
    const pixel = best / 4;
    return {
        colour,
        x: ((pixel % width) + 0.5) / width,
        y: (Math.floor(pixel / width) + 0.5) / height,
        distance: minimum,
    };
}
