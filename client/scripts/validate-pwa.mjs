import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const publicDir = path.join(root, 'public');
const manifestPath = path.join(publicDir, 'manifest.webmanifest');
const indexPath = path.join(root, 'index.html');
const swPath = path.join(publicDir, 'sw.js');

function fail(message) {
  console.error(`[pwa] ${message}`);
  process.exitCode = 1;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function readPngSize(filePath) {
  const bytes = fs.readFileSync(filePath);
  if (bytes.length < 24 || bytes.toString('ascii', 1, 4) !== 'PNG') {
    throw new Error(`${filePath} is not a PNG`);
  }
  return {
    width: bytes.readUInt32BE(16),
    height: bytes.readUInt32BE(20),
  };
}

const manifest = readJson(manifestPath);
const indexHtml = fs.readFileSync(indexPath, 'utf8');
const serviceWorker = fs.readFileSync(swPath, 'utf8');

if (!indexHtml.includes('rel="manifest" href="/manifest.webmanifest"')) {
  fail('index.html must link /manifest.webmanifest');
}

if (!indexHtml.includes('apple-mobile-web-app-capable')) {
  fail('index.html must include iOS home-screen metadata');
}

for (const field of ['id', 'name', 'short_name', 'description', 'start_url', 'scope', 'display']) {
  if (!manifest[field]) fail(`manifest missing ${field}`);
}

if (String(manifest.short_name).length > 12) {
  fail('manifest short_name should be 12 characters or fewer for launcher surfaces');
}

if (!['standalone', 'fullscreen', 'minimal-ui'].includes(manifest.display)) {
  fail('manifest display must be installable');
}

const icons = Array.isArray(manifest.icons) ? manifest.icons : [];
const has192 = icons.some((icon) => icon.sizes === '192x192' && String(icon.purpose || '').includes('any'));
const has512 = icons.some((icon) => icon.sizes === '512x512' && String(icon.purpose || '').includes('any'));
const hasMaskable512 = icons.some((icon) => icon.sizes === '512x512' && String(icon.purpose || '').includes('maskable'));

if (!has192) fail('manifest must include a 192x192 any-purpose icon');
if (!has512) fail('manifest must include a 512x512 any-purpose icon');
if (!hasMaskable512) fail('manifest must include a 512x512 maskable icon');

for (const icon of icons) {
  const [width, height] = String(icon.sizes || '').split('x').map(Number);
  const src = String(icon.src || '');
  if (!src.startsWith('/')) fail(`icon src must be root-relative: ${src}`);
  const filePath = path.join(publicDir, src.slice(1));
  if (!fs.existsSync(filePath)) {
    fail(`icon file missing: ${src}`);
    continue;
  }
  const actual = readPngSize(filePath);
  if (actual.width !== width || actual.height !== height) {
    fail(`icon size mismatch for ${src}: manifest=${icon.sizes}, file=${actual.width}x${actual.height}`);
  }
}

if (!serviceWorker.includes('self.addEventListener')) {
  fail('service worker must register lifecycle/fetch listeners');
}

if (!serviceWorker.includes('/offline.html')) {
  fail('service worker must reference the offline fallback');
}

if (!serviceWorker.includes("request.method !== 'GET'")) {
  fail('service worker must avoid handling non-GET requests');
}

if (!process.exitCode) {
  console.log('[pwa] manifest, icons, HTML metadata, and service worker contract passed');
}
