import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { defineConfig } from "rolldown";

const require = createRequire(import.meta.url);

// The 2.0 host is already shipped as one self-contained ESM bundle (dist/cli.js).
// Copy it (and the SQLite worker it spawns relative to itself) beside main.mjs so ensureHost's
// `entry` points at files that exist in the packaged app too.
const hostPackage = require.resolve("@ai-zen/agents-host/package.json");
const hostEntry = join(dirname(hostPackage), "dist", "cli.js");
const workerEntry = join(dirname(hostPackage), "dist", "worker.js");
const outDir = resolve("dist");
mkdirSync(outDir, { recursive: true });
copyFileSync(hostEntry, join(outDir, "host.mjs"));
copyFileSync(workerEntry, join(outDir, "worker.js"));

export default defineConfig([
  {
    input: "src/main.ts",
    output: {
      format: "esm",
      file: "dist/main.mjs",
      sourcemap: true,
    },
    platform: "node",
    external: ["electron"],
  },
  {
    input: "src/preload.ts",
    output: {
      format: "cjs",
      file: "dist/preload.js",
      sourcemap: true,
    },
    platform: "browser",
    external: ["electron", "electron/renderer"],
  },
]);
