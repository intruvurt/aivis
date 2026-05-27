import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const html = readFileSync(join(process.cwd(), 'index.html'), 'utf8');
const checks = [
  { name: 'title', ok: /<title>[^<]{3,}<\/title>/i.test(html) },
  { name: 'viewport', ok: /meta\s+name=["']viewport["']/i.test(html) },
];
const failed = checks.filter((c) => !c.ok);
if (failed.length) {
  console.error(`Extractability checks failed: ${failed.map((f) => f.name).join(', ')}`);
  process.exit(1);
}
console.log('Extractability baseline checks passed.');
