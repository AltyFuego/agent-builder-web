import { defineConfig } from "vite";
// base "./" lets the built site work on Firebase Hosting and GitHub Pages sub-paths.
export default defineConfig({ base: "./", build: { target: "es2022", outDir: "dist" } });
