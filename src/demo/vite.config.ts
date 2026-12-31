import { defineConfig } from "vite";

// Separate artifact: vite build --config src/demo/vite.config.ts
export default defineConfig({
  root: "src/demo",
  publicDir: "../../public",
  // Relative, so the site also works below a folder such as GitHub Pages.
  base: "./",
  build: { outDir: "../../dist-demo", emptyOutDir: true },
});
