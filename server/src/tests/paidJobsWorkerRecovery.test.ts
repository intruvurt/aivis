/**
 * paidJobsWorkerRecovery.test.ts
 *
 * Tests the worker crash-recovery lifecycle:
 *
 *   worker-A claims job
 *     ↓
 *   worker-A crashes (no finalize called)
 *     ↓
 *   lock expires (simulated via recoverStaleJobs)
 *     ↓
 *   worker-B successfully claims the same job
 *     ↓
 *   worker-B finalizes (complete or failure paths)
 *
 * Also tests heartbeat (extendJobLock) interrupt scenarios:
 *   heartbeat prevents recovery while worker is alive
 *   heartbeat stops → lock expires → recovery fires
 *
 * All DB calls are mocked. No DATABASE_URL required.
 *
 * Invariants tested:
 *   - A crashed worker's locked job is surfaced by recoverStaleJobs
 *   - recoverStaleJobs requeues the job (not fails it) when attempts < maxAttempts
 *   - recoverStaleJobs permanently fails when attempts >= maxAttempts
 *   - A second worker can claim the requeued job after recovery
 *   - The second worker can finalize with a result → state machine reaches 'complete'
 *   - A live heartbeat keeps locked_at fresh, suppressing premature recovery
 *   - Recovery after heartbeat stops surfaces the job correctly
 *   - Multiple concurrent recovery calls are idempotent (no double-requeue)
 */

import { beforeEach, describe, expect, it, vi, type MockedFunction } from 'vitest';

// ── Pool mock setup ───────────────────────────────────────────────────────────

const mockPoolQuery = vi.fn();
const mockClientQuery = vi.fn();
const mockClientRelease = vi.fn();
const mockPoolConnect = vi.fn();

vi.mock('../services/postgresql.js', () => ({
    getPool: () => ({
        query: mockPoolQuery,
        connect: mockPoolConnect,
    }),
}));

import {
    claimNextPaidJob,
    finalizePaidJob,
    recoverStaleJobs,
    extendJobLock,
    type PaidJob,
} from '../services/paidJobsService.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Build a fake pool client that returns responses in sequence. */
function makeClient(responses: Array<{ rows: any[]; rowCount?: number }>) {
    const q = vi.fn();
    responses.forEach((r) =>
        q.mockResolvedValueOnce({ rows: r.rows, rowCount: r.rowCount ?? r.rows.length }),
    );
    q.mockResolvedValue({ rows: [], rowCount: 0 }); // fallback
    return { query: q, release: vi.fn() };
}

