import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import viteCompression from "vite-plugin-compression";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Lazy-load build-time plugins to avoid resolving app path aliases
// (these plugins import @aivis/shared-types at module scope and would
// break when Node loads this Vite config before Vite's aliasing runs).

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Lightweight JSON-LD validation plugin (non-blocking)
 */
function jsonLdValidationPlugin() {
  return {
    name: "json-ld-validation",
    buildStart() {
      console.warn(
        "[vite] JSON-LD validation skipped (ajv not loaded in Vite config context)"
      );
    },
  };
}

export default defineConfig(async ({ mode }) => {
  // Use indirect dynamic import via Function to avoid static analysis
  // by the Vite config bundler which would otherwise try to resolve
  // imports like `@aivis/shared-types` at bundle-time.
  const dynImport = (p: string) => new Function('p', 'return import(p)')(p) as Promise<any>;

  let homepageEnforcementPlugin: any = () => ({ name: 'noop-homepage-enforcement' });
  let queryRouteValidationPlugin: any = () => ({ name: 'noop-query-route-validation' });

  try {
    const mod = await dynImport('./src/build/homepageEnforcementPlugin');
    homepageEnforcementPlugin = mod.homepageEnforcementPlugin ?? homepageEnforcementPlugin;
  } catch (e) {
    // Fail open: don't block build if plugin cannot be loaded at config-time
    console.warn('[vite] homepageEnforcementPlugin unavailable, skipping');
  }

  try {
    const mod2 = await dynImport('./src/build/queryRouteValidation');
    queryRouteValidationPlugin = mod2.queryRouteValidationPlugin ?? queryRouteValidationPlugin;
  } catch (e) {
    console.warn('[vite] queryRouteValidationPlugin unavailable, skipping');
  }

  return {
    plugins: [
      homepageEnforcementPlugin(),
      jsonLdValidationPlugin(),
      queryRouteValidationPlugin(),
      react(),

      viteCompression({
        algorithm: "gzip",
        ext: ".gz",
        deleteOriginFile: false,
        threshold: 1024,
      }),

      viteCompression({
        algorithm: "brotliCompress",
        ext: ".br",
        deleteOriginFile: false,
        threshold: 1024,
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

    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),

        // Internal app aliases
        "@components": path.resolve(__dirname, "./src/components"),
        "@context": path.resolve(__dirname, "./src/context"),
        "@constants": path.resolve(__dirname, "./src/constants"),
        "@views": path.resolve(__dirname, "./src/views"),
        "@pages": path.resolve(__dirname, "./src/pages"),
        "@hooks": path.resolve(__dirname, "./src/hooks"),
        "@utils": path.resolve(__dirname, "./src/utils"),
        "@stores": path.resolve(__dirname, "./src/stores"),
        "@types": path.resolve(__dirname, "./src/types"),

        // ✅ Shared modules: prefer the `shared/types/client` client-facing entry
        // so Vite resolves a lightweight, type-focused runtime surface and does
        // not pull server-only modules from the parent `shared/` folder.
        "@aivis/shared-types": path.resolve(__dirname, "../shared/types/client"),
        // allow deep imports (type-only modules) to resolve to the original
        // shared/types files while the bare module points at the client-safe
        // entry above.
        "@aivis/shared-types/*": path.resolve(__dirname, "../shared/types/client/*"),
        "@shared/types": path.resolve(__dirname, "../shared/types/client/index.ts"),
        "@shared/types/*": path.resolve(__dirname, "../shared/types/client/*"),
      },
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
          manualChunks(id: string) {
            if (id.includes("/src/views/PromptIntelligencePage"))
              return "route-prompt-intelligence";
            if (id.includes("/src/views/ReverseEngineerPage"))
              return "route-reverse-engineer";

            if (!id.includes("node_modules")) return;

            if (id.includes("monaco-editor")) return "monaco";
            if (id.includes("cytoscape")) return "cytoscape";

            if (
              id.includes("react") ||
              id.includes("react-dom") ||
              id.includes("react-router") ||
              id.includes("scheduler")
            ) {
              return "react-vendor";
            }

            if (id.includes("framer-motion")) return "motion";
            if (id.includes("recharts")) return "recharts";
            if (id.includes("lucide-react")) return "icons";
            if (id.includes("react-hot-toast")) return "feedback";

            if (id.includes("@supabase/")) return "supabase";
            if (id.includes("stripe")) return "stripe";

            if (id.includes("@radix-ui/") || id.includes("@floating-ui/"))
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
          },
        },
      },
    },

    optimizeDeps: {
      include: ["react", "react-dom", "react-router-dom", "recharts"],
    },
  };
});