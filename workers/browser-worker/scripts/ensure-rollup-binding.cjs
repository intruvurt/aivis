#!/usr/bin/env node

/*
 * Rollup native binding repair for CI environments.
 *
 * npm optional dependency bug can omit:
 *   @rollup/rollup-linux-x64-gnu
 *
 * This script installs ONLY the correct native package
 * for the running libc/platform.
 */

const { spawnSync } = require("child_process");
const path = require("path");

function npmBin() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

const repoRoot = path.resolve(__dirname, "..", "..", "..");

function detectLibc() {
  if (process.platform !== "linux") {
    return null;
  }

  try {
    const report = process.report?.getReport?.();

    if (
      report?.header?.glibcVersionRuntime
    ) {
      return "glibc";
    }
  } catch {}

  try {
    const output = require("child_process")
      .execSync("ldd --version 2>&1", {
        encoding: "utf8",
      });

    if (/musl/i.test(output)) {
      return "musl";
    }

    if (/glibc|gnu/i.test(output)) {
      return "glibc";
    }
  } catch {}

  return "glibc";
}


function resolveRollupBinding() {
  let rollupPkg;

  try {
    rollupPkg = require("rollup/package.json");
  } catch {
    return null;
  }

  const optional =
    rollupPkg.optionalDependencies || {};

  const platform = process.platform;
  const arch = process.arch;
  const libc = detectLibc();

  let name;

  if (platform === "linux" && arch === "x64") {
    name =
      libc === "musl"
        ? "@rollup/rollup-linux-x64-musl"
        : "@rollup/rollup-linux-x64-gnu";
  }

  else if (platform === "linux" && arch === "arm64") {
    name =
      libc === "musl"
        ? "@rollup/rollup-linux-arm64-musl"
        : "@rollup/rollup-linux-arm64-gnu";
  }

  else if (platform === "darwin" && arch === "x64") {
    name =
      "@rollup/rollup-darwin-x64";
  }

  else if (platform === "darwin" && arch === "arm64") {
    name =
      "@rollup/rollup-darwin-arm64";
  }

  else if (platform === "win32" && arch === "x64") {
    name =
      "@rollup/rollup-win32-x64-msvc";
  }

  else if (platform === "win32" && arch === "arm64") {
    name =
      "@rollup/rollup-win32-arm64-msvc";
  }

  if (!name) {
    return null;
  }

  if (!Object.prototype.hasOwnProperty.call(optional, name)) {
    return {
      name,
      version: "latest",
    };
  }

  return {
    name,
    version: optional[name],
  };
}


function hasPackage(name) {
  try {
    require.resolve(name);
    return true;
  } catch {
    return false;
  }
}


function installPackage(name, version) {
  const spec = `${name}@${version}`;

  console.warn(
    `[browser-worker] Installing Rollup binding ${spec}`
  );

  const result = spawnSync(
    npmBin(),
    [
      "install",
      "--no-save",
      "--include=optional",
      spec,
    ],
    {
      cwd: repoRoot,
      stdio: "inherit",
      shell: false,
    }
  );

  return result.status === 0;
}


function main() {
  const binding = resolveRollupBinding();

  if (!binding) {
    process.exit(0);
  }

  if (hasPackage(binding.name)) {
    console.log(
      `[browser-worker] Rollup binding already present: ${binding.name}`
    );
    process.exit(0);
  }


  if (
    installPackage(
      binding.name,
      binding.version
    )
    &&
    hasPackage(binding.name)
  ) {
    console.log(
      `[browser-worker] Rollup binding ready: ${binding.name}`
    );

    process.exit(0);
  }


  console.error(
    `[browser-worker] Failed to provision Rollup binding: ${binding.name}`
  );

  process.exit(1);
}


main();