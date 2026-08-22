#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
const { spawnSync, execSync } = require("child_process");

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
    // Exception: .d.ts declaration files must be copied.
    if (src.endsWith(".ts") && !src.endsWith(".d.ts")) return;
    fs.copyFileSync(src, dest);
  }
}

function verifyRuntimeShimPaths(distDir) {
  // Validate that all runtime shim imports use CORRECT relative paths:
  // - Root-level files (dist/*.js) must use ./types/*, not ../types/*
  // - Subdirectory files (dist/audit/*.js) can use ../types/*, ../../../types/* based on depth
  // - Any file using too many ../ (e.g., dist/audit/file.js using ../../types/) is invalid
  // This check recursively scans all .js files and validates depth-appropriate paths.
  const walk = (dir) => {
    const failures = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        failures.push(...walk(full));
        continue;
      }
      if (!entry.isFile() || !/\.(js|mjs|cjs)$/i.test(full)) continue;
      try {
        const content = fs.readFileSync(full, "utf8");
        const lines = content.split("\n");
        
        // Calculate expected relative path prefix for this file
        const rel = path.relative(dir, distDir);
        const normalized = rel.replace(/\\/g, "/");
        const depth = (normalized.match(/\.\./g) || []).length;
        let expectedPrefix;
        if (depth === 0) {
          expectedPrefix = "./types/"; // Root-level: must use ./types/
        } else {
          expectedPrefix = "../".repeat(depth) + "types/"; // Subdirs: use ../types/, ../../types/, etc.
        }
        
        for (let i = 0; i < lines.length; i++) {
          // Find any types/ imports
          const match = lines[i].match(
            /from\s+["']([^"']*types\/[^"']*)["']|import\(\s*["']([^"']*types\/[^"']*)["']\s*\)|require\(\s*["']([^"']*types\/[^"']*)["']\s*\)/,
          );
          if (!match) continue;
          
          const importPath = match[1] || match[2] || match[3];
          
          // Check if it uses a types/ import
          if (!importPath.includes("types/")) continue;
          
          // Verify the path matches expected prefix for this file's depth
          if (!importPath.startsWith(expectedPrefix)) {
            failures.push({
              file: full,
              line: i + 1,
              content: lines[i].slice(0, 100),
              importPath,
              expectedPrefix,
              depth,
            });
          }
        }
      } catch (e) {
        console.warn(
          `[shared] Warning: could not read ${full}: ${e && e.message}`,
        );
      }
    }
    return failures;
  };

  const failures = walk(distDir);
  if (failures.length > 0) {
    console.error("[shared] Invalid runtime shim paths detected:");
    failures.forEach((f) => {
      console.error(`  ${f.file}:${f.line}`);
      console.error(`    expected: "${f.expectedPrefix}..."`);
      console.error(`    found: "${f.importPath}"`);
      console.error(`    line: ${f.content.trim()}`);
    });
    throw new Error(
      `[shared] ${failures.length} invalid runtime shim path(s) detected. Fix by running rewrite before verification.`,
    );
  }
  console.log("[shared] Runtime path verification passed");
}

