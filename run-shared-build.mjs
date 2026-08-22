#!/usr/bin/env node
import { execSync } from "child_process";
import process from "process";
import path from "path";
import { fileURLToPath } from "url";

const __dir = path.dirname(fileURLToPath(import.meta.url));

try {
  console.log("[runner] Starting shared build...");
  execSync("npm --workspace shared run build", {
    cwd: __dir,
    stdio: "inherit",
  });
  console.log("[runner] Build succeeded");
  process.exit(0);
} catch (err) {
  console.error("[runner] Build failed");
  process.exit(1);
}
