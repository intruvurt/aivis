import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

// A brand rename once turned "X-AiVIS-Signature" into "X-AiVIS Cite Ledger-Signature".
// Header names with spaces are invalid HTTP tokens: node-fetch throws before sending
// (every outbound webhook failed) and res.setHeader throws ERR_INVALID_HTTP_TOKEN.
const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const HEADER_KEY = /['"](X-[^'"\n]*)['"]\s*:|setHeader\(\s*['"]([^'"\n]+)['"]/g;
const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'tests') continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(ts|js|mjs)$/.test(name) && !/\.test\./.test(name)) out.push(p);
  }
  return out;
}

describe('outbound/response HTTP header names', () => {
  it('are valid HTTP tokens (no spaces)', () => {
    const bad: string[] = [];
    for (const file of walk(SRC)) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(HEADER_KEY)) {
        const name = m[1] ?? m[2];
        if (name && !name.includes('${') && !TOKEN.test(name)) bad.push(`${file.slice(SRC.length)}: ${name}`);
      }
    }
    expect(bad).toEqual([]);
  });
});
