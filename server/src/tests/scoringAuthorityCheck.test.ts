import { describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The scoring-authority guard (npm run check:scoring-authority) fails on any new
// Math.round in server code outside the scoring engine. A Benchmark page change
// on 16 Dec 2026 added one and the guard went red on main. Run it in the suite.
const SERVER_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

describe('scoring authority guard', () => {
  it('finds no new scoring calculations outside the scoring engine', () => {
    const out = spawnSync(process.execPath, ['--import', 'tsx', 'tools/check-scoring-authority.ts'], {
      cwd: SERVER_DIR,
      encoding: 'utf8',
      timeout: 120_000,
    });
    expect(`${out.stdout}\n${out.stderr}`).not.toContain('SCORING AUTHORITY VIOLATION');
    expect(out.status).toBe(0);
  }, 150_000);
});
