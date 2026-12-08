import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

const api = process.env.API_URL || "http://127.0.0.1:3000";
// Pyodide лежить у public/pyodide/<версія>/ (див. scripts/copy-pyodide.mjs).
const pyodideVersion = JSON.parse(readFileSync(new URL("./node_modules/pyodide/package.json", import.meta.url), "utf8")).version;

export default defineConfig({
  plugins: [vue()],
  define: { __PYODIDE_URL__: JSON.stringify(`/pyodide/${pyodideVersion}/`) },
  server: {
    host: true,
    proxy: { "/api": api, "/uploads": api }
  },
  build: { chunkSizeWarningLimit: 1500 }
});
