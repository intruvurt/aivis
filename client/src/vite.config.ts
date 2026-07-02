import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";

import { homepageEnforcementPlugin } from "../src/build/homepageEnforcementPlugin";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Vite plugin wiring happens HERE.
 * Do NOT import fs/path-heavy validation at module scope elsewhere.
 */
export default defineConfig(({ mode }) => {
  const root = process.cwd();
  const env = loadEnv(mode, root, "VITE_");

  const apiUrl = (env.VITE_API_URL || "https://api.aivis.biz").replace(/\/$/, "");

  function jsonLdValidationPlugin(): Plugin {
    return {
      name: "json-ld-validation",
      buildStart() {
        console.warn(
          "[vite] JSON-LD validation skipped (safe stub to avoid bundling AJV into config phase)"
        );
      },
    };
  }

  return {
    base: env.VITE_BASE_PATH || "/",

    plugins: [
      // ✅ YOUR CONTRACT GUARD (THIS IS THE IMPORTANT FIX)
      homepageEnforcementPlugin(),

      // optional stub validator
      jsonLdValidationPlugin(),

      // react
      react(),
    ],

    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
        "@components": path.resolve(__dirname, "./src/components"),
        "@context": path.resolve(__dirname, "./src/context"),
        "@constants": path.resolve(__dirname, "./src/constants"),
        "@views": path.resolve(__dirname, "./src/views"),
        "@pages": path.resolve(__dirname, "./src/pages"),
        "@hooks": path.resolve(__dirname, "./src/hooks"),
        "@utils": path.resolve(__dirname, "./src/utils"),
        "@stores": path.resolve(__dirname, "./src/stores"),
        "@types": path.resolve(__dirname, "./src/types"),
      },
    },

    build: {
      outDir: "dist",
      emptyOutDir: true,
      sourcemap: mode !== "production",
    },

    server: {
      host: true,
      port: Number(env.VITE_PORT) || 5173,
      strictPort: false,

      proxy: {
        "/api": {
          target: apiUrl,
          changeOrigin: true,
          secure: true,
          rewrite: (p) => p.replace(/^\/api/, ""),
        },
      },
    },

    define: {
      __APP_ENV__: JSON.stringify(mode),
    },
  };
});