import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

const api = process.env.API_URL || "http://127.0.0.1:3000";

export default defineConfig({
  plugins: [vue()],
  server: {
    host: true,
    proxy: { "/api": api, "/uploads": api }
  },
  build: { chunkSizeWarningLimit: 1500 }
});
