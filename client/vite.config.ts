import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import viteCompression from "vite-plugin-compression";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { validateHomepageContract } from "./src/homepage/homepage.validate.node";
import { queryRouteValidationPlugin } from "./src/build/queryRouteValidation";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/* ────────────────────────────────────────────────────────────── */
/* Plugins                                                      */
/* ────────────────────────────────────────────────────────────── */

function homepageEnforcementPlugin(): Plugin {
  return {
    name: "homepage-enforcement",
    buildStart() {
      const errors = validateHomepageContract();

      if (errors.length > 0) {
        const details = errors
          .map((e) => `  ✗ ${e.code}: ${e.message}`)
          .join("\n");

        throw new Error(
          `\n[Homepage Enforcement] Contract validation failed:\n${details}\n`
        );
      }
    },
  };
}

function jsonLdValidationPlugin(): Plugin {
  return {
    name: "json-ld-validation",
    buildStart() {
      console.warn(
        "[vite] JSON-LD build-time validation skipped (ajv not loaded in config context)"
      );
    },
  };
}

/* ────────────────────────────────────────────────────────────── */
/* Vite Config                                                  */
/* ────────────────────────────────────────────────────────────── */

export default defineConfig(({ mode }) => {
  return {
    plugins: [
      homepageEnforcementPlugin(),
      jsonLdValidationPlugin(),
      queryRouteValidationPlugin(),
      react(),

      // gzip
      viteCompression({
        algorithm: "gzip",
        ext: ".gz",
        deleteOriginFile: false,
      }),

      // brotli
      viteCompression({
        algorithm: "brotliCompress",
        ext: ".br",
        deleteOriginFile: false,
      }),
    ],

    server: {
      host: true,
      port: 3001,
      strictPort: true,
      proxy: {
        "/api": {
          target: "https://aivis.biz",
          changeOrigin: true,
          secure: false,
        },
      },
    },

    preview: {
      host: true,
      port: 4173,
      strictPort: true,
    },

    preserveSymlinks: false,

    build: {
      outDir: "dist",
      emptyOutDir: true,
      sourcemap: mode !== "production",
      modulePreload: { polyfill: false },
      cssCodeSplit: true,
      chunkSizeWarningLimit: 400,

      assetsInlineLimit: 4096,
      reportCompressedSize: false,
      target: "es2020",

      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes("/src/views/PromptIntelligencePage"))
              return "route-prompt-intelligence";

            if (id.includes("/src/views/ReverseEngineerPage"))
              return "route-reverse-engineer";

            if (!id.includes("node_modules")) return;

            if (id.includes("monaco-editor") || id.includes("@monaco-editor/"))
              return "monaco";

            if (id.includes("cytoscape")) return "cytoscape";

            if (
              id.includes("/react/") ||
              id.includes("react-dom") ||
              id.includes("react-router") ||
              id.includes("scheduler")
            )
              return "react-vendor";

            if (id.includes("framer-motion")) return "motion";
            if (id.includes("recharts")) return "recharts";
            if (id.includes("lucide-react")) return "icons";
            if (id.includes("react-hot-toast")) return "feedback";

            if (id.includes("@supabase/")) return "supabase";
            if (id.includes("stripe")) return "stripe";

            if (
              id.includes("@radix-ui/") ||
              id.includes("@floating-ui/")
            )
              return "ui-vendor";

            if (id.includes("@dnd-kit/")) return "dndkit";
            if (id.includes("date-fns")) return "datefns";
            if (id.includes("axios") || id.includes("superagent"))
              return "http";

            if (id.includes("posthog")) return "analytics";

            if (id.includes("@sentry/")) return;

            if (
              id.includes("highlight.js") ||
              id.includes("prismjs") ||
              id.includes("marked") ||
              id.includes("/markdown")
            )
              return "syntax";

            return;
          },
        },
      },
    },

    optimizeDeps: {
      include: ["react", "react-dom", "react-router-dom", "recharts"],
    },

    ssr: {},
  };
});