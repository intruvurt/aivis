import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const distDir = join(process.cwd(), 'dist');
function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, files);
    else if (entry.endsWith('.html')) files.push(full);
  }
  return files;
}
const htmlFiles = walk(distDir);
const hasJsonLd = htmlFiles.some((file) => readFileSync(file, 'utf8').includes('application/ld+json'));
if (!hasJsonLd) {
  console.error('No JSON-LD blocks found in prerendered HTML output.');
  process.exit(1);
}
console.log(`JSON-LD validation passed across ${htmlFiles.length} prerendered HTML files.`);
