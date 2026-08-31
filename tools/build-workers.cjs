#!/usr/bin/env node
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const repoRoot = path.resolve(__dirname, "..");
const workersDir = path.join(repoRoot, "workers");

if (!fs.existsSync(workersDir)) {
  console.log("[build-workers] No workers/ directory found; skipping.");
  process.exit(0);
}

const entries = fs
  .readdirSync(workersDir, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name);

if (entries.length === 0) {
  console.log("[build-workers] No worker packages found; skipping.");
  process.exit(0);
}

let failed = false;
for (const name of entries) {
  const pkgPath = path.join(workersDir, name, "package.json");
  if (!fs.existsSync(pkgPath)) {
    console.log(`[build-workers] Skipping ${name} (no package.json)`);
    continue;
  }
  const pkg = require(pkgPath);
  const hasBuild = pkg.scripts && typeof pkg.scripts.build === "string";
  const hasTypecheck = pkg.scripts && typeof pkg.scripts.typecheck === "string";
  if (!hasBuild && !hasTypecheck) {
    console.log(
      `[build-workers] No build/typecheck script for ${name}; skipping.`,
    );
    continue;
  }

  // A "build" that is just a typecheck alias produces no dist/ — skip dist/ check.
  const buildIsJustTypecheck =
    hasBuild && pkg.scripts.build.trim() === "npm run typecheck";

  const cmd = hasBuild ? ["run", "build"] : ["run", "typecheck"];

  console.log(`[build-workers] Executing npm ${cmd.join(" ")} in ${name}`);
  // Prefer invoking npm in the worker folder to respect their local devDependencies
  const res = spawnSync("npm", cmd, {
    cwd: path.join(workersDir, name),
    stdio: "inherit",
    shell: true,
  });
  if (res.error || res.status !== 0) {
    console.error(
      `[build-workers] Worker ${name} failed (status=${res.status}).`,
    );
    failed = true;
  }

  // Workers that only have typecheck (no build) do not produce dist/ artifacts.
  // Also skip dist/ check when build script is just a typecheck alias.
  if (hasBuild && !buildIsJustTypecheck) {
    const distDir = path.join(workersDir, name, "dist");
    if (!fs.existsSync(distDir)) {
      console.error(
        `[build-workers] ERROR: missing ${distDir} after build for ${name}.`,
      );
      failed = true;
    } else {
      const artifactCount = fs
        .readdirSync(distDir)
        .filter((f) =>
          [".js", ".mjs", ".cjs"].some((ext) => f.endsWith(ext)),
        ).length;
      if (artifactCount === 0) {
        console.error(
          `[build-workers] ERROR: no JavaScript artifacts found in ${distDir} for ${name}.`,
        );
        failed = true;
      }
    }
  }
}

if (failed) process.exit(1);
console.log("[build-workers] All workers processed successfully.");
