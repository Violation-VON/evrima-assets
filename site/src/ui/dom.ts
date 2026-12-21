type SelectId =
    | "species"
    | "motion"
    | "variant"
    | "speed"
    | "pattern"
    | "skinVariation"
    | "skinTheme";
type InputId =
    | "loop"
    | "scrub"
    | "growth"
    | "elderVariant"
    | "colourBrightness"
    | "colourHex"
    | "colourR"
    | "colourG"
    | "colourB";
type ButtonId =
    | "frame"
    | "play"
    | "stand"
    | "sit"
    | "sleep"
    | "customColourTab"
    | "paletteColourTab"
    | "copyColour"
    | "copySkin"
    | `skin-${string}`;
type ElementFor<I extends string> = I extends SelectId
    ? HTMLSelectElement
    : I extends InputId
      ? HTMLInputElement
      : I extends ButtonId
        ? HTMLButtonElement
        : I extends "sex"
          ? HTMLFieldSetElement
          : I extends "skinCode"
            ? HTMLTextAreaElement
            : I extends "colourWheel" | "colourGradient"
              ? HTMLCanvasElement
              : HTMLElement;

export function $<I extends string>(id: I): ElementFor<I> {
    const element = document.getElementById(id);
    if (!element) throw new Error("Missing viewer control: " + id);
    return element as ElementFor<I>;
}

export function setOptions(
    select: HTMLSelectElement,
    items: Iterable<readonly [string, string]> & { length: number },
    placeholder?: string,
) {
    select.replaceChildren();
    if (placeholder) select.add(new Option(placeholder, ""));
    for (const [value, label] of items) select.add(new Option(label, value));
    select.disabled = items.length === 0;
}
