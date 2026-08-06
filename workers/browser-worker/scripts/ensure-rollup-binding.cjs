#!/usr/bin/env node
/*
 * Workaround for npm optional-dependency omission (npm/cli#4828)
 * affecting Rollup native bindings in CI/Cloudflare builds.
 *
 * Vite 8 depends on Rollup, which loads a platform-specific native binding
 * (e.g. @rollup/rollup-linux-x64-gnu). npm sometimes omits these optional
 * dependencies, causing:
 *   Error: Cannot find module @rollup/rollup-linux-x64-gnu
 *
 * This mirrors the Dockerfile workaround:
 *   npm install --no-save --include=optional @rollup/rollup-linux-x64-gnu@4.62.3
 */

const { spawnSync } = require("child_process");
const path = require("path");

function npmBin() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

// Repo root = three levels up from workers/browser-worker/scripts/.
const repoRoot = path.resolve(__dirname, "..", "..", "..");

function resolveRollupBinding() {
  let rollupPkg;
  try {
    rollupPkg = require("rollup/package.json");
  } catch {
    return null;
  }

  const opt = rollupPkg.optionalDependencies || {};
  const arch = process.arch;
  const platform = process.platform;

  const candidates = [];
  if (platform === "linux" && arch === "x64") {
    candidates.push(
      "@rollup/rollup-linux-x64-gnu",
      "@rollup/rollup-linux-x64-musl",
    );
  } else if (platform === "linux" && arch === "arm64") {
    candidates.push(
      "@rollup/rollup-linux-arm64-gnu",
      "@rollup/rollup-linux-arm64-musl",
    );
  } else if (platform === "darwin" && arch === "x64") {
    candidates.push("@rollup/rollup-darwin-x64");
  } else if (platform === "darwin" && arch === "arm64") {
    candidates.push("@rollup/rollup-darwin-arm64");
  } else if (platform === "win32" && arch === "x64") {
    candidates.push("@rollup/rollup-win32-x64-msvc");
  } else if (platform === "win32" && arch === "arm64") {
    candidates.push("@rollup/rollup-win32-arm64-msvc");
  }

  const target = candidates.find((name) =>
    Object.prototype.hasOwnProperty.call(opt, name),
  );
  if (!target) return null;

  return { name: target, version: opt[target] || "latest" };
}

function hasPackage(name) {
  try {
    require.resolve(name);
    return true;
  } catch {
    return false;
  }
}

function installPackage(spec) {
  console.warn(
    `[browser-worker] Missing Rollup binding. Installing ${spec} from repo root...`,
  );
  // Install from the repo root so the binding lands in the hoisted root
  // node_modules where the hoisted `rollup` package resolves it.
  const result = spawnSync(
    npmBin(),
    ["install", "--no-save", "--include=optional", spec],
    { cwd: repoRoot, stdio: "inherit", shell: false },
  );
  return result.status === 0;
}

(function main() {
  const binding = resolveRollupBinding();
  if (!binding) {
    // Non-native platform or no optional mapping found.
    process.exit(0);
  }

  if (hasPackage(binding.name)) {
    process.exit(0);
  }

  const exactSpec = `${binding.name}@${binding.version}`;
  if (installPackage(exactSpec) && hasPackage(binding.name)) {
    console.log(
      `[browser-worker] Rollup binding ready: ${binding.name}@${binding.version}`,
    );
    process.exit(0);
  }

  // If GNU/musl mismatch happens, try sibling variant as fallback.
  const sibling = binding.name.endsWith("-gnu")
    ? binding.name.replace(/-gnu$/, "-musl")
    : binding.name.endsWith("-musl")
      ? binding.name.replace(/-musl$/, "-gnu")
      : null;

  if (sibling) {
    if (installPackage(sibling) && hasPackage(sibling)) {
      console.log(`[browser-worker] Rollup fallback binding ready: ${sibling}`);
      process.exit(0);
    }
  }

  console.error(
    `[browser-worker] Failed to provision Rollup native binding (${binding.name}).`,
  );
  process.exit(1);
})();