function copyRootRuntimeModules(rootDir, distDir) {
  // Some canonical runtime modules live at shared/*.js (not shared/src/*.js).
  // Preserve package-boundary invariants by ensuring they exist in dist when
  // dist consumers re-export them from dist/types/*.js.
  for (const entry of fs.readdirSync(rootDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    if (!entry.name.endsWith(".js")) continue;

    const from = path.join(rootDir, entry.name);
    const source = fs.readFileSync(from, "utf8");
    // Skip legacy workspace redirect wrappers like:
    // export * from '../../../shared/dist/...'
    // They are valid in source workspace context but invalid once copied to dist.
    if (source.includes("../../../shared/dist/")) {
      continue;
    }

    const to = path.join(distDir, entry.name);
    if (!fs.existsSync(to)) {
      fs.copyFileSync(from, to);
    }

    const mapFrom = `${from}.map`;
    const mapTo = `${to}.map`;
    if (fs.existsSync(mapFrom) && !fs.existsSync(mapTo)) {
      fs.copyFileSync(mapFrom, mapTo);
    }
  }
  console.log("[shared] Copied root runtime modules into dist");
}

const root = path.resolve(__dirname, "..");
const dist = path.join(root, "dist");
const src = path.join(root, "src");
const types = path.join(root, "types");

console.log("[shared] Cleaning dist directory");
rimraf(dist);

console.log("[shared] Compiling shared/src .ts files to .js for dist");
// Compile each .ts file in src/ to .js so they're available as runtime modules.
// This handles newly added .ts files (e.g., canonicalEntity.ts) that don't have
// pre-existing .js counterparts.
const glob = require("path");
const srcFiles = fs
  .readdirSync(src)
  .filter((f) => f.endsWith(".ts") && !f.endsWith(".d.ts"));
for (const file of srcFiles) {
  const tsPath = path.join(src, file);
  const jsPath = path.join(src, file.replace(/\.ts$/, ".js"));
  // Only compile if .js doesn't already exist (avoid overwriting hand-tuned .js)
  if (!fs.existsSync(jsPath)) {
    try {
      const tscBin = require.resolve("typescript/bin/tsc", { paths: [root] });
      execSync(
        `node "${tscBin}" --outDir "${src}" --module ES2022 --target ES2022 --moduleResolution node --declaration false --skipLibCheck "${tsPath}"`,
        {
          cwd: root,
          shell: true,
          stdio: "pipe",
        },
      );
      console.log(
        `[shared] Compiled ${file} -> ${file.replace(/\.ts$/, ".js")}`,
      );
    } catch (e) {
      console.warn(`[shared] Warning: could not compile ${file}: ${e.message}`);
    }
  }
}

console.log("[shared] Copying runtime sources to dist");
copyRecursive(src, dist);

copyRootRuntimeModules(root, dist);

// ── Rewrite ../types/ runtime imports to ./types/ ──
// Source files like entitlements.ts import from "../types/index.js" which is valid
// in the src layout but invalid once copied to dist/. Root dist/*.js files must
// reference ./types/ (sibling directory), not ../types/ (escapes dist/).
// Placeholder: rewriteDistRuntimeImports moved to run after all build stages
// (see end of script for final implementation)

console.log("[shared] Copying runtime type shims to dist/types");
copyRecursive(types, path.join(dist, "types"));

console.log("[shared] Running TypeScript to emit declaration files");
// Resolve local TypeScript binary deterministically from shared/node_modules
let tscPath;
try {
  tscPath = require.resolve("typescript/bin/tsc", { paths: [root] });
} catch (e) {
  console.error(
    "[shared] Failed to resolve local typescript binary. Install 'typescript' in shared package.",
  );
  console.error(e && e.message ? e.message : e);
  process.exit(1);
}
try {
  // Run the resolved tsc via node to avoid npm/npx resolution issues
  execSync(`node "${tscPath}" -p tsconfig.types.json`, {
    stdio: "inherit",
    cwd: root,
    shell: true,
  });
  // After emitting declarations into ./dist, flatten the structure so
  // declarations sit next to runtime JS files in ./dist. tsc with rootDir "."
  // and outDir "./dist" emits shared/src/* -> dist/src/* and shared/types/*
  // -> dist/types/*. We move dist/src/* and dist/types/* up one level into
  // dist/ so consumers get dist/index.d.ts, dist/tiers.d.ts, etc.
  try {
    // Flatten dist/src/* into dist/ (tsc emits shared/src/* -> dist/src/*)
    // The src/ tree contains minimal runtime stubs; the root shared/*.ts and
    // shared/types/*.ts files contain the comprehensive type definitions.
    // When flattening, prefer the existing (root/types) .d.ts over the src .d.ts
    // to avoid replacing comprehensive declarations with minimal stubs.
    // Also preserve root-level subpath entrypoints such as dist/audit.d.ts,
    // dist/evidence.d.ts, and dist/bragContract.d.ts by copying them from the
    // emitted dist/src tree when they are present.
    const distSrc = path.join(dist, "src");
    if (fs.existsSync(distSrc)) {
      console.log("[shared] Flattening emitted types from dist/src into dist/");
      for (const entry of fs.readdirSync(distSrc)) {
        const from = path.join(distSrc, entry);
        const to = path.join(dist, entry);
        // Skip dist/src/types/ — dist/types/ already has the comprehensive
        // declarations from shared/types/*.ts. The src/types/*.ts files are
        // minimal stubs that would overwrite the comprehensive versions.
        if (entry === "types") {
          rimraf(from);
          continue;
        }
        try {
          fs.mkdirSync(path.dirname(to), { recursive: true });
          if (fs.existsSync(to)) {
            // Merge directories recursively
            if (fs.statSync(from).isDirectory()) {
              copyRecursive(from, to);
              rimraf(from);
            } else {
              // For files: prefer existing .d.ts (from root/types) over src .d.ts.
              // Always copy .js and .d.ts.map from src (runtime shims).
              if (entry.endsWith(".d.ts") && !entry.endsWith(".d.ts.map")) {
                // Skip: keep the comprehensive root/types declaration unless the
                // target is a subpath entrypoint that doesn't exist yet.
                const subpathEntryPoints = [
                  "audit.d.ts",
                  "evidence.d.ts",
                  "bragContract.d.ts",
                ];
                if (subpathEntryPoints.includes(entry) && !fs.existsSync(to)) {
                  fs.copyFileSync(from, to);
                }
              } else {
                fs.copyFileSync(from, to);
              }
              rimraf(from);
            }
          } else {
            fs.renameSync(from, to);
          }
        } catch (e) {
          console.warn(
            "[shared] Failed to move type file",
            from,
            e && e.message,
          );
        }
      }
      rimraf(distSrc);
    }
    // NOTE: dist/types/* is intentionally NOT flattened. The root barrel
    // (dist/index.d.ts) references './types/index.js', and the types barrel
    // lives at dist/types/index.d.ts. Flattening it would overwrite the root
    // index.d.ts and break the package's exports map.
    // Move service-level d.ts files if they landed under a nested services dir
    const nestedServices = path.join(dist, "src", "services");
    const distServices = path.join(dist, "services");
    if (fs.existsSync(nestedServices)) {
      if (!fs.existsSync(distServices))
        fs.mkdirSync(distServices, { recursive: true });
      for (const f of fs.readdirSync(nestedServices)) {
        const from = path.join(nestedServices, f);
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

    // Rewrite '../types/...' and '../../types/...' references in flattened
    // top-level declaration files (dist/*.d.ts) to point to './types/...' so
    // they resolve correctly after the dist/src/* -> dist/* move. Files that
    // were at dist/src/index.d.ts referenced ../types/index.js; after moving
    // to dist/index.d.ts they must reference ./types/index.js. We only touch
    // top-level dist/*.d.ts files to avoid corrupting dist/types/*.d.ts which
    // may legitimately use ../types/ paths.
    try {
      for (const entry of fs.readdirSync(dist, { withFileTypes: true })) {
        if (entry.isFile() && entry.name.endsWith(".d.ts")) {
          const full = path.join(dist, entry.name);
          let content = fs.readFileSync(full, "utf8");
          const updated = content
            .replace(/\.\.\/\.\.\/types\//g, "./types/")
            .replace(/\.\.\/types\//g, "./types/");
          if (updated !== content) {
            fs.writeFileSync(full, updated, "utf8");
          }
        }
      }
      console.log(
        "[shared] Rewrote ../types -> ./types in top-level dist declarations",
      );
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
  const embedOutJs = path.join(root, "dist", "services", "embedAll.js");
  let embedAllCompiled = false;
  try {
    console.log("[shared] Compiling embedAll runtime JS and declarations");
    // Use resolved tsc binary
    execSync(
      `node "${tscPath}" src/services/embedAll.ts --outDir dist/services --declaration --module ES2022 --target ES2022 --moduleResolution node --esModuleInterop --skipLibCheck`,
      {
        stdio: "inherit",
        cwd: root,
        shell: true,
      },
    );
    embedAllCompiled = fs.existsSync(embedOutJs);
  } catch (e) {
    console.warn(
      "[shared] embedAll JS compile failed (non-fatal):",
      e && e.message ? e.message : e,
    );
  }
  // Emit fallback JS/d.ts only if tsc failed to produce embedAll runtime output.
  if (!embedAllCompiled) {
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
  }

  // Compile canonicalEntity.ts to JS so downstream consumers can import
  // the runtime functions (normalizeEntityName, generateEntityId, etc.)
  const canonicalEntityOutJs = path.join(root, "dist", "canonicalEntity.js");
  try {
    console.log(
      "[shared] Compiling canonicalEntity runtime JS and declarations",
    );
    execSync(
      `node "${tscPath}" src/canonicalEntity.ts --outDir dist --declaration --module ES2022 --target ES2022 --moduleResolution node --esModuleInterop --skipLibCheck`,
      {
        stdio: "inherit",
        cwd: root,
        shell: true,
      },
    );
    if (fs.existsSync(canonicalEntityOutJs)) {
      console.log("[shared] canonicalEntity runtime compilation passed");
    } else {
      console.warn(
        "[shared] canonicalEntity.js not found after compilation (non-fatal)",
      );
    }
  } catch (e) {
    console.warn(
      "[shared] canonicalEntity JS compile failed (non-fatal):",
      e && e.message ? e.message : e,
    );
  }
} catch (err) {
  console.error("[shared] tsc failed:", err && err.message ? err.message : err);
  process.exit(1);
}

// ── Final post-build rewrite: recursively fix all ../types/ imports ──
// This must run AFTER all JS generation (TypeScript compilation, embedAll, canonicalEntity)
// to catch every .js, .mjs, and .cjs file under dist/, including nested subdirectories.
// Files in subdirectories must use relative paths (e.g., ../../types) to reach dist/types/.
function rewriteAllRuntimeImportsRecursive(distDir) {
  const walk = (dir, depth = 0) => {
    const indent = "  ".repeat(depth);
    const rewritten = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        rewritten.push(...walk(full, depth + 1));
        continue;
      }
      if (!entry.isFile()) continue;
      // Process .js, .mjs, .cjs files
      if (!/\.(js|mjs|cjs)$/i.test(full)) continue;
      
      const relPath = path.relative(distDir, full);

      try {
        let content = fs.readFileSync(full, "utf8");
        const original = content;

        // Calculate the relative path from this file's directory to dist/types/
        // For files in dist/: use ./types/
        // For files in dist/audit/: use ../types/
        // For files in dist/services/: use ../types/
        // For deeper nesting (dist/a/b/c/): use ../../../types/ etc.
        const rel = path.relative(dir, distDir);
        // On Windows, path.relative returns backslashes; convert to forward slashes
        const normalized = rel.replace(/\\/g, "/");
        const depth = (normalized.match(/\.\./g) || []).length;
        let relPath;
        if (depth === 0) {
          relPath = "./types/";
        } else {
          relPath = "../".repeat(depth) + "types/";
        }

        // Replace any number of ../ before types/ with the correct relative path
        // This matches export/import/require with any number of ../
        content = content
          .replace(
            /from\s+["'](?:\.\.\/)+types\/([^"']+)["']/g,
            `from "${relPath}$1"`,
          )
          .replace(
            /import\(\s*["'](?:\.\.\/)+types\/([^"']+)["']\s*\)/g,
            `import("${relPath}$1")`,
          )
          .replace(
            /require\(\s*["'](?:\.\.\/)+types\/([^"']+)["']\s*\)/g,
            `require("${relPath}$1")`,
          );

        if (content !== original) {
          fs.writeFileSync(full, content, "utf8");
          rewritten.push(full);
        }
      } catch (e) {
        console.warn(
          `[shared] Failed to rewrite imports in ${full}:`,
          e && e.message,
        );
      }
    }
    return rewritten;
  };

  try {
    console.log(`[shared] Scanning ${distDir} for runtime imports to rewrite...`);
    const rewrittenFiles = walk(distDir);
    if (rewrittenFiles.length > 0) {
      console.log(
        `[shared] Rewrote runtime imports in ${rewrittenFiles.length} dist files`,
      );
      rewrittenFiles.forEach((f) => {
        console.log(`  - ${path.relative(distDir, f)}`);
      });
    } else {
      console.log("[shared] No runtime import rewrites needed");
    }
  } catch (e) {
    console.warn("[shared] Error during recursive rewrite:", e && e.message);
  }
}

console.log("[shared] Running final recursive runtime import rewrite");
rewriteAllRuntimeImportsRecursive(dist);

// Add diagnostic scan before verification to help debug any failures
console.log("[shared] Performing diagnostic scan for types/ imports...");
try {
  const scanWalk = (dir) => {
    const results = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        results.push(...scanWalk(full));
        continue;
      }
      if (!entry.isFile() || !/\.(js|mjs|cjs)$/i.test(full)) continue;
      try {
        const content = fs.readFileSync(full, "utf8");
        if (content.includes("types/")) {
          const lines = content.split("\n");
          for (let i = 0; i < lines.length; i++) {
            if (lines[i].includes("types/")) {
              results.push({
                file: path.relative(dist, full),
                line: i + 1,
                content: lines[i].slice(0, 80),
              });
            }
          }
        }
      } catch (e) {
        // ignore read errors in diagnostic
      }
    }
    return results;
  };
  
  const typesImports = scanWalk(dist);
  if (typesImports.length > 0) {
    console.log(`[shared] Found ${typesImports.length} types/ imports (diagnostic):`)
    typesImports.slice(0, 10).forEach((item) => {
      console.log(`  ${item.file}:${item.line}: ${item.content.trim()}`);
    });
    if (typesImports.length > 10) {
      console.log(`  ... and ${typesImports.length - 10} more`);
    }
  } else {
    console.log("[shared] ✓ No types/ imports found (clean state)");
  }
} catch (e) {
  console.warn("[shared] Diagnostic scan error (non-fatal):", e && e.message);
}

try {
  verifyRuntimeShimPaths(dist);
} catch (err) {
  console.error(err && err.message ? err.message : err);
  process.exit(1);
}

try {
  const verifyRuntimeImportsScript = path.join(
    __dirname,
    "verify-runtime-imports.mjs",
  );
  execSync(`node "${verifyRuntimeImportsScript}"`, {
    stdio: "inherit",
    cwd: root,
    shell: true,
  });
} catch (err) {
  console.error(
    "[shared] Runtime import resolver verification failed:",
    err && err.message ? err.message : err,
  );
  process.exit(1);
}

console.log("[shared] Build complete");

// Remove sourceMappingURL references from runtime JS in dist to avoid
// runtime sourcemap resolution for missing .ts sources while keeping
// the .map files available for offline debugging. This prevents Node from
// emitting warnings when maps reference non-distributed .ts files.
function stripSourceMapComments(distDir) {
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
        continue;
      }
      if (!entry.isFile()) continue;
      if (!full.endsWith(".js")) continue;
      try {
        let content = fs.readFileSync(full, "utf8");
        // remove both //# sourceMappingURL=... and //@ sourceMappingURL=...
        const updated = content.replace(/\/\/[#@] sourceMappingURL=.*$/gm, "");
        if (updated !== content) {
          fs.writeFileSync(full, updated, "utf8");
        }
      } catch (e) {
        console.warn(
          "[shared] Failed to strip sourceMappingURL in",
          full,
          e && e.message,
        );
      }
    }
  };
  try {
    walk(distDir);
    console.log(
      "[shared] Stripped sourceMappingURL comments from dist JS files",
    );
  } catch (e) {
    console.warn(
      "[shared] Error while stripping sourceMappingURL comments:",
      e && e.message,
    );
  }
}

stripSourceMapComments(dist);
