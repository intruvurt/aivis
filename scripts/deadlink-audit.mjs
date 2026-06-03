/**
 * Dead-link audit: extract every internal nav target in client/src and verify it
 * resolves to a real route in App.tsx (param/wildcard aware). Reports targets that
 * match no route. Run: node scripts/deadlink-audit.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(process.cwd(), 'client/src');
const APP = path.join(ROOT, 'App.tsx');

function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (/\.(tsx?|jsx?)$/.test(e.name)) out.push(p);
  }
  return out;
}

// ── Route patterns from App.tsx ────────────────────────────────────────────────
const appSrc = fs.readFileSync(APP, 'utf8');
const routePatterns = [...appSrc.matchAll(/path="([^"]+)"/g)].map((m) => m[1]);
const hasCatchAll = routePatterns.some((r) => r === '*' || r.endsWith('/*'));
// React Router nests: a layout `path="/app"` has RELATIVE children `path="scan"`.
const absRoutes = routePatterns.filter((r) => r.startsWith('/') && r !== '/*' && r !== '*');
const relRoutes = routePatterns.filter((r) => !r.startsWith('/') && r !== '*');

function segMatch(routeStr, navSegs) {
  const seg = routeStr.replace(/^\//, '').split('/').filter(Boolean);
  const wildcard = seg[seg.length - 1] === '*';
  const core = wildcard ? seg.slice(0, -1) : seg;
  if (!wildcard && core.length !== navSegs.length) return false;
  if (wildcard && navSegs.length < core.length) return false;
  for (let i = 0; i < core.length; i += 1) {
    if (!core[i].startsWith(':') && core[i] !== navSegs[i]) return false;
  }
  return true;
}

function routeMatches(navPath) {
  const nav = navPath.split('/').filter(Boolean);
  // 1) Direct absolute-route match.
  if (absRoutes.some((r) => segMatch(r, nav))) return true;
  // 2) Nested: an absolute layout prefix + a relative child route.
  for (let i = 1; i <= nav.length; i += 1) {
    const prefix = '/' + nav.slice(0, i).join('/');
    if (!absRoutes.includes(prefix)) continue;
    const suffix = nav.slice(i);
    if (suffix.length === 0) return true;
    if (relRoutes.some((rel) => segMatch(rel, suffix))) return true;
  }
  return false;
}

// ── Internal nav targets across the client ──────────────────────────────────────
const files = walk(ROOT);
const refs = new Map(); // navPath -> Set(files)
const RE = /(?:to|href)=["'](\/[A-Za-z0-9/_-]*)["']/g;
for (const f of files) {
  const src = fs.readFileSync(f, 'utf8');
  for (const m of src.matchAll(RE)) {
    let p = m[1];
    if (p.startsWith('/api/') || p.startsWith('/sitemap') || p === '/robots.txt' || p.startsWith('/llms')) continue; // not SPA routes
    p = p.replace(/\/+$/, '') || '/';
    if (!refs.has(p)) refs.set(p, new Set());
    refs.get(p).add(path.relative(process.cwd(), f));
  }
}

// Illustrative HTML inside recommendation snippet strings (RecommendationList.tsx
// teaches good internal linking with example <a href>). Not real platform nav.
const EXAMPLE_CONTENT_IGNORES = new Set(['/features', '/products']);

const dead = [];
for (const [p, fileset] of refs) {
  if (EXAMPLE_CONTENT_IGNORES.has(p)) continue;
  if (!routeMatches(p)) dead.push([p, [...fileset]]);
}

console.log(`Routes in App.tsx: ${routePatterns.length} | catch-all present: ${hasCatchAll}`);
console.log(`Distinct internal nav targets: ${refs.size}`);
console.log(`\nDEAD LINKS (no matching route): ${dead.length}`);
for (const [p, fs2] of dead.sort((a, b) => a[0].localeCompare(b[0]))) {
  console.log(`  ${p}\n      ${fs2.slice(0, 3).join(', ')}${fs2.length > 3 ? ` (+${fs2.length - 3} more)` : ''}`);
}