/** Minimal PaidJob row as returned from the UPDATE…RETURNING in claimNextPaidJob. */
function makeJobRow(overrides: Partial<PaidJob> = {}): PaidJob {
    return {
        id: 'job-1',
        workspaceId: 'ws-1',
        userId: 'u-1',
        paymentId: 'pay-1',
        jobType: 'paid-audit',
        status: 'running',
        input: { url: 'https://example.com' },
        attempts: 1,
        maxAttempts: 3,
        lockedBy: 'worker-A',
        createdAt: new Date().toISOString(),
        ...overrides,
    };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('paidJobsWorkerRecovery', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    // ─── Scenario 1: crash + requeue ──────────────────────────────────────────

    describe('worker-A crashes before finalize → recoverStaleJobs requeues → worker-B claims', () => {
        it('recoverStaleJobs requeues a stale processing job when attempts < maxAttempts', async () => {
            // Simulate: one stale job requeued, none exhausted
            mockPoolQuery
                .mockResolvedValueOnce({ rows: [{ id: 'job-1', attempts: 1 }], rowCount: 1 }) // requeue UPDATE
                .mockResolvedValueOnce({ rows: [], rowCount: 0 });                            // fail UPDATE (none)

            const recovered = await recoverStaleJobs(10);

            expect(recovered).toContain('job-1');
            // First UPDATE must set status = 'queued' and clear locks
            const [requeueSql] = mockPoolQuery.mock.calls[0] as [string, any[]];
            expect(requeueSql).toMatch(/SET status = 'queued'/i);
            expect(requeueSql).toMatch(/locked_at = NULL/i);
            expect(requeueSql).toMatch(/locked_by = NULL/i);
        });

        it('worker-B successfully claims the requeued job after worker-A crash', async () => {
            const jobRow = makeJobRow({ lockedBy: 'worker-B', attempts: 2 });

            const client = makeClient([
                { rows: [] },                                    // BEGIN
                { rows: [{ id: 'job-1', input: {} }] },         // SELECT FOR UPDATE
                { rows: [jobRow] },                              // UPDATE RETURNING
                { rows: [] },                                    // COMMIT
            ]);
            mockPoolConnect.mockResolvedValueOnce(client);

            const claimed = await claimNextPaidJob('worker-B');

            expect(claimed).not.toBeNull();
            expect(claimed!.id).toBe('job-1');

            // UPDATE must record worker-B as the new owner
            const updateCall = client.query.mock.calls.find(
                ([sql]: [string]) => /UPDATE paid_jobs/i.test(sql),
            );
            expect(updateCall).toBeDefined();
            expect(updateCall![1]).toContain('worker-B');
            expect(client.release).toHaveBeenCalled();
        });

        it('worker-B finalizes with complete status → lifecycle reaches terminal state', async () => {
            mockPoolQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });

            await finalizePaidJob({
                jobId: 'job-1',
                status: 'complete',
                resultPayload: { score: 91, citations: ['c-x'] },
            });

            expect(mockPoolQuery).toHaveBeenCalledOnce();
            const [sql, params] = mockPoolQuery.mock.calls[0] as [string, any[]];
            expect(sql).toMatch(/SET status = 'complete'/i);
            expect(sql).toMatch(/locked_at = NULL/i);

            // result_hash must be deterministic SHA-256 of the payload
            const crypto = await import('crypto');
            const expected = crypto
                .createHash('sha256')
                .update(JSON.stringify({ score: 91, citations: ['c-x'] }))
                .digest('hex');
            expect(params[0]).toBe(expected);
        });
    });

    // ─── Scenario 2: crash + exhausted retries ────────────────────────────────

    describe('worker crashes on final attempt → recoverStaleJobs permanently fails', () => {
        it('marks job failed when attempts >= maxAttempts', async () => {
            // First UPDATE (requeue): no rows (attempts >= maxAttempts for this job)
            // Second UPDATE (fail): returns job-1
            mockPoolQuery
                .mockResolvedValueOnce({ rows: [], rowCount: 0 })                   // requeue → 0 rows
                .mockResolvedValueOnce({ rows: [{ id: 'job-1' }], rowCount: 1 }); // fail → 1 row

            const recovered = await recoverStaleJobs(10);

            expect(recovered).toContain('job-1');
            const [failSql] = mockPoolQuery.mock.calls[1] as [string, any[]];
            expect(failSql).toMatch(/SET status = 'failed'/i);
            expect(failSql).toMatch(/failed_at = NOW/i);
        });

        it('permanently failed job returns null on next claim attempt', async () => {
            // Queue is empty after permanent failure
            const client = makeClient([
                { rows: [] }, // BEGIN
                { rows: [] }, // SELECT FOR UPDATE → empty
                { rows: [] }, // COMMIT
            ]);
            mockPoolConnect.mockResolvedValueOnce(client);

            const claimed = await claimNextPaidJob('worker-C');
            expect(claimed).toBeNull();
        });
    });

    // ─── Scenario 3: heartbeat keeps job alive ────────────────────────────────

    describe('heartbeat (extendJobLock) suppresses premature recovery', () => {
        it('extendJobLock returns true while worker is live → recovery would not fire', async () => {
            // Simulate a healthy worker heartbeat: UPDATE returns a row (lock extended)
            mockPoolQuery.mockResolvedValueOnce({ rows: [{ id: 'job-live' }], rowCount: 1 });

            const ok = await extendJobLock('job-live');
            expect(ok).toBe(true);

            // The SQL must refresh locked_at, which keeps the lock younger than maxAgeMinutes
            const [sql] = mockPoolQuery.mock.calls[0] as [string, any[]];
            expect(sql).toMatch(/SET locked_at = NOW/i);
            expect(sql).toMatch(/status = 'processing'/i);
        });

        it('extendJobLock returns false once worker is gone (job no longer processing)', async () => {
            // UPDATE matches 0 rows because job was already recovered/finished
            mockPoolQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });

            const ok = await extendJobLock('job-recovered');
            expect(ok).toBe(false);
        });
    });

    // ─── Scenario 4: concurrent recovery idempotency ─────────────────────────

    describe('concurrent recoverStaleJobs calls are idempotent', () => {
        it('second recovery call on already-requeued job returns 0 additional ids', async () => {
            // After the first call requeued the job, its status is now 'queued'.
            // The second call's WHERE clause (status = 'processing') matches nothing.
            mockPoolQuery
                .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // requeue → nothing
                .mockResolvedValueOnce({ rows: [], rowCount: 0 }); // fail → nothing

            const recovered = await recoverStaleJobs(10);
            expect(recovered).toHaveLength(0);
        });

        it('recovery after finalize finds nothing (no stale processing jobs remain)', async () => {
            // Worker-B already finalized → status is 'complete', not 'processing'.
            // recoverStaleJobs WHERE clause excludes it.
            mockPoolQuery
                .mockResolvedValueOnce({ rows: [], rowCount: 0 })
                .mockResolvedValueOnce({ rows: [], rowCount: 0 });

            const recovered = await recoverStaleJobs(10);
            expect(recovered).toHaveLength(0);
            // Confirm both UPDATE queries ran (one for requeue, one for fail)
            expect(mockPoolQuery).toHaveBeenCalledTimes(2);
        });
    });

    // ─── Scenario 5: full crash-recovery end-to-end sequence ─────────────────

    describe('full sequence: crash → recover → reclaim → complete', () => {
        it('executes all five lifecycle stages in order without DB errors', async () => {
            const callLog: string[] = [];

            // Stage 1: worker-A claims
            const clientA = makeClient([
                { rows: [] },                                     // BEGIN
                { rows: [{ id: 'job-seq', input: {} }] },        // SELECT FOR UPDATE
                { rows: [makeJobRow({ id: 'job-seq', lockedBy: 'worker-A' })] }, // UPDATE RETURNING
                { rows: [] },                                     // COMMIT
            ]);
            mockPoolConnect.mockResolvedValueOnce(clientA);

            const claimedByA = await claimNextPaidJob('worker-A');
            callLog.push(`claimed-by-A:${claimedByA!.id}`);
            expect(claimedByA).not.toBeNull();

            // Stage 2: recoverStaleJobs (A crashed, no heartbeat)
            mockPoolQuery
                .mockResolvedValueOnce({ rows: [{ id: 'job-seq', attempts: 1 }], rowCount: 1 })
                .mockResolvedValueOnce({ rows: [], rowCount: 0 });

            const recovered = await recoverStaleJobs(10);
            callLog.push(`recovered:${recovered[0]}`);
            expect(recovered).toContain('job-seq');

            // Stage 3: worker-B claims the requeued job
            const clientB = makeClient([
                { rows: [] },
                { rows: [{ id: 'job-seq', input: {} }] },
                { rows: [makeJobRow({ id: 'job-seq', lockedBy: 'worker-B', attempts: 2 })] },
                { rows: [] },
            ]);
            mockPoolConnect.mockResolvedValueOnce(clientB);

            const claimedByB = await claimNextPaidJob('worker-B');
            callLog.push(`claimed-by-B:${claimedByB!.id}`);
            expect(claimedByB!.id).toBe('job-seq');

            // Stage 4: worker-B sends a heartbeat (live)
            mockPoolQuery.mockResolvedValueOnce({ rows: [{ id: 'job-seq' }], rowCount: 1 });
            const heartbeat = await extendJobLock('job-seq');
            callLog.push(`heartbeat:${heartbeat}`);
            expect(heartbeat).toBe(true);

            // Stage 5: worker-B finalizes successfully
            mockPoolQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });
            await finalizePaidJob({
                jobId: 'job-seq',
                status: 'complete',
                resultPayload: { score: 95 },
            });
            callLog.push('finalized:complete');

            // Verify full sequence executed in correct order
            expect(callLog).toEqual([
                'claimed-by-A:job-seq',
                'recovered:job-seq',
                'claimed-by-B:job-seq',
                'heartbeat:true',
                'finalized:complete',
            ]);
        });
    });
});
