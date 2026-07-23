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
    // Skip copying TypeScript source files into dist to avoid exposing
    // .ts files to downstream TypeScript projects that consume the package
    // (they should use the emitted .js and .d.ts files instead).
    if (src.endsWith(".ts")) return;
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
const npmCmd = "npm";
// Use `npm exec` to run tsc so we rely on npm's exec resolution which is
// robust across Windows and CI environments.
try {
  const { execSync } = require("child_process");
  execSync(`${npmCmd} exec -- tsc -p tsconfig.types.json`, {
    stdio: "inherit",
    cwd: root,
    shell: true,
  });
  // Also compile critical runtime TS files to JS so downstream consumers
  // (server, Docker) can import them from the packaged dist. We specifically
  // compile `src/services/embedAll.ts` to `dist/services/embedAll.js`.
  try {
    console.log("[shared] Compiling embedAll runtime JS and declarations");
    execSync(
      `${npmCmd} exec -- tsc src/services/embedAll.ts --outDir dist/services --declaration --module ES2022 --target ES2022 --moduleResolution node`,
      {
        stdio: "inherit",
        cwd: root,
        shell: true,
      },
    );
  } catch (e) {
    console.warn(
      "[shared] embedAll JS compile failed (non-fatal):",
      e && e.message ? e.message : e,
    );
  }
  // Emit fallback JS/d.ts if the above tsc call didn't produce outputs
  try {
    const emitScript = path.join(__dirname, "emit-embedAll.cjs");
    console.log("[shared] Running embedAll emitter fallback");
    execSync(`node "${emitScript}"`, {
      stdio: "inherit",
      cwd: root,
      shell: true,
    });
  } catch (e) {
    console.warn(
      "[shared] embedAll emitter failed (non-fatal):",
      e && e.message ? e.message : e,
    );
  }
} catch (err) {
  console.error("[shared] tsc failed:", err && err.message ? err.message : err);
  process.exit(1);
}

console.log("[shared] Build complete");
