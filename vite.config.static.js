/**
 * Vite Configuration for Static Content Generation
 *
 * This config is used ONLY for building static pages with AIVISSitemapCompiler.
 * It processes generated HTML pages and injects entity graph schema.
 *
 * Usage:
 *   npm run build:static
 *   vite build --config vite.config.static.js
 *
 * Output: dist/static/ directory
 *   - All static HTML pages with route-aware JSON-LD schema injected in </head>
 *   - Meta tags (canonical, og:*, description)
 *   - Consistent Retrieval Spine across all pages
 */

import { defineConfig } from "vite";
import AIVISSitemapCompiler from "./vite-aivis-sitemap-compiler.js";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export default defineConfig(({ mode }) => ({
  plugins: [
    AIVISSitemapCompiler({
      url: "https://aivis.biz",
      org: "AiVIS Cite Ledger",
      routesPath: path.resolve(__dirname, "routes.json"),
      publicDir: "public",
      outDir: "dist/static",
    }),
  ],

  root: ".",
  publicDir: "public",

  resolve: {
    alias: {
      "@aivis/shared-types": path.resolve(__dirname, "shared/types"),
    },
  },

  build: {
    outDir: "dist/static",
    emptyOutDir: true,
    minify: "terser",
    sourcemap: mode !== "production",
    reportCompressedSize: true,

    rollupOptions: {
      input: {
        main: path.resolve(__dirname, "index.html"),
      },
      output: {
        entryFileNames: "[name].js",
        chunkFileNames: "[name].js",
        assetFileNames: "[name].[ext]",
      },
    },
  },

  server: {
    host: true,
    port: 5173,
  },

  preview: {
    host: true,
    port: 4173,
  },
}));