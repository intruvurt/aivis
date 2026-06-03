import fs from 'fs';
import path from 'path';

const dirs = ['client/src/pages', 'client/src/views'];
const files = [];
for (const d of dirs) {
  for (const f of fs.readdirSync(d)) if (f.endsWith('.tsx')) files.push(path.join(d, f));
}

const rows = [];
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  const idx = src.indexOf('usePageMeta({');
  if (idx === -1) continue;
  const blk = src.slice(idx, idx + 1500);
  const t = blk.match(/title:\s*['"`]([^'"`]{1,90})['"`]/);
  const p = blk.match(/path:\s*['"`]([^'"`]{1,70})['"`]/);
  const title = t ? t[1] : '(dynamic)';
  const pth = p ? p[1] : '(none)';
  const wc = title.split(/\s+/).filter(Boolean).length;
  const generic = title !== '(dynamic)' && wc <= 2;
  rows.push({ file: file.replace('client/src/', ''), title, pth, generic });
}

rows.sort((a, b) => (b.generic - a.generic) || a.file.localeCompare(b.file));
console.log('GENERIC (<=2 words) — prioritize:');
for (const r of rows.filter((r) => r.generic)) {
  console.log(`  ${r.pth.padEnd(30)} "${r.title}"  [${r.file}]`);
}
console.log('\nTOTAL meta pages:', rows.length,
  '| generic:', rows.filter((r) => r.generic).length,
  '| dynamic-title:', rows.filter((r) => r.title === '(dynamic)').length);
