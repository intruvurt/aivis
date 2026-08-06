#!/usr/bin/env node
/*
 * Workaround for npm optional-dependency omission (npm/cli#4828)
 * affecting Rolldown native bindings in CI.
 */

const { spawnSync } = require("child_process");
const path = require("path");

function npmBin() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

// Repo root = three levels up from workers/browser-worker/scripts/.
const repoRoot = path.resolve(__dirname, "..", "..", "..");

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

  const candidates = [];
  if (platform === "linux" && arch === "x64") {
    candidates.push(
      "@rolldown/binding-linux-x64-gnu",
      "@rolldown/binding-linux-x64-musl",
    );
  } else if (platform === "linux" && arch === "arm64") {
    candidates.push(
      "@rolldown/binding-linux-arm64-gnu",
      "@rolldown/binding-linux-arm64-musl",
    );
  } else if (platform === "darwin" && arch === "x64") {
    candidates.push("@rolldown/binding-darwin-x64");
  } else if (platform === "darwin" && arch === "arm64") {
    candidates.push("@rolldown/binding-darwin-arm64");
  } else if (platform === "win32" && arch === "x64") {
    candidates.push("@rolldown/binding-win32-x64-msvc");
  } else if (platform === "win32" && arch === "arm64") {
    candidates.push("@rolldown/binding-win32-arm64-msvc");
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
    process.exit(0);
  }

  const exactSpec = `${binding.name}@${binding.version}`;
  if (installPackage(exactSpec) && hasPackage(binding.name)) {
    console.log(
      `[browser-worker] Rolldown binding ready: ${binding.name}@${binding.version}`,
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
      console.log(
        `[browser-worker] Rolldown fallback binding ready: ${sibling}`,
      );
      process.exit(0);
    }
  }

  console.error(
    `[browser-worker] Failed to provision Rolldown native binding (${binding.name}).`,
  );
  process.exit(1);
})();
