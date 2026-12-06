import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { resolve } from "node:path";
import { pdfjsOfflineAssetsPlugin } from "./pdfjsAssetsPlugin";

const outDir = resolve(__dirname, "dist-demo");

export default defineConfig({
  root: resolve(__dirname, "demo"),
  base: "./",
  plugins: [react(), pdfjsOfflineAssetsPlugin(outDir)],
  build: {
    outDir,
    emptyOutDir: true,
    sourcemap: false,
  },
  server: {
    port: 5178,
    strictPort: false,
  },
});
