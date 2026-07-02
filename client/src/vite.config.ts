import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import viteCompression from "vite-plugin-compression";
import path from "node:path";

import { homepageEnforcementPlugin } from "../src/build/homepageEnforcementPlugin";
import { queryRouteValidationPlugin } from "../src/build/queryRouteValidation";

/**
 * SAFE RULE:
 * Do NOT use fileURLToPath in Vite config.
 * Vite already runs in CWD context.
 */

function jsonLdValidationPlugin(): Plugin {
  return {
    name: "json-ld-validation",
    buildStart() {
      console.warn(
        "[vite] JSON-LD validation skipped (ajv avoided during config bundling)"
      );
    },
  };
}

export default defineConfig(({ mode }) => {
  const isProd = mode === "production";

  return {
    plugins: [
      homepageEnforcementPlugin(),
      jsonLdValidationPlugin(),
      queryRouteValidationPlugin(),
      react(),

      // Compression
      viteCompression({
        algorithm: "gzip",
        ext: ".gz",
        deleteOriginFile: false,
      }),
      viteCompression({
        algorithm: "brotliCompress",
        ext: ".br",
        deleteOriginFile: false,
      }),
    ],

    resolve: {
      alias: {
        "@": path.resolve(process.cwd(), "src"),
        "@components": path.resolve(process.cwd(), "src/components"),
        "@context": path.resolve(process.cwd(), "src/context"),
        "@constants": path.resolve(process.cwd(), "src/constants"),
        "@views": path.resolve(process.cwd(), "src/views"),
        "@pages": path.resolve(process.cwd(), "src/pages"),
        "@hooks": path.resolve(process.cwd(), "src/hooks"),
        "@utils": path.resolve(process.cwd(), "src/utils"),
        "@stores": path.resolve(process.cwd(), "src/stores"),
        "@types": path.resolve(process.cwd(), "src/types"),
      },
    },

    server: {
      host: true,
      port: 5173,
      strictPort: false,
      proxy: {
        "/api": {
          target: "https://aivis.biz",
          changeOrigin: true,
          secure: true,
        },
      },
    },

    build: {
      outDir: "dist",
      sourcemap: !isProd,
      emptyOutDir: true,
      target: "es2020",
      assetsInlineLimit: 4096,
      reportCompressedSize: false,

      rollupOptions: {
        output: {
          manualChunks(id) {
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
              id.includes("react-router")
            )
              return "react-vendor";

            if (id.includes("framer-motion")) return "motion";
            if (id.includes("recharts")) return "recharts";
            if (id.includes("lucide-react")) return "icons";
            if (id.includes("react-hot-toast")) return "feedback";

            if (id.includes("@supabase/")) return "supabase";
            if (id.includes("stripe")) return "stripe";
            if (id.includes("@radix-ui/")) return "ui-vendor";
            if (id.includes("@dnd-kit/")) return "dndkit";
            if (id.includes("date-fns")) return "datefns";
            if (id.includes("axios")) return "http";
            if (id.includes("posthog")) return "analytics";

            if (id.includes("@sentry/")) return;

            return;
          },
        },
      },
    },

    optimizeDeps: {
      include: ["react", "react-dom", "react-router-dom", "recharts"],
    },
  };
});