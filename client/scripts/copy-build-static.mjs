import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const copies = [
  ['public/_headers', 'dist/_headers'],
  ['public/_redirects', 'dist/_redirects'],
];

for (const [srcRel, destRel] of copies) {
  const src = resolve(srcRel);
  const dest = resolve(destRel);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
  console.log(`[build-static] copied ${srcRel} -> ${destRel}`);
}
