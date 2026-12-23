import { readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const root = new URL("../packages/data/gastroliths/", import.meta.url);
const python = process.env.PYTHON || "python3";
const options = { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 };
const grid = fileURLToPath(new URL("grid.json", root));
const path = new URL("polygons.json", root);

// Verify that tracing and rasterising the exact collision grid is lossless.
execFileSync(python, ["tools/verify-gastroliths.py"], options);

const expected = JSON.parse(execFileSync(python, ["tools/gastrolith-polygons.py", grid], options));
if (process.argv.includes("--write")) {
    const { polygons, ...metadata } = expected;
    const lines = Object.entries(metadata).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`);
    const rings = polygons.map(polygon => "    " + JSON.stringify(polygon)).join(",\n");
    writeFileSync(path, ["{", ...lines, '  "polygons": [', rings, "  ]", "}", ""].join("\n"));
} else {
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), expected);
}
console.log("Verified collision grid and rounded polygons");
