import type { CharacterModel, SkinTheme } from "@evrima-assets/models";
import { patterns } from "./patterns";
import type { Pattern } from "./patterns";
import {
    colourNames,
    effectivePalette,
    materialPalette,
    inputPalette,
} from "./palette";
import type { ColorName, ColorSelections } from "./palette";

const codeSections: Readonly<Partial<Record<string, ColorName>>> = {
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

export class SkinSelection {
    readonly patterns: readonly Pattern[];
    readonly defaults: ColorSelections;
    private patternIndex: number;
    private themeIndex = 0;
    variation = 1;

    constructor(
        readonly entry: CharacterModel,
        readonly selections: ColorSelections,
        public female: boolean,
        public paletteMode: boolean,
    ) {
        this.patterns = patterns(entry);
        this.defaults = materialPalette(entry);
        const base = entry.skinBindings?.adultBaseColorOverlay?.path;
        const preferred = this.patterns.findIndex(
            (p) => base && p.adult?.path === base,
        );
        const first = this.patterns.findIndex((p) => p.adult);
        this.patternIndex = preferred >= 0 ? preferred : Math.max(0, first);
    }

    get pattern() {
        return this.patterns[this.patternIndex];
    }
    get index() {
        return this.patternIndex;
    }
    get theme() {
        return this.pattern?.themes?.[this.themeIndex];
    }
    get themeNumber() {
        return this.themeIndex;
    }
    get themes() {
        return this.pattern?.themes ?? [];
    }
    get inputs() {
        return inputPalette(this.defaults, this.selections);
    }
    get palette() {
        return effectivePalette(
            this.defaults,
            this.selections,
            this.editableRegions(),
        );
    }

    selectPattern(index: number) {
        if (!this.patterns[index]?.adult) return false;
        this.patternIndex = index;
        this.themeIndex = 0;
        return true;
    }

    selectTheme(index: number) {
        this.themeIndex = this.themes[index] ? index : 0;
    }

    regions(
        theme: SkinTheme | null | undefined = this.theme,
        includeHidden = false,
    ): Set<ColorName> {
        const regions = new Set<ColorName>();
        if (theme) {
            for (const section of theme.value.colorsBySection) {
                const name = codeSections[section.key.toLowerCase()];
                if (name) regions.add(name);
            }
        } else {
            for (const name of colourNames)
                if (name in this.defaults) regions.add(name);
        }
        if (this.female && !includeHidden) regions.delete("maleDisplay");
        return regions;
    }

    gradientPath(name: ColorName): string | null {
        const path = this.theme?.value.colorsBySection.find(
            (section) => codeSections[section.key.toLowerCase()] === name,
        )?.texture;
        return path &&
            this.entry.textures.some((texture) => texture.path === path)
            ? path
            : null;
    }

    editableRegions(): Set<ColorName> {
        const regions = this.regions();
        if (this.paletteMode)
            for (const name of regions)
                if (!this.gradientPath(name)) regions.delete(name);
        return regions;
    }

    optionalSections(theme: SkinTheme | null | undefined = this.theme) {
        const sections = this.regions(theme);
        return (["detail", "claws", "mouth", "teeth", "eyes"] as const).filter(
            (name) => sections.has(name),
        );
    }
}
