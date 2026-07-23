import fs from 'node:fs';
import path from 'node:path';

const sourcePath = path.resolve(process.cwd(), 'scripts', 'prerender-routes.mjs');
if (!fs.existsSync(sourcePath)) {
  console.error('[validate-routes] prerender source not found:', sourcePath);
  process.exit(2);
}

const content = fs.readFileSync(sourcePath, 'utf8');
const marker = 'const routes';
const idx = content.indexOf(marker);
if (idx === -1) {
  console.error('[validate-routes] cannot find "const routes" marker in file');
  process.exit(2);
}

// Find the opening '[' for the routes array
let i = content.indexOf('[', idx);
if (i === -1) {
  console.error('[validate-routes] cannot find array start for routes');
  process.exit(2);
}

const len = content.length;
const stack = [];
let inSingle = false;
let inDouble = false;
let inTemplate = false;
let inLineComment = false;
let inBlockComment = false;

for (; i < len; i++) {
  const ch = content[i];
  const next = content[i + 1];

  if (inLineComment) {
    if (ch === '\n') inLineComment = false;
    continue;
  }
  if (inBlockComment) {
    if (ch === '*' && next === '/') {
      inBlockComment = false;
      i++;
    }
    continue;
  }
  if (inSingle) {
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === "'") inSingle = false;
    continue;
  }
  if (inDouble) {
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '"') inDouble = false;
    continue;
  }
  if (inTemplate) {
    if (ch === '\\') {
      i++;
      continue;
    }
    if (ch === '`') inTemplate = false;
    continue;
  }

  if (ch === '/' && next === '/') {
    inLineComment = true;
    i++;
    continue;
  }
  if (ch === '/' && next === '*') {
    inBlockComment = true;
    i++;
    continue;
  }
  if (ch === "'") {
    inSingle = true;
    continue;
  }
  if (ch === '"') {
    inDouble = true;
    continue;
  }
  if (ch === '`') {
    inTemplate = true;
    continue;
  }

  if (ch === '[' || ch === '{') {
    stack.push(ch);
    continue;
  }
  if (ch === ']' || ch === '}') {
    const last = stack.pop();
    if (!last) {
      console.error('[validate-routes] unmatched closing bracket at pos', i);
      process.exit(1);
    }
    // continue until the top-level array closes
    if (stack.length === 0 && ch === ']') {
      // found end
      const slice = content.slice(content.indexOf('[', idx), i + 1);
      // simple regex to extract path strings
      const pathRe = /path\s*:\s*(["'`])([^"'`\n\r]+?)\1/g;
      const paths = [];
      let m;
      while ((m = pathRe.exec(slice)) !== null) {
        paths.push(m[2]);
      }
      if (paths.length === 0) {
        console.warn('[validate-routes] warning: no path entries found in routes array');
      }
      const dupes = paths.filter((p, idx) => paths.indexOf(p) !== idx);
      if (dupes.length) {
        console.error('[validate-routes] duplicate paths found:', [...new Set(dupes)].join(', '));
        process.exit(1);
      }
      for (const p of paths) {
        if (!p.startsWith('/')) {
          console.error('[validate-routes] invalid path (must start with /):', p);
          process.exit(1);
        }
      }
      console.log(
        '[validate-routes] OK: routes array appears syntactically balanced and has',
        paths.length,
        'path entries'
      );
      process.exit(0);
    }
  }
}

console.error('[validate-routes] failed to find balanced routes array (possible syntax error)');
process.exit(1);
