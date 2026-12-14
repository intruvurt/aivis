import { beforeEach, describe, expect, it, vi } from 'vitest';

// Minimal in-memory stand-in for the worker_job_executions table.
type Row = { status: string; started_at: number; trace_id: string };
const rows = new Map<string, Row>();
const keyOf = (p: unknown[]) => `${p[0]}|${p[1]}|${p[2]}`;

const query = vi.fn(async (sql: string, params: unknown[] = []) => {
  if (/CREATE TABLE|CREATE INDEX|ALTER TABLE/i.test(sql)) return { rows: [], rowCount: 0 };
  if (/^\s*INSERT INTO worker_job_executions/i.test(sql)) {
    const k = `${params[1]}|${params[2]}|${params[3]}`;
    if (rows.has(k)) return { rows: [], rowCount: 0 };
    rows.set(k, { status: 'in_progress', started_at: Date.now(), trace_id: String(params[4]) });
    return { rows: [], rowCount: 1 };
  }
  if (/SET status = 'in_progress'/i.test(sql)) {
    const row = rows.get(keyOf(params));
    const staleMs = Number(params[5]);
    if (!row) return { rows: [], rowCount: 0 };
    const stale = staleMs > 0 && row.status === 'in_progress' && row.started_at < Date.now() - staleMs;
    if (row.status === 'failed' || stale) {
      row.status = 'in_progress';
      row.started_at = Date.now();
      row.trace_id = String(params[3]);
      return { rows: [], rowCount: 1 };
    }
    return { rows: [], rowCount: 0 };
  }
  if (/SET status = 'failed'/i.test(sql)) {
    const row = rows.get(keyOf(params));
    if (row) row.status = 'failed';
    return { rows: [], rowCount: row ? 1 : 0 };
  }
  if (/SET status = 'completed'/i.test(sql)) {
    const row = rows.get(keyOf(params));
    if (row) row.status = 'completed';
    return { rows: [], rowCount: row ? 1 : 0 };
  }
  if (/SELECT status FROM worker_job_executions/i.test(sql)) {
    const row = rows.get(keyOf(params));
    return { rows: row ? [{ status: row.status }] : [], rowCount: row ? 1 : 0 };
  }
  return { rows: [], rowCount: 0 };
});

vi.mock('../../services/postgresql.js', () => ({ getPool: () => ({ query }) }));

const { claimWorkerExecution, failWorkerExecution, completeWorkerExecution } = await import(
  '../../services/controlPlane.js'
);

const base = { workerName: 'audit-worker', jobType: 'audit', jobId: 'job-1', dedupeKey: 'u:https://example.com', costUnits: 1 };

describe('claimWorkerExecution', () => {
  beforeEach(() => rows.clear());

  it('claims a fresh job', async () => {
    expect(await claimWorkerExecution({ ...base, traceId: 't1' })).toEqual({ status: 'claimed' });
  });

  it('lets a retry re-claim after the earlier attempt failed', async () => {
    await claimWorkerExecution({ ...base, traceId: 't1' });
    await failWorkerExecution({ jobType: 'audit', jobId: 'job-1', dedupeKey: base.dedupeKey });
    expect(await claimWorkerExecution({ ...base, traceId: 't2' })).toEqual({ status: 'claimed' });
  });

  it('does not take over a live in-progress claim', async () => {
    await claimWorkerExecution({ ...base, traceId: 't1' });
    expect(await claimWorkerExecution({ ...base, traceId: 't2', staleAfterMs: 60_000 })).toEqual({
      status: 'in_progress',
    });
  });

  it('takes over an in-progress claim older than staleAfterMs (worker killed mid-run)', async () => {
    await claimWorkerExecution({ ...base, traceId: 't1' });
    rows.get(`audit|job-1|${base.dedupeKey}`)!.started_at = Date.now() - 5 * 60_000;
    expect(await claimWorkerExecution({ ...base, traceId: 't2', staleAfterMs: 210_000 })).toEqual({
      status: 'claimed',
    });
  });

  it('never re-runs a completed job', async () => {
    await claimWorkerExecution({ ...base, traceId: 't1' });
    await completeWorkerExecution({ jobType: 'audit', jobId: 'job-1', dedupeKey: base.dedupeKey, resultHash: 'h' });
    expect(await claimWorkerExecution({ ...base, traceId: 't2', staleAfterMs: 1 })).toEqual({
      status: 'already_completed',
    });
  });
});
