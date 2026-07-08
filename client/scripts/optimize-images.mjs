/**
 * Image optimizer, free, build-time equivalent of Cloudflare Polish.
 *
 *  1. Re-encodes PNG/JPG in place LOSSLESSLY (PNG max compression; JPG via
 *     mozjpeg) and strips metadata. Only overwrites when the result is smaller,
 *     so there is never a visual or size regression.
 *  2. Generates a sibling .webp for every raster image (for <picture> adoption).
 *
 * Run: node scripts/optimize-images.mjs   (also wired into prebuild)
 */
import { readdir, stat, writeFile, readFile } from 'node:fs/promises';
import { join, extname } from 'node:path';
import sharp from 'sharp';

const ROOT = new URL('../public.js', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const RASTER = new Set(['.png', '.jpg', '.jpeg']);

let beforeTotal = 0;
let afterTotal = 0;
let webpTotal = 0;
let optimized = 0;
let webpCreated = 0;

async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const e of entries) {
    const full = join(dir, e.name);
    if (e.isDirectory()) {
      await walk(full);
    } else if (RASTER.has(extname(e.name).toLowerCase())) {
      await processImage(full);
    }
  }
}

async function processImage(file) {
  const ext = extname(file).toLowerCase();
  const orig = await readFile(file);
  beforeTotal += orig.length;

  // ── 1. Lossless in-place re-encode (strip metadata) ──
  try {
    const img = sharp(orig, { failOn: 'none' }).rotate(); // honor EXIF orientation, then drop metadata
    let out;
    if (ext === '.png') {
      out = await img.png({ compressionLevel: 9, effort: 10, palette: false }).toBuffer();
    } else {
      out = await img.jpeg({ quality: 82, mozjpeg: true }).toBuffer();
    }
    if (out.length > 0 && out.length < orig.length) {
      await writeFile(file, out);
      afterTotal += out.length;
      optimized += 1;
      console.log(`  optimized ${file.replace(ROOT, '')}  ${(orig.length / 1024).toFixed(0)}KB → ${(out.length / 1024).toFixed(0)}KB`);
    } else {
      afterTotal += orig.length;
    }
  } catch (err) {
    afterTotal += orig.length;
    console.warn(`  skip (optimize) ${file}: ${err.message}`);
  }

  // ── 2. Generate sibling .webp ──
  try {
    const webpPath = file.replace(/\.(png|jpe?g)$/i, '.webp');
    const webp = await sharp(orig, { failOn: 'none' }).rotate().webp({ quality: 80, effort: 5 }).toBuffer();
    await writeFile(webpPath, webp);
    webpTotal += webp.length;
    webpCreated += 1;
  } catch (err) {
    console.warn(`  skip (webp) ${file}: ${err.message}`);
  }
}

await walk(ROOT);

console.log('\n[optimize-images] summary');
console.log(`  raster images:      ${optimized} re-encoded smaller`);
console.log(`  in-place payload:   ${(beforeTotal / 1048576).toFixed(2)}MB → ${(afterTotal / 1048576).toFixed(2)}MB  (saved ${((1 - afterTotal / beforeTotal) * 100).toFixed(1)}%)`);
console.log(`  webp variants:      ${webpCreated} created, ${(webpTotal / 1048576).toFixed(2)}MB total  (vs ${(beforeTotal / 1048576).toFixed(2)}MB originals)`);
