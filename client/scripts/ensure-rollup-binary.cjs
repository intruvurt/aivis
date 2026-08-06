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

// Check if the binary is already installed
const binaryPath = path.join(
  __dirname,
  '../node_modules/@rollup/rollup-linux-x64-gnu/dist/rollup.linux-x64.so'
);

if (fs.existsSync(binaryPath)) {
  console.log('[ensure-rollup-binary] ✓ @rollup/rollup-linux-x64-gnu already installed');
  process.exit(0);
}

try {
  console.log('[ensure-rollup-binary] Installing @rollup/rollup-linux-x64-gnu...');
  execSync('npm install --no-save --include=optional @rollup/rollup-linux-x64-gnu', {
    cwd: path.join(__dirname, '..'),
    stdio: 'inherit',
  });
  console.log('[ensure-rollup-binary] ✓ Successfully installed @rollup/rollup-linux-x64-gnu');
} catch (error) {
  console.error('[ensure-rollup-binary] ✗ Failed to install @rollup/rollup-linux-x64-gnu');
  console.error(error.message);
  process.exit(1);
}
