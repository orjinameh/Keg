import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "tailwindcss";
import autoprefixer from "autoprefixer";

export default defineConfig({
  plugins: [react()],
  css: { postcss: { plugins: [tailwindcss({
    content: [new URL("./index.html", import.meta.url).pathname, new URL("./src/**/*.tsx", import.meta.url).pathname],
    theme: { extend: {
      colors: { canvas: "#FAF8F5", cream: "#F7F3EB", ink: "#14181F", coral: "#E84C3D", sage: "#1D9A78" },
      fontFamily: { sans: ["Inter", "sans-serif"], mono: ["IBM Plex Mono", "monospace"] },
      boxShadow: { hard: "3px 3px 0 #14181F" },
    } },
  }), autoprefixer()] } },
  server: {
    port: 5173,
    proxy: {
      "/api": "http://127.0.0.1:8788",
      "/miners": { target: "http://127.0.0.1:8787", rewrite: (p) => p.replace(/^\/miners/, "") },
    },
  },
});
