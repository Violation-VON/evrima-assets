import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const characters = fileURLToPath(new URL("./public/", import.meta.url));
if (!existsSync(characters)) {
    throw new Error("Character assets are missing from site/public.");
}

export default defineConfig({
    base: "./",
    resolve: {
        alias: {
            "@evrima-assets/models": fileURLToPath(new URL("../packages/models/src/index.ts", import.meta.url)),
        },
    },
});
