#!/usr/bin/env node

const { execSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const os = require("os");

const cwd = process.cwd();

function log(message) {
  console.log(`[browser-worker] ${message}`);
}

function hasPackage(pkg) {
  try {
    require.resolve(pkg, { paths: [cwd] });
    return true;
  } catch {
    return false;
  }
}

function detectLibc() {
  if (process.platform !== "linux") {
    return null;
  }

  try {
    const report = process.report?.getReport?.();

    if (
      report &&
      report.header &&
      report.header.glibcVersionRuntime
    ) {
      return "glibc";
    }
  } catch {}

  try {
    const ldd = execSync("ldd --version 2>&1", {
      encoding: "utf8",
    });

    if (/musl/i.test(ldd)) {
      return "musl";
    }

    if (/glibc|gnu/i.test(ldd)) {
      return "glibc";
    }
  } catch {}

  return "unknown";
}

function resolveBindingPackage() {
  if (process.platform !== "linux") {
    return null;
  }

  if (process.arch !== "x64") {
    throw new Error(
      `Unsupported architecture: ${process.arch}`
    );
  }

  const libc = detectLibc();

  if (libc === "musl") {
    return "@rolldown/binding-linux-x64-musl";
  }

  // Cloudflare/Railpack/GitHub Linux runners
  // are normally glibc.
  return "@rolldown/binding-linux-x64-gnu";
}

function install(pkg) {
  log(`Installing ${pkg}`);

  execSync(
    `npm install --no-save --include=optional ${pkg}`,
    {
      cwd,
      stdio: "inherit",
      shell: true,
    }
  );
}

function main() {
  const binding = resolveBindingPackage();

  if (!binding) {
    log(
      `Skipping native binding install on ${process.platform}`
    );
    return;
  }

  if (hasPackage(binding)) {
    log(`Rolldown binding already present: ${binding}`);
    return;
  }

  log(
    `Missing Rolldown binding. Installing ${binding}...`
  );

  try {
    install(binding);
  } catch (error) {
    console.error(
      `[browser-worker] Failed installing ${binding}`
    );

    process.exitCode = 1;
  }
}

main();