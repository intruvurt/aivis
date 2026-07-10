#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

function rimraf(p) {
  if (!fs.existsSync(p)) return;
  fs.rmSync(p, { recursive: true, force: true });
}

function copyRecursive(src, dest) {
  if (!fs.existsSync(src)) return;
  const stat = fs.statSync(src);
  if (stat.isDirectory()) {
    if (!fs.existsSync(dest)) fs.mkdirSync(dest, { recursive: true });
    for (const entry of fs.readdirSync(src)) {
      copyRecursive(path.join(src, entry), path.join(dest, entry));
    }
  } else {
    fs.copyFileSync(src, dest);
  }
}

const root = path.resolve(__dirname, "..");
const dist = path.join(root, "dist");
const src = path.join(root, "src");

console.log("[shared] Cleaning dist directory");
rimraf(dist);

console.log("[shared] Copying runtime sources to dist");
copyRecursive(src, dist);

console.log("[shared] Running TypeScript to emit declaration files");
const res = spawnSync("npx", ["tsc", "-p", "tsconfig.types.json"], {
  stdio: "inherit",
  cwd: root,
  shell: false,
});

if (res.status !== 0) {
  console.error("[shared] tsc failed with exit code", res.status);
  process.exit(res.status || 1);
}

console.log("[shared] Build complete");
