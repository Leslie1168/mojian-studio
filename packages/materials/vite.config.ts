import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import dts from "vite-plugin-dts";
import { resolve } from "node:path";
import { pdfjsOfflineAssetsPlugin } from "./pdfjsAssetsPlugin";

const outDir = resolve(__dirname, "dist");

export default defineConfig({
  plugins: [
    react(),
    dts({
      include: ["src"],
      entryRoot: "src",
      outDir: "dist",
      tsconfigPath: "./tsconfig.json",
    }),
    pdfjsOfflineAssetsPlugin(outDir),
  ],
  build: {
    outDir,
    emptyOutDir: true,
    sourcemap: true,
    cssCodeSplit: false,
    lib: {
      entry: resolve(__dirname, "src/index.ts"),
      formats: ["es"],
      fileName: () => "index.js",
      cssFileName: "materials",
    },
    rollupOptions: {
      external: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "fflate",
        "marked",
        /^pdfjs-dist($|\/)/,
      ],
      output: {
        assetFileNames: (assetInfo) => {
          if (assetInfo.name && assetInfo.name.endsWith(".css")) {
            return "materials.css";
          }
          return "assets/[name]-[hash][extname]";
        },
      },
    },
  },
});
