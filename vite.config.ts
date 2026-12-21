import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";

export default defineConfig({
  // GitHub Pages project URL base (override with VITE_BASE_PATH="/" for root/custom domain)
  base: process.env.VITE_BASE_PATH ?? "/open-weight-model-ark-202612/",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      "@core": path.resolve(__dirname, "src/core"),
      "@components": path.resolve(__dirname, "src/components"),
      "@views": path.resolve(__dirname, "src/views"),
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          "react-vendor": ["react", "react-dom", "react-dom/client"],
          "table-vendor": ["@tanstack/react-table"],
          "zod-vendor": ["zod"],
        },
      },
    },
  },
});
