import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const clientRoot = path.resolve(scriptDir, '..');
const rootDir = path.resolve(clientRoot, '..');
const html = fs.readFileSync(path.join(clientRoot, 'index.html'), 'utf8');
const serverSource = fs.readFileSync(path.join(rootDir, 'server', 'src', 'server.ts'), 'utf8');
const staticRobots = fs.readFileSync(path.join(clientRoot, 'public', 'robots.txt'), 'utf8');

function fail(message) {
  console.error(`FAIL: ${message}`);
  process.exitCode = 1;
}

const match = html.match(/<script\s+type=["']speculationrules["'][^>]*>([\s\S]*?)<\/script>/i);
if (!match) {
  fail('speculationrules missing');
} else {
  try {
    const rules = JSON.parse(match[1]);
    const serialized = JSON.stringify(rules);
    for (const route of ['/api/*', '/app/*', '/dashboard/*']) {
      if (!serialized.includes(route)) fail(`private route not excluded: ${route}`);
    }
    if (!serialized.includes('[data-no-prerender]')) {
      fail('data-no-prerender opt-out missing');
    }
  } catch (error) {
    fail(
      `speculationrules JSON invalid: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

if (!staticRobots.includes('Sitemap: https://aivis.biz/sitemap-index.xml')) {
  fail('static robots sitemap index missing');
}

if (!serverSource.includes('Sitemap: https://aivis.biz/sitemap-index.xml')) {
  fail('server robots sitemap index missing');
}

if (/Sitemap: https:\/\/aivis\.biz\/sitemap-(?:core|blogs|keywords)\.xml/.test(serverSource)) {
  fail('server robots sitemap drift detected');
}

if (process.exitCode !== 1) {
  console.log('PASS: speculation rules and robots sitemap contracts are aligned');
}
