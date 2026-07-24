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
  // After emitting declarations into ./dist/types, flatten the structure so
  // declarations sit next to runtime JS files in ./dist. This keeps the
  // package layout consistent for consumers (dist/index.d.ts, dist/tiers.d.ts,
  // dist/services/*.d.ts) rather than nested under dist/types/src/...
  try {
    const typesOut = path.join(dist, "types");
    const srcTypes = path.join(typesOut, "src");
    if (fs.existsSync(srcTypes)) {
      console.log(
        "[shared] Flattening emitted types from dist/types/src into dist/",
      );
      for (const entry of fs.readdirSync(srcTypes)) {
        const from = path.join(srcTypes, entry);
        const to = path.join(dist, entry);
        try {
          fs.mkdirSync(path.dirname(to), { recursive: true });
          fs.renameSync(from, to);
        } catch (e) {
          console.warn(
            "[shared] Failed to move type file",
            from,
            e && e.message,
          );
        }
      }
    }
    // Move service-level d.ts files
    const typesServices = path.join(typesOut, "services");
    const distServices = path.join(dist, "services");
    if (fs.existsSync(typesServices)) {
      if (!fs.existsSync(distServices))
        fs.mkdirSync(distServices, { recursive: true });
      for (const f of fs.readdirSync(typesServices)) {
        const from = path.join(typesServices, f);
        const to = path.join(distServices, f);
        try {
          fs.renameSync(from, to);
        } catch (e) {
          console.warn(
            "[shared] Failed to move service type",
            from,
            e && e.message,
          );
        }
      }
    }
    // Clean up the intermediate types folder
    rimraf(typesOut);

    // Rewrite any lingering '../types/...' references in emitted declaration
    // files to point to './types/...', which matches the flattened layout.
    try {
      const indexDts = path.join(dist, "index.d.ts");
      if (fs.existsSync(indexDts)) {
        let content = fs.readFileSync(indexDts, "utf8");
        const updated = content.replace(/\.\.\/types\//g, "./types/");
        if (updated !== content) {
          fs.writeFileSync(indexDts, updated, "utf8");
          console.log(
            "[shared] Rewrote ../types -> ./types in dist/index.d.ts",
          );
        }
      }
    } catch (e) {
      console.warn(
        "[shared] Failed to rewrite type import paths:",
        e && e.message ? e.message : e,
      );
    }
  } catch (e) {
    console.warn(
      "[shared] Post-process types flattening failed:",
      e && e.message ? e.message : e,
    );
  }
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
