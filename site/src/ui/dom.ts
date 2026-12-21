function element<T extends HTMLElement>(
    id: string,
    constructor: { new (): T },
): T {
    const node = document.getElementById(id);
    if (!(node instanceof constructor))
        throw new Error("Missing or invalid viewer control: " + id);
    return node;
}

const controls = {
    species: element("species", HTMLSelectElement),
    sex: element("sex", HTMLFieldSetElement),
    frame: element("frame", HTMLButtonElement),
    viewport: element("viewport", HTMLDivElement),
    status: element("status", HTMLDivElement),
    play: element("play", HTMLButtonElement),
    stand: element("stand", HTMLButtonElement),
    sit: element("sit", HTMLButtonElement),
    sleep: element("sleep", HTMLButtonElement),
    motion: element("motion", HTMLSelectElement),
    variant: element("variant", HTMLSelectElement),
    speed: element("speed", HTMLSelectElement),
    loop: element("loop", HTMLInputElement),
    current: element("current", HTMLSpanElement),
    scrub: element("scrub", HTMLInputElement),
    duration: element("duration", HTMLSpanElement),
    growthValue: element("growthValue", HTMLElement),
    growth: element("growth", HTMLInputElement),
    elderVariant: element("elderVariant", HTMLInputElement),
    pattern: element("pattern", HTMLSelectElement),
    skinVariation: element("skinVariation", HTMLSelectElement),
    skinThemeRow: element("skinThemeRow", HTMLLabelElement),
    skinTheme: element("skinTheme", HTMLSelectElement),
    skinColours: element("skinColours", HTMLDivElement),
    skinColourPicker: element("skinColourPicker", HTMLDivElement),
    customColourTab: element("customColourTab", HTMLButtonElement),
    paletteColourTab: element("paletteColourTab", HTMLButtonElement),
    customColourPanel: element("customColourPanel", HTMLDivElement),
    colourWheel: element("colourWheel", HTMLCanvasElement),
    colourWheelMarker: element("colourWheelMarker", HTMLSpanElement),
    colourBrightness: element("colourBrightness", HTMLInputElement),
    colourPreview: element("colourPreview", HTMLDivElement),
    colourHex: element("colourHex", HTMLInputElement),
    copyColour: element("copyColour", HTMLButtonElement),
    colourR: element("colourR", HTMLInputElement),
    colourG: element("colourG", HTMLInputElement),
    colourB: element("colourB", HTMLInputElement),
    paletteColourPanel: element("paletteColourPanel", HTMLDivElement),
    colourGradient: element("colourGradient", HTMLCanvasElement),
    colourGradientMarker: element("colourGradientMarker", HTMLSpanElement),
    colourGradientStatus: element("colourGradientStatus", HTMLElement),
    skinDefaultNote: element("skinDefaultNote", HTMLElement),
    skinCode: element("skinCode", HTMLTextAreaElement),
    copySkin: element("copySkin", HTMLButtonElement),
    skinCodeError: element("skinCodeError", HTMLSpanElement),
};

export function $<K extends keyof typeof controls>(
    id: K,
): (typeof controls)[K] {
    return controls[id];
}

export function setOptions(
    select: HTMLSelectElement,
    items: readonly (readonly [string, string])[],
    placeholder?: string,
) {
    select.replaceChildren();
    if (placeholder) select.add(new Option(placeholder, ""));
    for (const [value, label] of items) select.add(new Option(label, value));
    select.disabled = items.length === 0;
}

export function selectedFemale(): boolean {
    return (
        $("sex").querySelector<HTMLInputElement>(":checked")?.value === "female"
    );
}
