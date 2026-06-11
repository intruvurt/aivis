/**
 * One-shot codemod: make schema patch hash recording conditional on zero
 * statement failures, so failed patches retry on next boot instead of being
 * silently marked as applied (the root cause of schema drift).
 *
 * Transforms every `await recordPatchVersion(client, XHash);` into a
 * conditional using the failure counter declared in the same block.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const target = join(__dirname, '..', 'src', 'services', 'postgresql.ts');

const src = readFileSync(target, 'utf8');
const lines = src.split('\n');

let transformed = 0;
const out = [];

for (let i = 0; i < lines.length; i++) {
  const line = lines[i];
  const m = line.match(/^(\s*)await recordPatchVersion\(client, (\w+)\);\s*$/);
  if (!m) {
    out.push(line);
    continue;
  }
  const [, indent, hashVar] = m;

  // Find the failure counter declared in this block (scan up to 60 lines back)
  let failVar = null;
  for (let j = i - 1; j >= Math.max(0, i - 60); j--) {
    const fm = lines[j].match(/^\s*let (fail\w+|patchFail|\w*Fail\w*) = 0;\s*$/);
    if (fm) { failVar = fm[1]; break; }
  }
  if (!failVar) {
    console.error(`SKIP line ${i + 1}: no failure counter found within 60 lines for ${hashVar}`);
    out.push(line);
    continue;
  }

  out.push(`${indent}if (${failVar} === 0) {`);
  out.push(`${indent}  await recordPatchVersion(client, ${hashVar});`);
  out.push(`${indent}} else {`);
  out.push(`${indent}  console.error(`);
  out.push(`${indent}    \`[DB] Patch \${${hashVar}} NOT recorded: \${${failVar}} statement(s) failed - will retry on next boot\`,`);
  out.push(`${indent}  );`);
  out.push(`${indent}}`);
  transformed++;
}

writeFileSync(target, out.join('\n'), 'utf8');
console.log(`Transformed ${transformed} recordPatchVersion call sites.`);
