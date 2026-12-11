import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        banner: "/*! Copyright (c) 2026 EdithMay. All rights reserved. See COPYRIGHT.md. */",
        manualChunks: {
          "react-vendor": ["react", "react-dom"],
          math: ["katex"],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:8765" },
  },
});
