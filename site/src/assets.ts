import { models, sharedTextures } from "@evrima-assets/models";

export const entries = Object.values(models).map((model) => ({
    ...model,
    textures: [
        ...model.textures,
        ...sharedTextures.map((texture) => ({ ...texture, shared: true })),
    ],
}));

// Vite serves the installed package's characters directory as its public root.
export function assetURL(path: string): string {
    if (!path.startsWith("characters/")) {
        throw new Error(`Invalid character asset path: ${path}`);
    }

    return (
        import.meta.env.BASE_URL +
        path
            .slice("characters/".length)
            .split("/")
            .map(encodeURIComponent)
            .join("/")
    );
}
