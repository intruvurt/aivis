import { readFileSync } from 'node:fs';

const ROUTE_REGISTRY_FILE = 'client/src/content/surfaces.ts';
const APP_FILE = 'client/src/App.tsx';
const surfacesCode = readFileSync(ROUTE_REGISTRY_FILE, 'utf8');
const appCode = readFileSync(APP_FILE, 'utf8');
const errors = [];

const pathMatches = [...surfacesCode.matchAll(/path:\s*'([^']+)'/g)].map((m) => m[1]);
const publicBlocks = [...surfacesCode.matchAll(/\{\s*path:\s*'([^']+)'[\s\S]*?visibility:\s*'public'[\s\S]*?\}/g)];

if (!publicBlocks.length) errors.push('No public route metadata found.');

for (const block of publicBlocks) {
  const path = /path:\s*'([^']+)'/.exec(block[0])?.[1];
  const canonicalPath = /canonicalPath:\s*'([^']+)'/.exec(block[0])?.[1];
  if (!path) continue;
  const staticPath = path.split('/:')[0];
  if (!appCode.includes(staticPath)) errors.push(`Public route not found in router: ${path}`);
  if (!canonicalPath) errors.push(`Public route missing canonicalPath: ${path}`);
}

const canonicals = [...surfacesCode.matchAll(/canonicalPath:\s*'([^']+)'/g)].map((m) => m[1]);
const dupes = canonicals.filter((c, i) => canonicals.indexOf(c) !== i);
for (const dupe of new Set(dupes)) errors.push(`Duplicate canonical destination detected: ${dupe}`);

if (!pathMatches.length) errors.push('No route metadata entries found.');

if (errors.length) {
  console.error('Public route validation failed:\n' + errors.map((e) => `- ${e}`).join('\n'));
  process.exit(1);
}

console.log('Public route validation passed.');
