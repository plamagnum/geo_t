import { readFileSync } from "node:fs";
import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

const api = process.env.API_URL || "http://127.0.0.1:3000";
// Арена в режимі розробки: npm start у теці arena/ з PORT=3100 (як у docker-compose.arena.yml).
const arena = process.env.ARENA_DEV_URL || "http://127.0.0.1:3100";
// Ігри: npm start у теці games/ з PORT=3200.
const games = process.env.GAMES_DEV_URL || "http://127.0.0.1:3200";
// Pyodide лежить у public/pyodide/<версія>/ (див. scripts/copy-pyodide.mjs).
const pyodideVersion = JSON.parse(readFileSync(new URL("./node_modules/pyodide/package.json", import.meta.url), "utf8")).version;

// У розробці /topo/ відкриває public/topo/index.html, як nginx на сервері.
const topoIndex = {
  name: "topo-index",
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (/^\/topo\/?(\?|$)/.test(req.url)) {
        res.writeHead(302, { Location: "/topo/index.html" });
        res.end();
      } else next();
    });
  }
};

export default defineConfig({
  plugins: [vue(), topoIndex],
  define: { __PYODIDE_URL__: JSON.stringify(`/pyodide/${pyodideVersion}/`) },
  server: {
    host: true,
    proxy: {
      "/api": api,
      "/uploads": api,
      "/arena/": { target: arena, rewrite: (path) => path.replace(/^\/arena/, "") },
      "/games/": { target: games, rewrite: (path) => path.replace(/^\/games/, "") }
    }
  },
  build: { chunkSizeWarningLimit: 1500 }
});
