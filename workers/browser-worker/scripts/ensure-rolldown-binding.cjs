#!/usr/bin/env node
/*
 * Workaround for npm optional-dependency omission (npm/cli#4828)
 * affecting Rolldown native bindings in CI.
 *
 * This resolves the SINGLE native binding matching the running platform /
 * architecture / libc. It never attempts to install a sibling libc variant
 * (e.g. -musl on a glibc host), which would fail with EBADPLATFORM and break
 * the build on normal (non-Alpine) Linux runners.
 */

const { spawnSync } = require("child_process");
const path = require("path");

function npmBin() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

// Repo root = three levels up from workers/browser-worker/scripts/.
const repoRoot = path.resolve(__dirname, "..", "..", "..");

/**
 * Detect the libc implementation for the running Linux process.
 * Defaults to "glibc" on any failure or when no report is available.
 * Glibc detection uses the runtime glibc version exposed by Node's report;
 * Alpine/musl images produce no glibcVersionRuntime, so they map to "musl".
 */
function detectLibc() {
  try {
    const report = process.report?.getReport?.();
    if (report?.header?.glibcVersionRuntime) return "glibc";
    return "musl";
  } catch {
    return "glibc";
  }
}

/**
 * Resolve the exact native binding package for this platform/arch/libc.
 * Returns null for unsupported platforms or when the version isn't pinned in
 * rolldown's optionalDependencies (non-native / no mapping).
 */
function resolveOptionalBinding() {
  let rolldownPkg;
  try {
    rolldownPkg = require("rolldown/package.json");
  } catch {
    return null;
  }

  const opt = rolldownPkg.optionalDependencies || {};
  const arch = process.arch;
  const platform = process.platform;
  const libc = detectLibc();

  let target = null;
  if (platform === "linux" && arch === "x64") {
    target =
      libc === "musl"
        ? "@rolldown/binding-linux-x64-musl"
        : "@rolldown/binding-linux-x64-gnu";
  } else if (platform === "linux" && arch === "arm64") {
    target =
      libc === "musl"
        ? "@rolldown/binding-linux-arm64-musl"
        : "@rolldown/binding-linux-arm64-gnu";
  } else if (platform === "darwin" && arch === "x64") {
    target = "@rolldown/binding-darwin-x64";
  } else if (platform === "darwin" && arch === "arm64") {
    target = "@rolldown/binding-darwin-arm64";
  } else if (platform === "win32" && arch === "x64") {
    target = "@rolldown/binding-win32-x64-msvc";
  } else if (platform === "win32" && arch === "arm64") {
    target = "@rolldown/binding-win32-arm64-msvc";
  }

  if (!target) {
    console.warn(
      `[browser-worker] Unsupported platform ${platform}/${arch}; no native rolldown binding required.`,
    );
    return null;
  }

  if (!Object.prototype.hasOwnProperty.call(opt, target)) {
    console.warn(
      `[browser-worker] Binding ${target} not declared in rolldown optionalDependencies; skipping.`,
    );
    return null;
  }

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
    `[browser-worker] Missing Rolldown binding. Installing ${spec} from repo root...`,
  );
  // Install from the repo root so the binding lands in the hoisted root
  // node_modules where the hoisted `rolldown` package resolves it. Installing
  // from the worker cwd puts it in workers/browser-worker/node_modules, which
  // the root-hoisted rolldown cannot see (causes "Cannot find native binding").
  const result = spawnSync(
    npmBin(),
    ["install", "--no-save", "--include=optional", spec],
    { cwd: repoRoot, stdio: "inherit", shell: false },
  );
  return result.status === 0;
}

(function main() {
  const binding = resolveOptionalBinding();
  if (!binding) {
    // Non-native platform or no optional mapping found.
    process.exit(0);
  }

  if (hasPackage(binding.name)) {
    console.log(
      `[browser-worker] Rolldown binding already ready: ${binding.name}`,
    );
    process.exit(0);
  }

  const exactSpec = `${binding.name}@${binding.version}`;
  if (installPackage(exactSpec) && hasPackage(binding.name)) {
    console.log(
      `[browser-worker] Rolldown binding ready: ${binding.name}@${binding.version}`,
    );
    process.exit(0);
  }

  console.error(
    `[browser-worker] Failed to provision Rolldown native binding (${binding.name}).`,
  );
  process.exit(1);
})();
