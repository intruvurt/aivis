import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function readUtf8(relPath) {
  return fs.readFileSync(path.join(repoRoot, relPath), 'utf8');
}

export function fileExists(relPath) {
  return fs.existsSync(path.join(repoRoot, relPath));
}

export function pass(message) {
  console.log(`PASS: ${message}`);
}

export function fail(message) {
  console.error(`FAIL: ${message}`);
}

export function summarize(results, label) {
  const failed = results.filter((r) => !r.ok);
  const passed = results.length - failed.length;
  console.log(`\n${label} summary: ${passed}/${results.length} checks passed`);
  if (failed.length) {
    for (const item of failed) fail(item.message);
    process.exitCode = 1;
  }
}

export function assertCheck(results, condition, message) {
  if (condition) {
    pass(message);
    results.push({ ok: true, message });
  } else {
    results.push({ ok: false, message });
  }
}
