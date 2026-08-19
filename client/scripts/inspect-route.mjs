// Inspect a prerendered route's HTML for H1 count, title, description, canonical, OG tags.
import fs from 'node:fs';
import path from 'node:path';

const route = process.argv[2];
if (!route) {
  console.error('Usage: node inspect-route.mjs <route>');
  process.exit(1);
}

const distRoot = path.resolve('dist');
const htmlPath = path.join(distRoot, route, 'index.html');
if (!fs.existsSync(htmlPath)) {
  console.error(`No prerendered HTML at ${htmlPath}`);
  process.exit(1);
}

const c = fs.readFileSync(htmlPath, 'utf8');
const h1 = (c.match(/<h1[^>]*>/g) || []).length;
const title = (c.match(/<title>([^<]*)<\/title>/) || [])[1] || '';
const desc = (c.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '';
const canon = (c.match(/<link rel="canonical" href="([^"]*)"/) || [])[1] || '';
const ogt = (c.match(/<meta property="og:title" content="([^"]*)"/) || [])[1] || '';
const ogd = (c.match(/<meta property="og:description" content="([^"]*)"/) || [])[1] || '';

// Duplicate paragraph detection: find repeated substantive sentences
const text = c
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]*>/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();
const sentences = text
  .split(/(?<=[.!?])\s+/)
  .map((s) => s.trim())
  .filter((s) => s.length > 40);
const seen = new Map();
const dupes = [];
for (const s of sentences) {
  const key = s.slice(0, 80);
  if (seen.has(key)) dupes.push(s);
  else seen.set(key, 1);
}

console.log(
  JSON.stringify(
    {
      route,
      h1,
      title,
      desc,
      canon,
      ogt,
      ogd,
      duplicateSentences: dupes.length,
      sampleDupes: dupes.slice(0, 3),
    },
    null,
    2
  )
);
