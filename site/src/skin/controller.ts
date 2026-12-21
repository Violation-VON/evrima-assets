import type { CharacterModel, SkinTheme } from "@evrima-assets/models";
import type { ColorName, ColorSelections, RGB } from "./palette";
import type { SkinCode } from "./code";
interface SkinControllerOptions {
    getEntries: () => CharacterModel[];
    getModel: () => THREE.Object3D | null;
    getMaterials: () => ReadonlySet<THREE.MeshStandardMaterial>;
    assetURL: (path: string) => string;
}
import * as THREE from "three";
import { $, setOptions } from "../ui/dom";
import {
    colourNames,
    materialPalette,
    initialPalette,
    inputPalette,
    effectivePalette,
    mergeSelections,
} from "./palette";
import { nativePatternIndex, patterns, SkinPreview } from "./renderer";
import { decodeSkinCode, encodeSkinCode } from "./code";
import { createColourPicker } from "./color-picker";

// Skin inputs, native code and preview textures have a separate lifetime.
export function createSkinController({
    getEntries,
    getModel,
    getMaterials,
    assetURL,
}: SkinControllerOptions) {
    let selected: CharacterModel | null = null;
    let skinPreview: SkinPreview | null = null;
    let preparedSkin: Awaited<ReturnType<SkinPreview["prepare"]>> = null;
    let skinRequest = 0;
    let importedCode: SkinCode | null = null;
    let editingCode = false;
    const selections: ColorSelections = {};
    let defaults: ColorSelections = {};
    let palette = initialPalette(defaults);
    let activeColour: ColorName | null = "body";
    const activeColours = new Set<ColorName>([activeColour]);
    const colourEdits = new Map<ColorName, symbol>();
    let picker: ReturnType<typeof createColourPicker> | null = null;
    let female = false;
    let paletteMode = false;
    let paletteRevision = 0;

    function dispose() {
        skinRequest++;
        skinPreview?.dispose();
        skinPreview = null;
        preparedSkin = null;
    }

    function prepare(renderer: THREE.WebGLRenderer) {
        const preview = new SkinPreview(selected!, renderer, assetURL, palette);
        skinPreview = preview;
        const index = Number($("pattern").value);
        return { index, preparation: preview.prepare(index) };
    }

    function setPrepared(
        prepared: Awaited<ReturnType<SkinPreview["prepare"]>>,
    ) {
        preparedSkin = prepared;
    }

    function setGrowth(growth: number) {
        skinPreview?.setGrowth(growth);
    }

    function setSex(value: boolean) {
        skinPreview?.setSex(value);
        if (female === value) return;
        female = value;
        updateColourRegions();
        showSkinStage();
        refreshSkinCode();
    }

    function showSkinStage() {
        if (!getModel() || !skinPreview || !preparedSkin) return;
        skinPreview.setSex(
            $("sex").querySelector<HTMLInputElement>(":checked")!.value ===
                "female",
        );
        skinPreview.show(
            preparedSkin,
            Number($("growth").value) / 100,
            getMaterials(),
            palette,
        );
    }
    async function applyDefaultSkin() {
        if (!getModel() || !skinPreview) return;
        const id = ++skinRequest,
            preview = skinPreview;
        const prepared = await preview.prepare(Number($("pattern").value));
        if (id !== skinRequest || preview !== skinPreview || !prepared) return;
        preparedSkin = prepared;
        showSkinStage();
    }
    const codeSections: Record<string, ColorName> = {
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
    function patternChoice() {
        return selected ? patterns(selected)[Number($("pattern").value)] : null;
    }
    function themeChoice() {
        return patternChoice()?.themes?.[Number($("skinTheme").value)];
    }
    function themeRegions(
        theme: SkinTheme | null | undefined = themeChoice(),
        includeHidden = false,
    ): Set<ColorName> {
        const regions = theme
            ? new Set(
                  (theme.value?.colorsBySection ?? [])
                      .map((section) => codeSections[section.key.toLowerCase()])
                      .filter(Boolean),
              )
            : new Set(colourNames.filter((key) => key in defaults));
        if (female && !includeHidden) regions.delete("maleDisplay");
        return regions;
    }
    function syncColourInputs() {
        const inputs = inputPalette(defaults, selections);
        const available = colourNames.filter((key) => !$("skin-" + key).hidden);
        for (const key of activeColours)
            if (!available.includes(key)) activeColours.delete(key);
        if (!activeColours.size && available.length)
            activeColours.add(available[0]);
        if (!activeColour || !activeColours.has(activeColour))
            activeColour = [...activeColours].at(-1) ?? null;
        for (const key of colourNames) {
            const button = $("skin-" + key);
            button.querySelector<HTMLElement>(
                ".swatch-dot",
            )!.style.backgroundColor =
                "#" + new THREE.Color(...inputs[key]).getHexString();
            button.setAttribute("aria-pressed", String(activeColours.has(key)));
            button.dataset.primary = String(key === activeColour);
        }
        picker?.setEnabled(!!activeColour, !!selected);
        if (activeColour) {
            picker?.setColour(inputs[activeColour]);
            picker?.setGradient(gradientURL(activeColour));
        } else picker?.setGradient(null);
    }
    function gradientURL(key: ColorName) {
        const reference = themeChoice()?.value?.colorsBySection?.find(
            (section) => codeSections[section.key.toLowerCase()] === key,
        )?.texture;
        const gradient =
            reference &&
            selected?.textures.find((texture) => texture.path === reference);
        return gradient ? assetURL(gradient.path) : null;
    }
    function editableRegions() {
        const regions = themeRegions();
        if (paletteMode)
            for (const key of regions)
                if (!gradientURL(key)) regions.delete(key);
        return regions;
    }
    function fitPalette() {
        const revision = ++paletteRevision;
        if (!paletteMode || !picker || !selected) return;
        const input = inputPalette(defaults, selections);
        const jobs = [...themeRegions()].flatMap((key) => {
            const url = gradientURL(key);
            if (!url) return [];
            return [
                {
                    key,
                    previous: selections[key],
                    result: picker!.nearestColour(url, input[key]),
                },
            ];
        });
        const apply = (results: (RGB | null)[]) => {
            if (revision !== paletteRevision || !paletteMode) return;
            for (const [i, colour] of results.entries()) {
                const { key, previous } = jobs[i];
                // A live drag made while the image was loading already chose a valid sample.
                if (colour && selections[key] === previous)
                    selections[key] = colour;
            }
            palette = effectivePalette(defaults, selections, editableRegions());
            syncColourInputs();
            syncCodeFromControls();
            showSkinStage();
        };
        if (jobs.every((job) => !(job.result instanceof Promise)))
            apply(jobs.map((job) => job.result as RGB | null));
        else Promise.all(jobs.map((job) => job.result)).then(apply);
    }
    function optionalSections(
        theme: SkinTheme | null | undefined = themeChoice(),
    ) {
        const sections = themeRegions(theme);
        return (["detail", "claws", "mouth", "teeth", "eyes"] as const).filter(
            (k) => sections.has(k),
        );
    }
    function updateThemes(preferred = 0) {
        const themes = patternChoice()?.themes ?? [];
        setOptions(
            $("skinTheme"),
            themes.map((t, i) => [String(i), t.key]),
            themes.length ? undefined : "Unavailable",
        );
        if (themes.length)
            $("skinTheme").value = String(themes[preferred] ? preferred : 0);
        updateColourRegions();
    }
    function updateColourRegions() {
        const regions = editableRegions();
        palette = effectivePalette(defaults, selections, regions);
        for (const name of colourNames)
            $("skin-" + name).hidden = !regions.has(name);
        syncColourInputs();
        fitPalette();
    }
    function configureSkin(entry: CharacterModel) {
        selected = entry;
        female =
            $("sex").querySelector<HTMLInputElement>(":checked")!.value ===
            "female";
        editingCode = false;
        const options = patterns(entry);
        setOptions(
            $("pattern"),
            options.map((p, i) => [String(i), p.name]),
        );
        for (const option of $("pattern").options)
            if (!options[Number(option.value)]?.adult) option.disabled = true;
        const base = entry.skinBindings?.adultBaseColorOverlay?.path;
        const preferred = options.findIndex(
                (t) => base && t.adult?.path === base,
            ),
            first = options.findIndex((t) => t.adult);
        $("pattern").value = String(
            preferred >= 0 ? preferred : Math.max(0, first),
        );
        defaults = materialPalette(entry);
        palette = initialPalette(defaults);
        $("skinDefaultNote").textContent = defaults.body
            ? ""
            : "Native material colours unavailable; showing a neutral preview.";
        importedCode = null;
        $("skinVariation").value = "1";
        picker?.preload(
            options
                .flatMap((p) =>
                    (p.themes ?? []).flatMap((t) =>
                        (t.value?.colorsBySection ?? []).map(
                            (section) => section.texture,
                        ),
                    ),
                )
                .filter(Boolean)
                .map((path) => assetURL(path)),
        );
        updateThemes();
        refreshSkinCode();
    }
    function selectColour(name: ColorName, multiple: boolean) {
        if (!multiple) {
            activeColours.clear();
            activeColours.add(name);
            activeColour = name;
        } else if (activeColours.has(name)) {
            if (activeColours.size > 1) activeColours.delete(name);
        } else {
            activeColours.add(name);
            activeColour = name;
        }
        syncColourInputs();
    }
    function applyColour(colour: RGB) {
        if (!activeColour) return;
        const context = paletteRevision,
            edit = Symbol();
        const update = () => {
            palette = effectivePalette(defaults, selections, editableRegions());
            syncColourInputs();
            syncCodeFromControls();
            showSkinStage();
        };
        let changed = false;
        for (const key of activeColours) {
            if ($("skin-" + key).hidden) continue;
            colourEdits.set(key, edit);
            // The primary gradient supplies the exact colour. Other selected
            // regions must use their own valid palette samples in palette mode.
            const url =
                paletteMode && key !== activeColour ? gradientURL(key) : null;
            const result = url ? picker!.nearestColour(url, colour) : colour;
            if (result instanceof Promise) {
                result.then((value) => {
                    if (
                        !value ||
                        context !== paletteRevision ||
                        colourEdits.get(key) !== edit
                    )
                        return;
                    selections[key] = [...value];
                    update();
                });
            } else if (result) {
                selections[key] = [...result];
                changed = true;
            }
        }
        if (changed) update();
    }
    function colourControls() {
        for (const name of colourNames) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "swatch";
            const title = document.createElement("span");
            title.textContent =
                name === "detail" ? "Accents" : name.replace(/([A-Z])/g, " $1");
            const swatch = document.createElement("span");
            swatch.className = "swatch-dot";
            button.id = "skin-" + name;
            button.hidden = true;
            button.setAttribute("aria-pressed", "false");
            button.title = "Ctrl-click to toggle selection";
            button.addEventListener("click", (event) =>
                selectColour(name, event.ctrlKey || event.metaKey),
            );
            button.append(title, swatch);
            $("skinColours").append(button);
        }
        picker = createColourPicker(applyColour, (mode) => {
            paletteMode = mode;
            $("skinThemeRow").hidden = !mode;
            updateColourRegions();
            syncCodeFromControls();
            showSkinStage();
        });
    }
    function refreshSkinCode() {
        if (!selected || editingCode) return;
        $("skinCode").removeAttribute("aria-invalid");
        const pattern = nativePatternIndex(patternChoice()),
            output = $("skinCode"),
            error = $("skinCodeError");
        if (pattern === null || !themeChoice()) {
            output.value = "Native skin code unavailable for this pattern";
            $("copySkin").disabled = true;
            error.textContent = "No matching native skin-table entry.";
            return;
        }
        const variation = Number($("skinVariation").value),
            theme = Number($("skinTheme").value);
        const previous =
            importedCode?.species.toLowerCase() ===
                selected.name.toLowerCase() &&
            importedCode.pattern === pattern &&
            importedCode.theme === theme
                ? importedCode
                : null;
        try {
            const alpha = Object.fromEntries(
                Object.entries(previous?.alpha ?? {}).filter(([key]) =>
                    themeRegions().has(key as ColorName),
                ),
            );
            output.value = encodeSkinCode({
                species: selected.name,
                pattern,
                variation,
                theme,
                colours: palette,
                alpha,
                extra: previous?.extra,
                extraNames:
                    previous?.extraNames === null ? null : optionalSections(),
            });
            $("copySkin").disabled = false;
            error.textContent =
                previous?.extraNames === null
                    ? "Extra colour blocks preserved."
                    : "";
        } catch (e) {
            output.value = "Cannot encode current skin";
            error.textContent = e instanceof Error ? e.message : String(e);
            $("copySkin").disabled = true;
        }
    }
    function syncCodeFromControls() {
        editingCode = false;
        refreshSkinCode();
    }
    function applyCodeValues(
        code: SkinCode,
        pattern: number,
        theme: number,
        sourceTheme: SkinTheme | null | undefined,
        sameSpecies: boolean,
    ) {
        $("pattern").value = String(pattern);
        updateThemes(theme);
        $("skinVariation").value = String(code.variation);
        const names = sourceTheme ? optionalSections(sourceTheme) : null;
        if (names && names.length === code.extra.length) {
            code.extraNames = names;
            for (let j = 0; j < names.length; j++) {
                code.colours[names[j]] = new THREE.Color(
                    "#" + code.extra[j].slice(0, 6),
                ).toArray() as RGB;
                code.alpha[names[j]] = code.extra[j].slice(6, 8);
            }
        } else {
            code.extraNames = null;
            // Do not transfer optional colours inferred using an incompatible schema.
            for (const key of ["detail", "claws", "mouth", "teeth", "eyes"])
                delete code.colours[key];
        }
        const targetExtras = optionalSections();
        importedCode = sameSpecies
            ? code
            : {
                  ...code,
                  species: selected!.name,
                  pattern: nativePatternIndex(patternChoice())!,
                  theme,
                  extraNames: targetExtras,
                  extra: [],
              };
        // Import only explicitly represented, editable colours; never erase saved input values.
        const regions = editableRegions();
        const sourceRegions = sourceTheme
            ? themeRegions(sourceTheme, true)
            : new Set(Object.keys(code.colours));
        mergeSelections(
            selections,
            code.colours,
            new Set(
                [...themeRegions(themeChoice(), true)].filter((key) =>
                    sourceRegions.has(key),
                ),
            ),
        );
        palette = effectivePalette(defaults, selections, regions);
        syncColourInputs();
        fitPalette();
    }
    function editSkinCode() {
        editingCode = true;
        const field = $("skinCode"),
            error = $("skinCodeError");
        try {
            const code = decodeSkinCode(field.value);
            if (!selected) throw Error("Select a species first");
            const sameSpecies =
                code.species.toLowerCase() === selected.name.toLowerCase();
            const source = getEntries().find(
                (e) => e.name.toLowerCase() === code.species.toLowerCase(),
            );
            const sourceTheme = source
                ? patterns(source).find((t) => t.nativeIndex === code.pattern)
                      ?.themes?.[code.theme]
                : null;
            const options = patterns(selected);
            let pattern = options.findIndex(
                (t) => t.nativeIndex === code.pattern && t.adult,
            );
            if (pattern < 0) {
                if (sameSpecies)
                    throw Error("Pattern unavailable for " + selected.name);
                pattern = Number($("pattern").value);
            }
            const themes = options[pattern]?.themes ?? [];
            let theme = code.theme;
            if (!themes[theme]) {
                if (sameSpecies)
                    throw Error("Theme unavailable for this pattern");
                const current = Number($("skinTheme").value);
                theme = themes[current] ? current : 0;
            }
            if (!themes[theme])
                throw Error("No native skin table for " + selected.name);
            field.removeAttribute("aria-invalid");
            $("copySkin").disabled = false;
            const changed = Number($("pattern").value) !== pattern;
            applyCodeValues(code, pattern, theme, sourceTheme, sameSpecies);
            showSkinStage();
            if (changed) applyDefaultSkin();
            // Re-encode the rendered palette so omitted channels cannot retain stale code values.
            editingCode = false;
            refreshSkinCode();
        } catch (e) {
            field.setAttribute("aria-invalid", "true");
            $("copySkin").disabled = true;
            error.textContent = e instanceof Error ? e.message : String(e);
        }
    }

    function bindControls() {
        $("pattern").addEventListener("change", () => {
            updateThemes();
            syncCodeFromControls();
            showSkinStage();
            applyDefaultSkin();
        });
        $("skinVariation").addEventListener("change", () => {
            syncCodeFromControls();
            showSkinStage();
        });
        $("skinTheme").addEventListener("change", () => {
            updateThemes(Number($("skinTheme").value));
            syncCodeFromControls();
            showSkinStage();
        });
        $("skinCode").addEventListener("input", editSkinCode);
        $("copySkin").addEventListener("click", async () => {
            try {
                await navigator.clipboard.writeText($("skinCode").value);
            } catch {
                $("skinCode").select();
            }
        });
        colourControls();
    }

    return {
        dispose,
        prepare,
        setPrepared,
        setGrowth,
        setSex,
        bindControls,
        configure: configureSkin,
        show: showSkinStage,
        refreshCode: refreshSkinCode,
        applyPattern: applyDefaultSkin,
        get palette() {
            return palette;
        },
    };
}
