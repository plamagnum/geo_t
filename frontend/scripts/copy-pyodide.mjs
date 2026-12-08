// Копіює Pyodide (Python у браузері) з node_modules у public/pyodide/<версія>/,
// щоб застосунок не залежав від зовнішніх CDN (у школах інтернет буває обмежений).
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const src = join(root, "node_modules", "pyodide");
const { version } = JSON.parse(readFileSync(join(src, "package.json"), "utf8"));
const base = join(root, "public", "pyodide");
const dest = join(base, version);
const files = ["pyodide.mjs", "pyodide.asm.mjs", "pyodide.asm.wasm", "python_stdlib.zip", "pyodide-lock.json"];

if (!files.every((f) => existsSync(join(dest, f)))) {
  rmSync(base, { recursive: true, force: true });
  mkdirSync(dest, { recursive: true });
  files.forEach((f) => cpSync(join(src, f), join(dest, f)));
  console.log(`Pyodide ${version} → public/pyodide/${version}/`);
}
