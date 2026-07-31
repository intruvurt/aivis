#!/usr/bin/env node
import fs from 'fs';
import path from 'path';

function collectDeps(tree, map = new Map(), prefix = '') {
  if (!tree) return map;
  if (tree.dependencies && typeof tree.dependencies === 'object') {
    for (const [name, info] of Object.entries(tree.dependencies)) {
      if (info && info.version) {
        if (!map.has(name)) map.set(name, info.version);
      }
      collectDeps(info, map, `${prefix}${name}/`);
    }
  }
  return map;
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    console.error('Failed to read/parse', file, e.message);
    process.exit(2);
  }
}

if (process.argv.length < 4) {
  console.error('Usage: compare-lock-deps.mjs before.json after.json');
  process.exit(2);
}

const beforeFile = process.argv[2];
const afterFile = process.argv[3];

const before = readJson(beforeFile);
const after = readJson(afterFile);

const beforeMap = collectDeps(before);
const afterMap = collectDeps(after);

const removed = [];
const versionChanged = [];
const added = [];

for (const [name, ver] of beforeMap.entries()) {
  if (!afterMap.has(name)) removed.push({ name, version: ver });
  else if (afterMap.get(name) !== ver) versionChanged.push({ name, before: ver, after: afterMap.get(name) });
}

for (const [name, ver] of afterMap.entries()) {
  if (!beforeMap.has(name)) added.push({ name, version: ver });
}

// Allowed new optional platform packages
const allowedPatterns = [
  /^@rollup\/rollup-linux-/,
  /^@swc\/core-/,
  /^esbuild(-|@|$)/,
];

const addedAllowed = added.filter(a => allowedPatterns.some(r => r.test(a.name)));
const addedBlocked = added.filter(a => !allowedPatterns.some(r => r.test(a.name)));

let failed = false;

if (removed.length) failed = true;
if (versionChanged.length) failed = true;
if (addedBlocked.length) failed = true;

console.log('\n=== Dependency comparison summary ===\n');

if (removed.length) {
  console.error('REMOVED:');
  for (const r of removed) console.error(`  ${r.name}@${r.version}`);
  console.error('');
}

if (versionChanged.length) {
  console.error('VERSION CHANGES:');
  for (const v of versionChanged) console.error(`  ${v.name} ${v.before} -> ${v.after}`);
  console.error('');
}

if (addedAllowed.length) {
  console.log('ADDED ALLOWED:');
  for (const a of addedAllowed) console.log(`  ${a.name}@${a.version}`);
  console.log('');
}

if (addedBlocked.length) {
  console.error('ADDED BLOCKED:');
  for (const a of addedBlocked) console.error(`  ${a.name}@${a.version}`);
  console.error('');
}

if (failed) {
  console.error('Dependency resolution changed unexpectedly. Aborting.');
  process.exit(1);
}

console.log('Dependency graph preserved (no unexpected adds/removals/version changes).');
process.exit(0);
