#!/usr/bin/env node
import fs from 'fs';
import path from 'path';

function collectDeps(tree, map = new Map()) {
  if (!tree || !tree.dependencies) return map;
  for (const [name, info] of Object.entries(tree.dependencies)) {
    if (info && info.version) {
      // record first seen version
      if (!map.has(name)) map.set(name, info.version);
    }
    collectDeps(info, map);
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
  if (!afterMap.has(name)) removed.push(name);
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

const unexpectedAdds = added.filter(a => !allowedPatterns.some(r => r.test(a.name)));
const allowedAdds = added.filter(a => allowedPatterns.some(r => r.test(a.name)));

let failed = false;
if (removed.length) {
  console.error('ERROR: Packages removed between before and after:');
  console.error(removed.join('\n'));
  failed = true;
}
if (versionChanged.length) {
  console.error('ERROR: Package versions changed:');
  for (const v of versionChanged) console.error(`${v.name}: ${v.before} -> ${v.after}`);
  failed = true;
}
if (unexpectedAdds.length) {
  console.error('ERROR: Unexpected new packages added:');
  for (const a of unexpectedAdds) console.error(`${a.name}@${a.version}`);
  failed = true;
}

console.log('Allowed new platform packages (if any):');
for (const a of allowedAdds) console.log(`${a.name}@${a.version}`);

if (failed) {
  console.error('\nDependency resolution changed unexpectedly. Aborting.');
  process.exit(1);
}

console.log('\nDependency graph preserved (no unexpected adds/removals/version changes).');
process.exit(0);
