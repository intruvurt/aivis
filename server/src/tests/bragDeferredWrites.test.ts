import { beforeEach, describe, expect, it, vi } from 'vitest';

const queries = vi.hoisted(() => [] as Array<{ sql: string; params: unknown[] }>);
vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({
    query: async (sql: string, params: unknown[] = []) => {
      queries.push({ sql, params });
      return { rows: [], rowCount: 0 };
    },
  }),
}));

import { runBragFramework, persistBragFrameworkResult } from '../services/brag/index.js';
import type { BragGateInput } from '../services/brag/bragTypes.js';

const input: BragGateInput = {
  auditId: '00000000-0000-0000-0000-000000000001',
  url: 'https://example.com/',
  entityName: 'Example',
  evidenceItems: [
    { key: 'title', status: 'present', value: 'Example', source: 'scraper', confidence: 0.95 } as any,
  ],
  ruleResults: [
    { ruleId: 'S01', passed: false, title: 'Missing Organization schema', severity: 'high', hardBlocker: false, family: 'schema', remediationKey: 'add-org-schema' } as any,
  ],
  aiRecommendations: [],
  scrapeSummary: { word_count: 900, title: 'Example' },
} as BragGateInput;

const writes = () => queries.filter((q) => /^\s*INSERT/i.test(q.sql));

describe('BRAG deferred writes', () => {
  beforeEach(() => { queries.length = 0; });

  it('reads the prior snapshot but writes nothing when deferWrites is set', async () => {
    const result = await runBragFramework(input, { userId: 'u1', persist: true, deferWrites: true });
    expect(result.framework).toBe('BRAG');
    expect(queries.some((q) => /FROM audit_score_snapshots/i.test(q.sql))).toBe(true);
    expect(writes()).toEqual([]);
  });

  it('persists the snapshot with the real URL and audit score, without overwriting the score', async () => {
    const result = await runBragFramework(input, { userId: 'u1', persist: true, deferWrites: true });
    await persistBragFrameworkResult(input, result, { userId: 'u1', visibilityScore: 61 });
    const snap = writes().find((q) => /audit_score_snapshots/.test(q.sql));
    expect(snap).toBeDefined();
    expect(snap!.params[3]).toBe('https://example.com/');
    expect(snap!.params[4]).toBe(61);
    expect(snap!.sql).not.toMatch(/SET visibility_score/);
  });
});
