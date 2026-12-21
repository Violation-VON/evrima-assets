import type {
    CharacterModel,
    SkinPattern,
    SkinTheme,
    Texture,
} from "@evrima-assets/models";
export const textureAt = (entry: CharacterModel, path: string | undefined) =>
    path
        ? (entry.textures.find((texture) => texture.path === path) ?? null)
        : null;
export const stages = ["adult", "juvenile", "hatchling"] as const;
export type Stage = (typeof stages)[number];
export interface Pattern
    extends Omit<SkinPattern, "nativeIndex" | "textures" | "themes">,
        Record<Stage, Texture | null> {
    nativeIndex: number | null;
    themes?: SkinTheme[];
}
export function patterns(entry: CharacterModel): Pattern[] {
    const stageTextures = (getPath: (stage: Stage) => string | undefined) => ({
        adult: textureAt(entry, getPath("adult")),
        juvenile: textureAt(entry, getPath("juvenile")),
        hatchling: textureAt(entry, getPath("hatchling")),
    });
    if (entry.skinPatterns?.length) {
        return entry.skinPatterns.map((pattern) => ({
            ...pattern,
            ...stageTextures((stage) => pattern.textures[stage]),
        }));
    }
    const fallback = stageTextures(
        (stage) => entry.skinBindings?.[stage + "BaseColorOverlay"]?.path,
    );
    return fallback.adult
        ? [{ name: "Material default", nativeIndex: null, ...fallback }]
        : [];
}
