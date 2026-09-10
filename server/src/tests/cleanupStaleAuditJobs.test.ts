/**
 * Stale-job cleanup tests
 *
 * Verifies that cleanupStaleAuditJobs() correctly distinguishes:
 *  - jobs that are still legitimately retrying (must NOT be marked failed)
 *  - jobs that have exhausted their retry budget (must be marked failed)
 *  - jobs that are orphaned (no Redis record) (must be marked failed)
 *
 * This is the critical fix for the bug where a `failed` BullMQ event was
 * being treated as a terminal outcome, causing user-facing notifications
 * and incidents to fire on transient retries.
 */

import { describe, expect, it, vi, beforeEach } from 'vitest';

// ── Hoisted mock state ──
const mocks = vi.hoisted(() => {
    const redisStore = new Map<string, string>();
    const poolQueries: Array<{ sql: string; args: unknown[] }> = [];
    let candidateRows: Array<{ id: string; status: string }> = [];
    return { redisStore, poolQueries, getCandidateRows: () => candidateRows, setCandidateRows: (r: typeof candidateRows) => { candidateRows = r; } };
});

// ── Mock Redis ──
vi.mock('../infra/redis.js', () => ({
    getRedis: () => ({
        get: vi.fn(async (key: string) => mocks.redisStore.get(key) ?? null),
        set: vi.fn(async (key: string, value: string) => {
            mocks.redisStore.set(key, value);
            return 'OK';
        }),
        scan: vi.fn(async () => ['0', []]),
        mget: vi.fn(async (...keys: string[]) => keys.map((k) => mocks.redisStore.get(k) ?? null)),
    }),
}));

// ── Mock Postgres pool ──
const fakePool = {
    query: vi.fn(async (sql: string, args?: unknown[]) => {
        mocks.poolQueries.push({ sql, args: args ?? [] });
        // Return candidate rows for the SELECT, no-op for UPDATE.
        if (sql.includes('SELECT id::text, status FROM v1_audits')) {
            return { rows: mocks.getCandidateRows() };
        }
        return { rows: [] };
    }),
};

vi.mock('../services/postgresql.js', () => ({
    getPool: () => fakePool,
    createDatabaseClient: vi.fn(),
}));

// ── Mock queue observability (no-op) ──
vi.mock('../services/queueObservability.js', () => ({
    observeQueueJobStart: vi.fn(),
    observeQueueJobCompleted: vi.fn(),
    observeQueueJobFailed: vi.fn(),
    observeQueueJobDeadLettered: vi.fn(),
    observeQueueDepth: vi.fn(),
    markQueueHeartbeat: vi.fn(),
    getQueueObservabilitySnapshot: vi.fn(() => ({ scope: 'process', capturedAt: '', queues: [], depth: [], retryStormQueues: [] })),
    resetQueueObservabilityForTests: vi.fn(),
}));

import { cleanupStaleAuditJobs, getAuditJob } from '../infra/queues/auditQueue.js';

function setStoredJob(id: string, attempts: number, maxAttempts: number, state = 'retrying'): void {
    mocks.redisStore.set(
        `queue:audit:job:${id}`,
        JSON.stringify({
            id,
            attempts,
            maxAttempts,
            state,
            payload: { url: 'https://example.com', userId: 'u1' },
        }),
    );
}

describe('cleanupStaleAuditJobs', () => {
    beforeEach(() => {
        mocks.redisStore.clear();
        mocks.poolQueries.length = 0;
        mocks.setCandidateRows([]);
        fakePool.query.mockClear();
        // Default: no candidates
        (fakePool.query as any).mockImplementation(async (sql: string, args?: unknown[]) => {
            mocks.poolQueries.push({ sql, args: args ?? [] });
            if (sql.includes('SELECT id::text, status FROM v1_audits')) {
                return { rows: mocks.getCandidateRows() };
            }
            return { rows: [] };
        });
    });

    it('does NOT mark a job as failed when it still has retry budget', async () => {
        mocks.setCandidateRows([{ id: '11111111-1111-1111-1111-111111111111', status: 'queued' }]);
        setStoredJob('11111111-1111-1111-1111-111111111111', 1, 5, 'retrying');

        const result = await cleanupStaleAuditJobs();

        expect(result.skippedRetrying).toBe(1);
        expect(result.marked).toBe(0);
        // No UPDATE should have been issued for this job.
        const updates = mocks.poolQueries.filter((q) => q.sql.includes('UPDATE v1_audits'));
        expect(updates.length).toBe(0);
    });

    it('marks a job as failed when retries are exhausted', async () => {
        mocks.setCandidateRows([{ id: '22222222-2222-2222-2222-222222222222', status: 'running' }]);
        setStoredJob('22222222-2222-2222-2222-222222222222', 5, 5, 'dead');

        const result = await cleanupStaleAuditJobs();

        expect(result.marked).toBe(1);
        expect(result.skippedRetrying).toBe(0);
        const updates = mocks.poolQueries.filter((q) => q.sql.includes('UPDATE v1_audits'));
        expect(updates.length).toBe(1);
        expect(updates[0].args[0]).toBe('22222222-2222-2222-2222-222222222222');
    });

    it('marks an orphaned job as failed when Redis has no record', async () => {
        mocks.setCandidateRows([{ id: '33333333-3333-3333-3333-333333333333', status: 'queued' }]);
        // No Redis entry for this id.

        const result = await cleanupStaleAuditJobs();

        expect(result.marked).toBe(1);
        expect(result.missing).toBe(1);
        const updates = mocks.poolQueries.filter((q) => q.sql.includes('UPDATE v1_audits'));
        expect(updates.length).toBe(1);
    });

    it('handles a mix of retrying, exhausted, and orphaned jobs correctly', async () => {
        mocks.setCandidateRows([
            { id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', status: 'queued' },
            { id: 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', status: 'running' },
            { id: 'cccccccc-cccc-cccc-cccc-cccccccccccc', status: 'queued' },
        ]);
        setStoredJob('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 2, 5, 'retrying'); // still retrying
        setStoredJob('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 5, 5, 'dead'); // exhausted
        // cccccccc has no Redis record — orphaned

        const result = await cleanupStaleAuditJobs();

        expect(result.skippedRetrying).toBe(1);
        expect(result.marked).toBe(2); // exhausted + orphaned
        expect(result.missing).toBe(1);
    });

    it('returns zero counts when there are no stale candidates', async () => {
        mocks.setCandidateRows([]);
        const result = await cleanupStaleAuditJobs();
        expect(result).toEqual({ marked: 0, skippedRetrying: 0, missing: 0 });
    });
});