import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const characters = fileURLToPath(
    new URL("../characters/", import.meta.resolve("@evrima-assets/models")),
);
if (!existsSync(characters)) {
    throw new Error(
        "Character assets are missing. Run the models package's evrima-assets command.",
    );
}

export default defineConfig({
    base: "./",
    publicDir: characters,
});
