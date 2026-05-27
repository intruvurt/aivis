import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { validateHomepageContract } from "./src/homepage/homepage.validate";
import { queryRouteValidationPlugin } from "./src/build/queryRouteValidation";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function homepageEnforcementPlugin(): Plugin {
  return {
    name: "homepage-enforcement",
    buildStart() {
      const errors = validateHomepageContract();
      if (errors.length > 0) {
        const details = errors.map((e) => `  ✗ ${e.code}: ${e.message}`).join("\n");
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
      console.warn("[vite] JSON-LD build-time validation skipped to avoid hard dependency on ajv during config bundling");
    },
  };
}

export default defineConfig(async ({ mode }) => ({
  plugins: [
    homepageEnforcementPlugin(),
    jsonLdValidationPlugin(),
    queryRouteValidationPlugin(),
    react(),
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
      "@shared": path.resolve(__dirname, "../shared"),
    },
    preserveSymlinks: false,
  },

  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: mode !== "production",
    modulePreload: true,
    cssCodeSplit: true,
    chunkSizeWarningLimit: 550,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("/src/views/PromptIntelligencePage")) return "route-prompt-intelligence";
          if (id.includes("/src/views/ReverseEngineerPage")) return "route-reverse-engineer";
          if (id.includes("/src/views/AnalyzePage") || id.includes("/src/views/AnalyzeCognitionView")) {
            return "route-analyze";
          }
          // Co-locate cognition components with their tightly-coupled lib/store modules
          // to break the route-analyze → replayEngine → feature-cognition circular TDZ.
          if (id.includes("/src/components/cognition/")) return "feature-cognition";
          if (
            id.includes("/src/lib/replayEngine") ||
            id.includes("/src/lib/graphEventBus") ||
            id.includes("/src/stores/replayStore")
          ) return "feature-cognition";

          if (!id.includes("node_modules")) return;

          // Keep React internals in one shared vendor path to avoid stale split-chunk mismatches.
          if (id.includes('/react/') || id.includes('/react-dom') || id.includes('/react-router') || id.includes('/scheduler/')) return 'react-vendor';
          if (id.includes("framer-motion")) return "motion";
          if (id.includes("recharts")) return "recharts";
          if (id.includes("lucide-react")) return "icons";
          if (id.includes("react-hot-toast")) return "feedback";

          // Split large catch-all vendor into focused named chunks
          if (id.includes("@supabase/")) return "supabase";
          if (id.includes("stripe")) return "stripe";
          if (id.includes("@radix-ui/") || id.includes("@floating-ui/")) return "ui-vendor";
          if (id.includes("@dnd-kit/")) return "dndkit";
          if (id.includes("date-fns")) return "datefns";
          if (id.includes("axios") || id.includes("superagent")) return "http";
          if (id.includes("posthog")) return "analytics";
          // Keep Sentry dynamically imported to avoid empty/manual chunk warnings.
          if (id.includes("@sentry/")) return;
          if (
            id.includes("highlight.js") ||
            id.includes("prismjs") ||
            id.includes("marked") ||
            id.includes("/markdown")
          ) return "syntax";

          // Leave remaining dependencies to Rollup's default chunking heuristics.
          return;
        },
      },
    },
  },

  optimizeDeps: {
    include: ["react", "react-dom", "react-router-dom", "recharts"],
  },
  ssr: {
    external: ['framer-motion', 'motion', 'motion-dom'],
    resolve: {
      conditions: ['browser', 'module', 'main'],
    },
  },
}));
