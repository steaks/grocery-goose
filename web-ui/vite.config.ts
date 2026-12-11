import { tanstackRouter } from "@tanstack/router-plugin/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const api = {
  "/api": {
    target: process.env.API_URL ?? "http://localhost:1338",
    changeOrigin: true,
    // The Express routes have no /api prefix, so strip it.
    rewrite: (path: string) => path.replace(/^\/api/, ""),
  },
};

export default defineConfig({
  // The router plugin must come before the React plugin.
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
  ],
  server: { port: 1337, strictPort: true, proxy: api },
  preview: { proxy: api },
});
