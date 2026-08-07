#!/usr/bin/env node

const { spawnSync } = require("child_process");
const path = require("path");

function npmBin() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

const repoRoot = path.resolve(__dirname, "..", "..", "..");

function getLibc() {
  if (process.platform !== "linux") return null;

  try {
    const report = process.report?.getReport?.();
    const glibc =
      report?.header?.glibcVersionRuntime ||
      report?.header?.glibcVersionCompiler;

    if (glibc) {
      return "gnu";
    }
  } catch {}

  return "musl";
}

function resolveBinding() {
  const platform = process.platform;
  const arch = process.arch;

  if (platform === "linux" && arch === "x64") {
    return getLibc() === "gnu"
      ? "@rolldown/binding-linux-x64-gnu"
      : "@rolldown/binding-linux-x64-musl";
  }

  if (platform === "linux" && arch === "arm64") {
    return getLibc() === "gnu"
      ? "@rolldown/binding-linux-arm64-gnu"
      : "@rolldown/binding-linux-arm64-musl";
  }

  if (platform === "darwin" && arch === "x64") {
    return "@rolldown/binding-darwin-x64";
  }

  if (platform === "darwin" && arch === "arm64") {
    return "@rolldown/binding-darwin-arm64";
  }

  if (platform === "win32" && arch === "x64") {
    return "@rolldown/binding-win32-x64-msvc";
  }

  return null;
}

function hasPackage(pkg) {
  try {
    require.resolve(pkg);
    return true;
  } catch {
    return false;
  }
}

function install(pkg) {
  console.log(
    `[browser-worker] Installing native binding: ${pkg}`
  );

  const result = spawnSync(
    npmBin(),
    [
      "install",
      "--no-save",
      "--include=optional",
      pkg,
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
  const binding = resolveBinding();

  if (!binding) {
    console.log(
      "[browser-worker] No native Rolldown binding required."
    );
    process.exit(0);
  }

  if (hasPackage(binding)) {
    console.log(
      `[browser-worker] Native binding already installed: ${binding}`
    );
    process.exit(0);
  }

  if (install(binding) && hasPackage(binding)) {
    console.log(
      `[browser-worker] Native binding ready: ${binding}`
    );
    process.exit(0);
  }

  console.error(
    `[browser-worker] Failed installing ${binding}`
  );

  process.exit(1);
}

main();