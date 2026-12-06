import { cpSync, existsSync, readFileSync, statSync } from "node:fs";
import { resolve, join, extname } from "node:path";
import type { Plugin } from "vite";

const MIME_BY_EXT: Record<string, string> = {
  ".bcmap": "application/octet-stream",
  ".pfb": "application/octet-stream",
  ".ttf": "font/ttf",
  ".otf": "font/otf",
  ".woff2": "font/woff2",
};

/**
 * Serves pdfjs-dist cmaps and standard_fonts locally in dev server
 * and copies them into <outDir>/pdfjs/ on production build for 100% offline use.
 */
export function pdfjsOfflineAssetsPlugin(outDirAbsolute: string): Plugin {
  const pkgRoot = resolve(__dirname);
  const cmapsSrc = join(pkgRoot, "node_modules", "pdfjs-dist", "cmaps");
  const fontsSrc = join(pkgRoot, "node_modules", "pdfjs-dist", "standard_fonts");

  return {
    name: "materials-pdfjs-offline-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const urlPath = (req.url || "").split("?")[0];
        let targetFile: string | null = null;
        if (urlPath.startsWith("/pdfjs/cmaps/")) {
          const rel = urlPath.slice("/pdfjs/cmaps/".length);
          if (!rel.includes("..")) targetFile = join(cmapsSrc, rel);
        } else if (urlPath.startsWith("/pdfjs/standard_fonts/")) {
          const rel = urlPath.slice("/pdfjs/standard_fonts/".length);
          if (!rel.includes("..")) targetFile = join(fontsSrc, rel);
        }

        if (targetFile && existsSync(targetFile) && statSync(targetFile).isFile()) {
          const ext = extname(targetFile).toLowerCase();
          res.setHeader("Content-Type", MIME_BY_EXT[ext] || "application/octet-stream");
          res.end(readFileSync(targetFile));
          return;
        }
        next();
      });
    },
    closeBundle() {
      if (existsSync(cmapsSrc)) {
        cpSync(cmapsSrc, join(outDirAbsolute, "pdfjs", "cmaps"), { recursive: true });
      }
      if (existsSync(fontsSrc)) {
        cpSync(fontsSrc, join(outDirAbsolute, "pdfjs", "standard_fonts"), {
          recursive: true,
        });
      }
    },
  };
}
