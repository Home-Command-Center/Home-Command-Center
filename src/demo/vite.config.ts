import { defineConfig } from "vite";

// Separate artifact: vite build --config src/demo/vite.config.ts
export default defineConfig({
  root: "src/demo",
  publicDir: "../../public",
  base: "/",
  build: { outDir: "../../dist-demo", emptyOutDir: true },
});
