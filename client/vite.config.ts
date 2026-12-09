import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
// @ts-expect-error plain JS plugin
import { logoPlugin } from "./scripts/logo-plugin.mjs";

// In dev, /api and /socket.io are proxied to the local server so VITE_API_URL can stay empty.
export default defineConfig({
  plugins: [react(), logoPlugin()],
  server: {
    port: 5173,
    proxy: {
      "/api": { target: "http://localhost:4000", changeOrigin: false },
      "/socket.io": { target: "http://localhost:4000", ws: true, changeOrigin: false },
    },
  },
  build: {
    target: "es2020",
    sourcemap: false,
  },
});
