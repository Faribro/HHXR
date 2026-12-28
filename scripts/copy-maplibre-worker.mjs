import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const publicDir = path.join(root, "public");
const distDir = path.join(root, "node_modules", "maplibre-gl", "dist");

const candidates = [
  "maplibre-gl-worker.mjs",
  "maplibre-gl-csp-worker.js",
  "maplibre-gl-worker.js",
];

let copied = false;
for (const name of candidates) {
  const src = path.join(distDir, name);
  if (existsSync(src)) {
    mkdirSync(publicDir, { recursive: true });
    copyFileSync(src, path.join(publicDir, "maplibre-gl-worker.mjs"));
    console.log(`[copy-maplibre-worker] Copied ${name} -> public/maplibre-gl-worker.mjs`);
    copied = true;
    break;
  }
}

if (!copied) {
  console.warn("[copy-maplibre-worker] No MapLibre worker bundle found in node_modules/maplibre-gl/dist");
}
