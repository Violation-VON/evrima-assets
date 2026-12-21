import type { CharacterModel, SkinTheme } from "@evrima-assets/models";
import type * as THREE from "three";
import { $, setOptions } from "../ui/dom";
import { colourNames, initialPalette, mergeSelections } from "./palette";
import type { ColorName, ColorSelections, RGB } from "./palette";
import { SkinPreview } from "./renderer";
import type { PreparedSkin } from "./renderer";
import { patterns } from "./patterns";
import { SkinSelection } from "./selection";
import { decodeSkinCode, encodeSkinCode } from "./code";
import type { SkinCode } from "./code";
import { createColourPicker } from "./color-picker";
import { GradientBank, nearestSample } from "./gradients";
import { hexFromLinear, linearFromHex } from "./colors";

interface SkinControllerOptions {
    entries: readonly CharacterModel[];
    assetURL: (path: string) => string;
}

interface PreviewSession {
    preview: SkinPreview;
    materials: ReadonlySet<THREE.MeshStandardMaterial> | null;
    prepared: PreparedSkin | null;
    pattern: number;
    revision: number;
}

export function createSkinController({
    entries,
    assetURL,
}: SkinControllerOptions) {
    // User-selected colors persist across species; native defaults belong to each selection.
    const selections: ColorSelections = {};
    let selection: SkinSelection | null = null;
    let session: PreviewSession | null = null;
    let importedCode: SkinCode | null = null;
    let editingCode = false;
    let female = false;
    let growth = 0.75;
    let paletteMode = false;
    let activeColor: ColorName | null = "body";
    const activeColors = new Set<ColorName>(["body"]);
    const swatches = new Map<
        ColorName,
        { button: HTMLButtonElement; dot: HTMLSpanElement }
    >();
    const colorEdits = new Map<ColorName, symbol>();
    const gradients = new GradientBank();
    let paletteRevision = 0;

    function dispose() {
        ++paletteRevision;
        session?.preview.dispose();
        session = null;
        selection = null;
    }

    async function prepare(renderer: THREE.WebGLRenderer) {
        const current = selection;
        if (!current)
            throw new Error("Select a species before preparing its skin");
        const preview = new SkinPreview(
            current.entry,
            renderer,
            assetURL,
            current.palette,
        );
        const next: PreviewSession = {
            preview,
            materials: null,
            prepared: null,
            pattern: current.index,
            revision: 0,
        };
        session = next;
        await preparePattern(next, current.index);
    }

    async function preparePattern(current: PreviewSession, pattern: number) {
        const revision = ++current.revision;
        const prepared = await current.preview.prepare(
            selection?.patterns[pattern],
        );
        if (session !== current || revision !== current.revision || !prepared)
            return;
        current.prepared = prepared;
        current.pattern = pattern;
        show();
    }

    function attach(materials: ReadonlySet<THREE.MeshStandardMaterial>) {
        if (!session || !selection) return;
        session.materials = materials;
        show();
        if (session.pattern !== selection.index) void applyPattern();
    }

    function setGrowth(value: number) {
        growth = value;
        session?.preview.setGrowth(value);
    }

    function setSex(value: boolean) {
        female = value;
        session?.preview.setSex(value);
        if (!selection || selection.female === value) return;
        selection.female = value;
        updateColorRegions();
        show();
        refreshCode();
    }

    function show() {
        if (!selection || !session?.materials || !session.prepared) return;
        session.preview.setSex(selection.female);
        session.preview.show(
            session.prepared,
            growth,
            session.materials,
            selection.palette,
        );
    }

    async function applyPattern() {
        if (!selection || !session) return;
        await preparePattern(session, selection.index);
    }

    function gradientURL(name: ColorName) {
        const path = selection?.gradientPath(name);
        return path ? assetURL(path) : null;
    }

    function syncColorInputs() {
        if (!selection) return;
        const inputs = selection.inputs;
        const available = selection.editableRegions();
        for (const key of activeColors)
            if (!available.has(key)) activeColors.delete(key);
        if (!activeColors.size) {
            const first = colourNames.find((key) => available.has(key));
            if (first) activeColors.add(first);
        }
        if (!activeColor || !activeColors.has(activeColor))
            activeColor = [...activeColors].at(-1) ?? null;
        for (const [key, { button, dot }] of swatches) {
            button.hidden = !available.has(key);
            dot.style.backgroundColor = hexFromLinear(inputs[key]);
            button.setAttribute("aria-pressed", String(activeColors.has(key)));
            button.dataset.primary = String(key === activeColor);
        }
        picker.setEnabled(!!activeColor, true);
        if (activeColor) {
            picker.setColour(inputs[activeColor]);
            picker.setGradient(gradientURL(activeColor));
        } else picker.setGradient(null);
    }

    function changed() {
        syncColorInputs();
        editingCode = false;
        refreshCode();
        show();
    }

    function fitPalette() {
        const revision = ++paletteRevision;
        const current = selection;
        if (!current?.paletteMode) return;
        const inputs = current.inputs;
        const pending: Promise<void>[] = [];
        let updated = false;
        for (const key of current.regions()) {
            const url = gradientURL(key);
            if (!url) continue;
            const previous = selections[key];
            const apply = (pixels: ImageData | null) => {
                if (
                    !pixels ||
                    revision !== paletteRevision ||
                    selection !== current ||
                    selections[key] !== previous
                )
                    return false;
                const sample = nearestSample(pixels, inputs[key]);
                if (!sample) return false;
                selections[key] = sample.colour;
                return true;
            };
            const cached = gradients.get(url);
            if (cached) updated = apply(cached) || updated;
            else
                pending.push(
                    gradients.load(url).then((pixels) => {
                        if (apply(pixels)) changed();
                    }),
                );
        }
        if (updated) changed();
        // Loading never blocks the live custom-color controls.
        void Promise.all(pending);
    }

    function updateColorRegions() {
        syncColorInputs();
        fitPalette();
    }

    function renderThemes() {
        if (!selection) return;
        const themes = selection.themes;
        setOptions(
            $("skinTheme"),
            themes.map((theme, i) => [String(i), theme.key]),
            themes.length ? undefined : "Unavailable",
        );
        $("skinTheme").value = String(selection.themeNumber);
        updateColorRegions();
    }

    function configure(
        entry: CharacterModel,
        isFemale: boolean,
        value: number,
    ) {
        female = isFemale;
        growth = value;
        selection = new SkinSelection(entry, selections, female, paletteMode);
        editingCode = false;
        const options = selection.patterns;
        setOptions(
            $("pattern"),
            options.map((p, i) => [String(i), p.name]),
        );
        for (const option of $("pattern").options)
            if (!options[Number(option.value)]?.adult) option.disabled = true;
        $("pattern").value = String(selection.index);
        $("skinDefaultNote").textContent = selection.defaults.body
            ? ""
            : "Native material colours unavailable; showing a neutral preview.";
        importedCode = null;
        $("skinVariation").value = String(selection.variation);
        gradients.preload(
            options.flatMap((p) =>
                (p.themes ?? []).flatMap((t) =>
                    t.value.colorsBySection
                        .filter((section) => section.texture)
                        .map((section) => assetURL(section.texture)),
                ),
            ),
        );
        renderThemes();
        refreshCode();
    }

    function selectColor(name: ColorName, multiple: boolean) {
        if (!multiple) {
            activeColors.clear();
            activeColors.add(name);
            activeColor = name;
        } else if (activeColors.has(name)) {
            if (activeColors.size > 1) activeColors.delete(name);
        } else {
            activeColors.add(name);
            activeColor = name;
        }
        syncColorInputs();
    }

    function applyColor(color: RGB) {
        const current = selection;
        if (!current || !activeColor) return;
        const revision = paletteRevision;
        const edit = Symbol();
        let updated = false;
        const editable = current.editableRegions();
        for (const key of activeColors) {
            if (!editable.has(key)) continue;
            colorEdits.set(key, edit);
            const url =
                current.paletteMode && key !== activeColor
                    ? gradientURL(key)
                    : null;
            if (!url) {
                selections[key] = [...color];
                updated = true;
                continue;
            }
            const apply = (pixels: ImageData | null) => {
                if (
                    !pixels ||
                    selection !== current ||
                    revision !== paletteRevision ||
                    colorEdits.get(key) !== edit
                )
                    return false;
                const sample = nearestSample(pixels, color);
                if (!sample) return false;
                selections[key] = sample.colour;
                return true;
            };
            const cached = gradients.get(url);
            if (cached) updated = apply(cached) || updated;
            else
                void gradients.load(url).then((pixels) => {
                    if (apply(pixels)) changed();
                });
        }
        if (updated) changed();
    }

    function refreshCode() {
        const current = selection;
        if (!current || editingCode) return;
        const output = $("skinCode"),
            error = $("skinCodeError");
        output.removeAttribute("aria-invalid");
        const pattern = current.pattern?.nativeIndex;
        if (pattern === null || pattern === undefined || !current.theme) {
            output.value = "Native skin code unavailable for this pattern";
            $("copySkin").disabled = true;
            error.textContent = "No matching native skin-table entry.";
            return;
        }
        const previous =
            importedCode?.species.toLowerCase() ===
                current.entry.name.toLowerCase() &&
            importedCode.pattern === pattern &&
            importedCode.theme === current.themeNumber
                ? importedCode
                : null;
        try {
            const alpha: Partial<Record<ColorName, string>> = {};
            for (const key of current.regions()) {
                const value = previous?.alpha[key];
                if (value) alpha[key] = value;
            }
            output.value = encodeSkinCode({
                species: current.entry.name,
                pattern,
                variation: current.variation,
                theme: current.themeNumber,
                colours: current.palette,
                alpha,
                extra: previous?.extra,
                extraNames:
                    previous?.extraNames === null
                        ? null
                        : current.optionalSections(),
            });
            $("copySkin").disabled = false;
            error.textContent =
                previous?.extraNames === null
                    ? "Extra colour blocks preserved."
                    : "";
        } catch (errorValue) {
            output.value = "Cannot encode current skin";
            error.textContent =
                errorValue instanceof Error
                    ? errorValue.message
                    : String(errorValue);
            $("copySkin").disabled = true;
        }
    }

    function applyCodeValues(
        current: SkinSelection,
        code: SkinCode,
        pattern: number,
        theme: number,
        sourceTheme: SkinTheme | null | undefined,
        sameSpecies: boolean,
    ) {
        current.selectPattern(pattern);
        current.selectTheme(theme);
        current.variation = code.variation;
        $("pattern").value = String(current.index);
        $("skinVariation").value = String(code.variation);
        const names = sourceTheme
            ? current.optionalSections(sourceTheme)
            : null;
        if (names && names.length === code.extra.length) {
            code.extraNames = names;
            for (const [j, name] of names.entries()) {
                const block = code.extra[j];
                if (!block) continue;
                code.colours[name] = linearFromHex("#" + block.slice(0, 6));
                code.alpha[name] = block.slice(6, 8);
            }
        } else {
            code.extraNames = null;
            for (const key of [
                "detail",
                "claws",
                "mouth",
                "teeth",
                "eyes",
            ] as const)
                delete code.colours[key];
        }
        const targetPattern = current.pattern?.nativeIndex;
        importedCode = sameSpecies
            ? code
            : targetPattern === null || targetPattern === undefined
              ? null
              : {
                    ...code,
                    species: current.entry.name,
                    pattern: targetPattern,
                    theme,
                    extraNames: current.optionalSections(),
                    extra: [],
                };
        const sourceRegions = sourceTheme
            ? current.regions(sourceTheme, true)
            : new Set(Object.keys(code.colours));
        mergeSelections(
            selections,
            code.colours,
            new Set(
                [...current.regions(current.theme, true)].filter((key) =>
                    sourceRegions.has(key),
                ),
            ),
        );
        renderThemes();
    }

    function editCode() {
        editingCode = true;
        const field = $("skinCode"),
            error = $("skinCodeError");
        try {
            const code = decodeSkinCode(field.value);
            const current = selection;
            if (!current) throw new Error("Select a species first");
            const sameSpecies =
                code.species.toLowerCase() === current.entry.name.toLowerCase();
            const source = entries.find(
                (entry) =>
                    entry.name.toLowerCase() === code.species.toLowerCase(),
            );
            const sourceTheme = source
                ? patterns(source).find((p) => p.nativeIndex === code.pattern)
                      ?.themes?.[code.theme]
                : null;
            let pattern = current.patterns.findIndex(
                (p) => p.nativeIndex === code.pattern && p.adult,
            );
            if (pattern < 0) {
                if (sameSpecies)
                    throw new Error(
                        "Pattern unavailable for " + current.entry.name,
                    );
                pattern = current.index;
            }
            const themes = current.patterns[pattern]?.themes ?? [];
            let theme = code.theme;
            if (!themes[theme]) {
                if (sameSpecies)
                    throw new Error("Theme unavailable for this pattern");
                theme = themes[current.themeNumber] ? current.themeNumber : 0;
            }
            if (!themes[theme])
                throw new Error(
                    "No native skin table for " + current.entry.name,
                );
            const patternChanged = current.index !== pattern;
            applyCodeValues(
                current,
                code,
                pattern,
                theme,
                sourceTheme,
                sameSpecies,
            );
            editingCode = false;
            refreshCode();
            show();
            if (patternChanged) void applyPattern();
        } catch (errorValue) {
            field.setAttribute("aria-invalid", "true");
            $("copySkin").disabled = true;
            error.textContent =
                errorValue instanceof Error
                    ? errorValue.message
                    : String(errorValue);
        }
    }

    const picker = createColourPicker(gradients, applyColor, (mode) => {
        paletteMode = mode;
        if (selection) selection.paletteMode = mode;
        $("skinThemeRow").hidden = !mode;
        updateColorRegions();
        changed();
    });
    for (const name of colourNames) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "swatch";
        const title = document.createElement("span");
        title.textContent =
            name === "detail" ? "Accents" : name.replace(/([A-Z])/g, " $1");
        const dot = document.createElement("span");
        dot.className = "swatch-dot";
        button.id = "skin-" + name;
        button.hidden = true;
        button.setAttribute("aria-pressed", "false");
        button.title = "Ctrl-click to toggle selection";
        button.addEventListener("click", (event) =>
            selectColor(name, event.ctrlKey || event.metaKey),
        );
        button.append(title, dot);
        swatches.set(name, { button, dot });
        $("skinColours").append(button);
    }
    $("pattern").addEventListener("change", () => {
        if (!selection?.selectPattern(Number($("pattern").value))) return;
        renderThemes();
        changed();
        void applyPattern();
    });
    $("skinVariation").addEventListener("change", () => {
        if (!selection) return;
        selection.variation = Number($("skinVariation").value);
        changed();
    });
    $("skinTheme").addEventListener("change", () => {
        if (!selection) return;
        selection.selectTheme(Number($("skinTheme").value));
        renderThemes();
        changed();
    });
    $("skinCode").addEventListener("input", editCode);
    $("copySkin").addEventListener("click", async () => {
        try {
            await navigator.clipboard.writeText($("skinCode").value);
        } catch {
            $("skinCode").select();
        }
    });

    return {
        dispose,
        prepare,
        attach,
        setGrowth,
        setSex,
        configure,
        refreshCode,
        get palette() {
            return selection?.palette ?? initialPalette({});
        },
    };
}
