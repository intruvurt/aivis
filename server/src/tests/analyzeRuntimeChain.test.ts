import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

import { currentDir } from '../utils/runtimePaths.js';

const __dirname = currentDir(import.meta.url);
const SERVER_ENTRY = path.resolve(__dirname, '..', 'server.ts');

function findOrderedIndices(haystack: string, needles: string[]): number[] {
  const indices: number[] = [];
  let from = 0;

  for (const needle of needles) {
    const idx = haystack.indexOf(needle, from);
    if (idx === -1) {
      return [];
    }
    indices.push(idx);
    from = idx + needle.length;
  }

  return indices;
}

describe('/api/analyze runtime chain integrity', () => {
  it('registers exactly one primary /api/analyze POST route', () => {
    const source = fs.readFileSync(SERVER_ENTRY, 'utf8');
    const matches = source.match(/app\.post\(\s*["']\/api\/analyze["']\s*,/g) || [];

    expect(matches).toHaveLength(1);
  });

  it('applies workspace authorization before usage charging middleware', () => {
    const source = fs.readFileSync(SERVER_ENTRY, 'utf8');
    const routeMatch = /app\.post\(\s*["']\/api\/analyze["']\s*,/g.exec(source);
    const routeStart = routeMatch?.index ?? -1;

    expect(routeStart).toBeGreaterThan(-1);

    const handlerStart = source.indexOf('async (req: Request, res: Response) => {', routeStart);
    expect(handlerStart).toBeGreaterThan(routeStart);

    const routeChain = source.slice(routeStart, handlerStart);
    const order = findOrderedIndices(routeChain, [
      'authRequired,',
      'workspaceRequired,',
      'requireWorkspacePermission("audit:run"),',
      'tieredRateLimit("analyze"),',
      'heavyActionLimiter,',
      'enforceDeterminismGate,',
      'usageGate,',
      'incrementUsage,',
    ]);

    expect(order.length).toBe(8);
  });
});
