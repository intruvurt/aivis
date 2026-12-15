import { describe, expect, it, vi } from 'vitest';

vi.mock('../services/postgresql.js', () => ({ getPool: () => { throw new Error('db not mocked'); } }));

import { patchAuditResult } from '../services/auditLatePatch.js';

function fakeDb(result: Record<string, unknown> | null, opts: { failUpdate?: boolean } = {}) {
  const calls: Array<{ sql: string; params?: unknown[] }> = [];
  const db = {
    query: vi.fn(async (sql: string, params?: unknown[]) => {
      calls.push({ sql, params });
      if (sql.startsWith('SELECT')) return { rows: result ? [{ result }] : [] };
      if (sql.startsWith('UPDATE') && opts.failUpdate) throw new Error('boom');
      return { rows: [], rowCount: 1 };
    }),
  };
  return { db, calls };
}

describe('patchAuditResult', () => {
  it('merges the patch and recomputes lifecycle and row status', async () => {
    const { db, calls } = fakeDb({
      visibility_score: 56,
      answer_presence_status: 'pending',
      audit_lifecycle: { status: 'pending', degraded: true, citation_basis: 'unavailable', missing_stages: ['citation_evidence'] },
    });
    const ok = await patchAuditResult('a1', {
      answer_presence_status: 'ready',
      answer_presence: { evidence: [] },
      citation_measurement: { answers_judged: 8, basis: 'measured' },
    }, undefined, db);
    expect(ok).toBe(true);
    const update = calls.find((c) => c.sql.startsWith('UPDATE'))!;
    const saved = JSON.parse(String(update.params![0]));
    expect(saved.visibility_score).toBe(56);
    expect(saved.audit_lifecycle.status).toBe('ready');
    expect(saved.audit_lifecycle.citation_basis).toBe('live_ai_probe');
    expect(update.params![1]).toBe('completed');
    expect(calls.map((c) => c.sql.split(' ')[0])).toEqual(['BEGIN', 'SELECT', 'UPDATE', 'COMMIT']);
  });

  it('skips the write when onlyIf rejects the current result', async () => {
    const { db, calls } = fakeDb({ answer_presence_status: 'ready' });
    const ok = await patchAuditResult('a1', { answer_presence_status: 'failed' },
      (cur) => cur.answer_presence_status === 'pending', db);
    expect(ok).toBe(false);
    expect(calls.some((c) => c.sql.startsWith('UPDATE'))).toBe(false);
    expect(calls.at(-1)!.sql).toBe('ROLLBACK');
  });

  it('returns false for a missing audit or empty id', async () => {
    const { db } = fakeDb(null);
    expect(await patchAuditResult('a1', { x: 1 }, undefined, db)).toBe(false);
    expect(await patchAuditResult('', { x: 1 }, undefined, db)).toBe(false);
  });

  it('rolls back and returns false when the update fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { db, calls } = fakeDb({ answer_presence_status: 'pending' }, { failUpdate: true });
    expect(await patchAuditResult('a1', { answer_presence_status: 'ready' }, undefined, db)).toBe(false);
    expect(calls.at(-1)!.sql).toBe('ROLLBACK');
    warn.mockRestore();
  });

  it('uses and releases a pooled client when available', async () => {
    const { db } = fakeDb({ answer_presence_status: 'pending' });
    const release = vi.fn();
    const pool = { query: vi.fn(), connect: vi.fn(async () => ({ ...db, release })) };
    expect(await patchAuditResult('a1', { answer_presence_status: 'ready' }, undefined, pool as any)).toBe(true);
    expect(release).toHaveBeenCalledOnce();
    expect(pool.query).not.toHaveBeenCalled();
  });
});
