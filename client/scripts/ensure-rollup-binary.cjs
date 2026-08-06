#!/usr/bin/env node

/**
 * Ensures @rollup/rollup-linux-x64-gnu is installed on Linux systems.
 *
 * Background: npm install (used by some CI/CD like Cloudflare Pages) has a bug
 * (npm/cli#4828) where optional dependencies aren't always installed. This
 * causes `vite build` to fail on Linux with:
 *   Error: Cannot find module @rollup/rollup-linux-x64-gnu
 *
 * This script runs as a postinstall hook and manually installs the binary if:
 * 1. We're on a Linux x64 system
 * 2. The binary is not already present in node_modules
 *
 * IMPORTANT: In npm workspaces the package is hoisted to the repo root
 * node_modules, so the local check below can miss it even when it is installed.
 * The install MUST run from the repo root (not the workspace cwd): a nested
 * `npm install` from client/ races with the hoisted layout (ENOTEMPTY) and
 * aborts the whole Cloudflare Pages / Railway build.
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

// Repo root = two levels up from client/scripts/.
const repoRoot = path.join(__dirname, '..', '..');

// Check the common hoisted locations first (workspace root, then local).
// In a workspace install the binary lives under the repo root node_modules,
// not under client/node_modules.
const candidates = [
  path.join(repoRoot, 'node_modules/@rollup/rollup-linux-x64-gnu/dist/rollup.linux-x64.so'),
  path.join(
    repoRoot,
    'node_modules/rollup/node_modules/@rollup/rollup-linux-x64-gnu/dist/rollup.linux-x64.so'
  ),
  path.join(__dirname, '../node_modules/@rollup/rollup-linux-x64-gnu/dist/rollup.linux-x64.so'),
];

for (const binaryPath of candidates) {
  if (fs.existsSync(binaryPath)) {
    console.log('[ensure-rollup-binary] ✓ @rollup/rollup-linux-x64-gnu already installed');
    process.exit(0);
  }
}

// Pin the exact version from the lockfile so the install is deterministic and
// matches the hoisted rollup package. Run from the repo root so npm resolves
// the workspace layout correctly (avoids the ENOTEMPTY rename race).
const ROLLUP_BINARY = '@rollup/rollup-linux-x64-gnu@4.62.3';

try {
  console.log(`[ensure-rollup-binary] Installing ${ROLLUP_BINARY} from repo root...`);
  execSync(`npm install --no-save --include=optional ${ROLLUP_BINARY}`, {
    cwd: repoRoot,
    stdio: 'inherit',
  });
} catch (error) {
  // Best-effort only: never fail the install. The root package.json postinstall
  // also covers the Linux binary with its own try/catch, and Vite can resolve
  // the hoisted optional dependency from the lockfile in most environments.
  console.warn(
    '[ensure-rollup-binary] ⚠ Skipped (non-fatal): could not install @rollup/rollup-linux-x64-gnu'
  );
  console.warn(error.message);
  process.exit(0);
}

// Verify the install actually produced the binary. If it did, we are done.
for (const binaryPath of candidates) {
  if (fs.existsSync(binaryPath)) {
    console.log('[ensure-rollup-binary] ✓ @rollup/rollup-linux-x64-gnu installed');
    process.exit(0);
  }
}

// The install command succeeded but the binary is still not resolvable. This is
// non-fatal (the root postinstall covers it), but log loudly so the next build
// step (vite build) failure is explainable.
console.warn('[ensure-rollup-binary] ⚠ Install completed but binary not found at expected paths');
process.exit(0);
