#!/usr/bin/env node

/**
 * Ensures @rollup/rollup-linux-x64-gnu is installed on Linux systems.
 *
 * Background: npm install (used by some CI/CD like Cloudflare Pages) has a bug
 * where optional dependencies aren't always installed. This causes vite build
 * to fail on Linux when the platform-specific Rollup binary is missing.
 *
 * This script runs as a postinstall hook and manually installs the binary if:
 * 1. We're on a Linux x64 system
 * 2. The binary is not already present in node_modules
 *
 * IMPORTANT: This hook is BEST-EFFORT ONLY and must never fail the install.
 * In npm workspaces the package is hoisted to the repo root node_modules, so
 * the local check below can miss it even when it is installed. Running a
 * nested `npm install` from the workspace cwd can then race with the hoisted
 * layout (ENOTEMPTY) and abort the whole Cloudflare Pages / Railway build.
 * The root package.json postinstall already installs the Linux binary with a
 * safe try/catch, so any failure here is non-fatal by design.
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const platform = process.platform;
const arch = process.arch;

// Only target Linux x64
if (platform !== 'linux' || arch !== 'x64') {
  process.exit(0);
}

// Check the common hoisted locations first (workspace root, then local).
// In a workspace install the binary lives under the repo root node_modules,
// not under client/node_modules.
const candidates = [
  path.join(__dirname, '../../node_modules/@rollup/rollup-linux-x64-gnu/dist/rollup.linux-x64.so'),
  path.join(__dirname, '../../node_modules/rollup/node_modules/@rollup/rollup-linux-x64-gnu/dist/rollup.linux-x64.so'),
  path.join(__dirname, '../node_modules/@rollup/rollup-linux-x64-gnu/dist/rollup.linux-x64.so'),
];

for (const binaryPath of candidates) {
  if (fs.existsSync(binaryPath)) {
    console.log('[ensure-rollup-binary] ✓ @rollup/rollup-linux-x64-gnu already installed');
    process.exit(0);
  }
}

try {
  console.log('[ensure-rollup-binary] Installing @rollup/rollup-linux-x64-gnu...');
  execSync('npm install --no-save --include=optional @rollup/rollup-linux-x64-gnu', {
    cwd: path.join(__dirname, '..'),
    stdio: 'inherit',
  });
  console.log('[ensure-rollup-binary] ✓ Successfully installed @rollup/rollup-linux-x64-gnu');
} catch (error) {
  // Best-effort only: never fail the install. The root postinstall already
  // covers the Linux binary with its own try/catch, and Vite can resolve the
  // hoisted optional dependency from the lockfile in most environments.
  console.warn('[ensure-rollup-binary] ⚠ Skipped (non-fatal): could not install @rollup/rollup-linux-x64-gnu');
  console.warn(error.message);
  process.exit(0);
}
