#!/usr/bin/env node
/**
 * AVS-V3 Terminology Regression Check
 *
 * Prevents stale scoring-taxonomy language from returning to the codebase.
 * The canonical model is AVS-V3 with 10 visibility dimensions (weights sum to 100).
 *
 * Forbidden patterns (stale 7-category / old-dimension language):
 *   - "7 dimensions", "seven dimensions", "7 visibility dimensions"
 *   - "7 categories", "seven categories", "7 scored categories"
 *   - "7 families", "seven families"
 *   - "See all 7"
 *
 * Scans: client/src, server/src, shared, docs, workers (source only, skips
 * node_modules / dist / build artifacts / lockfiles).
 *
 * Exit 1 on any match so CI/build gates fail when stale terminology returns.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(scriptDir, "..");

const FORBIDDEN_PATTERNS = [
  /\b7\s+(visibility\s+)?dimensions?\b/i,
  /\bseven\s+(visibility\s+)?dimensions?\b/i,
  /\b7\s+scored\s+categories?\b/i,
  /\b7\s+scoring\s+categories?\b/i,
  /\b7\s+categories?\b/i,
  /\bseven\s+categories?\b/i,
  /\b7\s+families?\b/i,
  /\bseven\s+families?\b/i,
  /\bsee\s+all\s+7\b/i,
];

const SCAN_DIRS = ["client/src", "server/src", "shared", "docs", "workers"];
const SKIP_DIRS = new Set([
  "node_modules",
  "dist",
  ".git",
  ".wrangler",
  "build",
  "coverage",
  ".next",
  ".turbo",
]);
const SKIP_EXT = new Set([
  ".lock",
  ".map",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".svg",
  ".ico",
  ".woff2",
  ".pdf",
  ".pyc",
]);

function walk(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) walk(full, out);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (!SKIP_EXT.has(ext)) out.push(full);
    }
  }
  return out;
}

const violations = [];
for (const dir of SCAN_DIRS) {
  const abs = path.join(repoRoot, dir);
  if (!fs.existsSync(abs)) continue;
  for (const file of walk(abs)) {
    let content;
    try {
      content = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const pattern of FORBIDDEN_PATTERNS) {
      const match = pattern.exec(content);
      if (match) {
        const rel = path.relative(repoRoot, file);
        const line = content.slice(0, match.index).split("\n").length;
        violations.push({ file: rel, line, match: match[0] });
      }
    }
  }
}

if (violations.length > 0) {
  console.error(
    "[avs-v3-terminology] ❌ Stale scoring-taxonomy language found:",
  );
  for (const v of violations) {
    console.error(`  ${v.file}:${v.line}  →  "${v.match}"`);
  }
  console.error(
    "[avs-v3-terminology] The canonical model is AVS-V3 with 10 visibility dimensions. Fix or remove these references.",
  );
  process.exit(1);
}

console.log(
  "[avs-v3-terminology] ✅ No stale 7-category/7-dimension terminology found.",
);
process.exit(0);
