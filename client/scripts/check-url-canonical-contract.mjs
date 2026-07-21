#!/usr/bin/env node
import fs from 'fs';
import path from 'path';

// Lightweight local normalizer (keeps parity with client/src/lib/canonical.ts)
const BASE_URL = 'https://aivis.biz';
const REMOVE_PARAMS = ['section', 'tag', 'search', 'utm_source', 'utm_medium', 'utm_campaign'];

function normalizeCanonicalUrl(input) {
  const base = BASE_URL;
  const maybe = input && !input.startsWith('http') ? `${base}${input}` : input || base;
  const url = new URL(maybe, base);
  url.hostname = 'aivis.biz';
  url.protocol = 'https:';
  for (const p of REMOVE_PARAMS) url.searchParams.delete(p);
  for (const key of Array.from(url.searchParams.keys())) {
    if (!url.searchParams.get(key)) url.searchParams.delete(key);
  }
  url.pathname = url.pathname.replace(/\/{2,}/g, '/').replace(/\/+$/g, '');
  if (!url.pathname) url.pathname = '/';
  if (url.pathname !== '/' && url.pathname.endsWith('/'))
    url.pathname = url.pathname.replace(/\/+$/g, '');
  url.hash = '';
  return url.toString();
}

const PUBLIC = path.resolve(process.cwd(), 'public');
const SITEMAP = path.join(PUBLIC, 'sitemap.xml');

function fail(msg) {
  console.error('✖', msg);
  process.exit(2);
}

if (!fs.existsSync(SITEMAP)) {
  fail('sitemap.xml not found in public/. Run prerender first.');
}

const xml = fs.readFileSync(SITEMAP, 'utf8');
const urls = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g)).map((m) => m[1]);

let hadError = false;
for (const u of urls) {
  try {
    const norm = normalizeCanonicalUrl(u);
    if (norm !== u) {
      console.error(`NON-CANONICAL URL: ${u} -> ${norm}`);
      hadError = true;
    }
    if (u.includes('?')) {
      console.error(`SITEMAP URL CONTAINS QUERY: ${u}`);
      hadError = true;
    }
    if (u.includes('www.')) {
      console.error(`SITEMAP URL CONTAINS WWW: ${u}`);
      hadError = true;
    }
  } catch (e) {
    console.error('PARSE ERROR', u, e.message);
    hadError = true;
  }
}

if (hadError) process.exit(1);
console.log('✅ sitemap canonical check passed');
process.exit(0);
