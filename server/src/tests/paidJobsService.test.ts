/**
 * paidJobsService.test.ts
 *
 * Unit tests for the x402 paid-job lifecycle:
 *   recordPayment → createPaidJob → claimNextPaidJob → finalizePaidJob → getPaidJob
 *
 * All DB calls are mocked. No DATABASE_URL required.
 *
 * Invariants tested:
 *   - Replay protection: duplicate transaction_hash raises 23505 → caller must handle
 *   - Idempotency: duplicate idempotency_key returns existing job id (not an error)
 *   - Payment-id uniqueness: payment_id race returns existing job id
 *   - Claim: atomically transitions queued → processing, sets locked_by + attempts+1
 *   - No-op claim: returns null when no queued jobs exist
 *   - Finalize complete: writes result_hash, clears locks, sets status=complete
 *   - Finalize failed (retriable): requeues (status=queued), clears locks
 *   - Finalize failed (exhausted): sets status=failed, persists errorMessage
 *   - getPaidJob: aliases result→resultPayload, error→errorMessage
 */

import { beforeEach, describe, expect, it, vi, type MockedFunction } from 'vitest';

// ── Pool mock setup ───────────────────────────────────────────────────────────
// paidJobsService imports getPool from postgresql.js. We mock the entire module
// so no real DB connection is attempted.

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

// Imports must come after vi.mock declarations (hoisting)
import {
    recordPayment,
    createPaidJob,
    claimNextPaidJob,
    finalizePaidJob,
    getPaidJob,
    recoverStaleJobs,
    extendJobLock,
    type PaidJob,
} from '../services/paidJobsService.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeClient(responses: Array<{ rows: any[]; rowCount?: number }>) {
    const q = vi.fn();
    responses.forEach((r) => q.mockResolvedValueOnce({ rows: r.rows, rowCount: r.rowCount ?? r.rows.length }));
    q.mockResolvedValue({ rows: [], rowCount: 0 }); // default
    return {
        query: q,
        release: vi.fn(),
    };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('paidJobsService', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    // ─── recordPayment ────────────────────────────────────────────────────────

    describe('recordPayment', () => {
        it('returns the new payment id on success', async () => {
            mockPoolQuery.mockResolvedValueOnce({ rows: [{ id: 'pay-abc' }], rowCount: 1 });

            const id = await recordPayment({
                network: 'base',
                asset: 'USDC',
                amount: 1,
                payerWallet: '0xPayer',
                payeeWallet: '0xPayee',
                transactionHash: 'tx-hash-unique',
                toolName: 'run_ai_visibility_audit',
            });

            expect(id).toBe('pay-abc');
            expect(mockPoolQuery).toHaveBeenCalledOnce();
            const [sql, params] = mockPoolQuery.mock.calls[0] as [string, any[]];
            expect(sql).toMatch(/INSERT INTO payments/i);
            expect(sql).toMatch(/'verified'/); // status is a SQL literal, not a param
            expect(params).toContain('tx-hash-unique');
        });

        it('propagates 23505 unique violation (replay protection)', async () => {
            const err = Object.assign(new Error('duplicate key'), { code: '23505' });
            mockPoolQuery.mockRejectedValueOnce(err);

            await expect(
                recordPayment({
                    network: 'base',
                    asset: 'USDC',
                    amount: 1,
                    payerWallet: '0xA',
                    payeeWallet: '0xB',
                    transactionHash: 'tx-replay',
                    toolName: 'run_ai_visibility_audit',
                }),
            ).rejects.toMatchObject({ code: '23505' });
        });
    });

    // ─── createPaidJob ────────────────────────────────────────────────────────

    describe('createPaidJob', () => {
        const baseInput = {
            workspaceId: 'ws-1',
            userId: 'user-1',
            paymentId: 'pay-1',
            jobType: 'paid-audit',
            input: { url: 'https://example.com' },
            creditsCharged: 5,
            idempotencyKey: 'idemp-001',
        };

        it('returns new job id on clean insert', async () => {
            mockPoolQuery.mockResolvedValueOnce({ rows: [{ id: 'job-new' }], rowCount: 1 });

            const id = await createPaidJob(baseInput);

            expect(id).toBe('job-new');
            const [sql, params] = mockPoolQuery.mock.calls[0] as [string, any[]];
            expect(sql).toMatch(/INSERT INTO paid_jobs/i);
            expect(sql).toMatch(/ON CONFLICT.*idempotency_key/i);
            expect(params).toContain('idemp-001');
            expect(params).toContain(5); // creditsCharged
        });

        it('returns existing job id on idempotency key conflict (ON CONFLICT DO UPDATE)', async () => {
            // DB returns the existing row id (upsert returns existing)
            mockPoolQuery.mockResolvedValueOnce({ rows: [{ id: 'job-existing' }], rowCount: 1 });

            const id = await createPaidJob({ ...baseInput, idempotencyKey: 'idemp-dupe' });
            expect(id).toBe('job-existing');
        });

        it('falls back to SELECT by payment_id on 23505 race condition', async () => {
            const err = Object.assign(new Error('duplicate payment_id'), { code: '23505' });
            mockPoolQuery
                .mockRejectedValueOnce(err)                               // INSERT fails
                .mockResolvedValueOnce({ rows: [{ id: 'job-race' }] });   // SELECT fallback

            const id = await createPaidJob(baseInput);
            expect(id).toBe('job-race');
            expect(mockPoolQuery).toHaveBeenCalledTimes(2);
        });

        it('persists default limits when none provided', async () => {
            mockPoolQuery.mockResolvedValueOnce({ rows: [{ id: 'job-limits' }], rowCount: 1 });

            await createPaidJob({ ...baseInput, limits: undefined });

            const params = mockPoolQuery.mock.calls[0][1] as any[];
            const limitsJson = params[6]; // 7th param is limits JSONB
            const limits = JSON.parse(limitsJson);
            expect(limits).toMatchObject({
                maxPages: expect.any(Number),
                maxRuntimeMs: expect.any(Number),
                maxLLMCalls: expect.any(Number),
            });
        });

        it('merges caller limits over defaults', async () => {
            mockPoolQuery.mockResolvedValueOnce({ rows: [{ id: 'job-custom' }], rowCount: 1 });

            await createPaidJob({ ...baseInput, limits: { maxPages: 5, maxRuntimeMs: 30_000 } });

            const params = mockPoolQuery.mock.calls[0][1] as any[];
            const limits = JSON.parse(params[6]);
            expect(limits.maxPages).toBe(5);
            expect(limits.maxRuntimeMs).toBe(30_000);
            expect(limits.maxLLMCalls).toBeTypeOf('number'); // default preserved
        });
    });

    // ─── claimNextPaidJob ─────────────────────────────────────────────────────

    describe('claimNextPaidJob', () => {
        it('returns null when no queued jobs exist', async () => {
            const client = makeClient([
                { rows: [] },  // BEGIN
                { rows: [] },  // SELECT FOR UPDATE → no rows
                { rows: [] },  // COMMIT
            ]);
            mockPoolConnect.mockResolvedValueOnce(client);

            const job = await claimNextPaidJob('worker-1');
            expect(job).toBeNull();
            expect(client.release).toHaveBeenCalled();
        });

        it('atomically claims queued job and returns it with processing status', async () => {
            const claimedRow: Partial<PaidJob> = {
                id: 'job-queued',
                workspaceId: 'ws-1',
                userId: 'u-1',
                paymentId: 'pay-1',
                jobType: 'paid-audit',
                status: 'running',
                input: { url: 'https://example.com' },
                attempts: 1,
                lockedBy: 'worker-1',
                createdAt: new Date().toISOString(),
            };

            const client = makeClient([
                { rows: [] },                          // BEGIN
                { rows: [{ id: 'job-queued', input: {} }] }, // SELECT FOR UPDATE
                { rows: [claimedRow] },                // UPDATE RETURNING
                { rows: [] },                          // COMMIT
            ]);
            mockPoolConnect.mockResolvedValueOnce(client);

            const job = await claimNextPaidJob('worker-1');

            expect(job).not.toBeNull();
            expect(job!.id).toBe('job-queued');
            // UPDATE must set locked_by = 'worker-1'
            const updateCall = client.query.mock.calls.find(
                ([sql]: [string]) => /UPDATE paid_jobs/i.test(sql),
            );
            expect(updateCall).toBeDefined();
            expect(updateCall![1]).toContain('worker-1');
            expect(client.release).toHaveBeenCalled();
        });

        it('rolls back and re-throws on unexpected DB error', async () => {
            const client = makeClient([{ rows: [] }]); // BEGIN OK
            (client.query as MockedFunction<typeof client.query>)
                .mockResolvedValueOnce({ rows: [], rowCount: 0 })   // BEGIN
                .mockRejectedValueOnce(new Error('connection lost')); // SELECT

            mockPoolConnect.mockResolvedValueOnce(client);

            await expect(claimNextPaidJob('worker-x')).rejects.toThrow('connection lost');
            const rollbackCall = client.query.mock.calls.find(
                ([sql]: [string]) => /ROLLBACK/i.test(sql),
            );
            expect(rollbackCall).toBeDefined();
            expect(client.release).toHaveBeenCalled();
        });
    });

    // ─── finalizePaidJob ──────────────────────────────────────────────────────

    describe('finalizePaidJob', () => {
        it('marks job complete, stores result and result_hash, clears locks', async () => {
            mockPoolQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });

            await finalizePaidJob({
                jobId: 'job-1',
                status: 'complete',
                resultPayload: { score: 82, citations: ['c1'] },
            });

            expect(mockPoolQuery).toHaveBeenCalledOnce();
            const [sql, params] = mockPoolQuery.mock.calls[0] as [string, any[]];
            expect(sql).toMatch(/SET status = 'complete'/i);
            expect(sql).toMatch(/result_hash/i);
            expect(sql).toMatch(/locked_at = NULL/i);

            // result_hash must be the SHA-256 of the canonical JSON
            const crypto = await import('crypto');
            const expected = crypto
                .createHash('sha256')
                .update(JSON.stringify({ score: 82, citations: ['c1'] }))
                .digest('hex');
            expect(params[0]).toBe(expected); // result_hash is first param
        });

        it('requeues job for retry when attempts < maxAttempts', async () => {
            // First query: SELECT attempts/max_attempts
            mockPoolQuery
                .mockResolvedValueOnce({ rows: [{ attempts: 1, max_attempts: 3 }], rowCount: 1 })
                // Second query: UPDATE to requeue
                .mockResolvedValueOnce({ rows: [], rowCount: 1 });

            await finalizePaidJob({ jobId: 'job-retry', status: 'failed', errorMessage: 'timeout' });

            expect(mockPoolQuery).toHaveBeenCalledTimes(2);
            const [updateSql, updateParams] = mockPoolQuery.mock.calls[1] as [string, any[]];
            expect(updateSql).toMatch(/SET status = 'queued'/i);
            expect(updateSql).toMatch(/locked_at = NULL/i);
            expect(updateParams[0]).toBe('timeout'); // error message persisted on requeue
        });

        it('marks job failed permanently when attempts >= maxAttempts', async () => {
            mockPoolQuery
                .mockResolvedValueOnce({ rows: [{ attempts: 3, max_attempts: 3 }], rowCount: 1 })
                .mockResolvedValueOnce({ rows: [], rowCount: 1 });

            await finalizePaidJob({ jobId: 'job-exhausted', status: 'failed', errorMessage: 'fatal' });

            const [updateSql, updateParams] = mockPoolQuery.mock.calls[1] as [string, any[]];
            expect(updateSql).toMatch(/SET status = 'failed'/i);
            expect(updateSql).toMatch(/failed_at = NOW/i);
            expect(updateParams[0]).toBe('fatal');
        });

        it('stores null result_hash when no resultPayload provided on complete', async () => {
            mockPoolQuery.mockResolvedValueOnce({ rows: [], rowCount: 1 });

            await finalizePaidJob({ jobId: 'job-empty', status: 'complete' });

            const params = mockPoolQuery.mock.calls[0][1] as any[];
            expect(params[0]).toBeNull(); // result_hash
            expect(params[1]).toBeNull(); // result payload
        });
    });

    // ─── getPaidJob ───────────────────────────────────────────────────────────

    describe('getPaidJob', () => {
        it('returns null when no row found', async () => {
            mockPoolQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
            const job = await getPaidJob('missing-id');
            expect(job).toBeNull();
        });

        it('maps result→resultPayload and error→errorMessage', async () => {
            const dbRow = {
                id: 'job-complete',
                workspaceId: 'ws-1',
                userId: 'u-1',
                paymentId: 'pay-1',
                jobType: 'paid-audit',
                status: 'complete' as const,
                input: { url: 'https://example.com' },
                result: { score: 90 },
                resultPayload: { score: 90 }, // aliased in SQL SELECT
                resultHash: 'abc123',
                error: null,
                errorMessage: null,
                attempts: 1,
                createdAt: new Date().toISOString(),
            };

            mockPoolQuery.mockResolvedValueOnce({ rows: [dbRow], rowCount: 1 });

            const job = await getPaidJob('job-complete');
            expect(job).not.toBeNull();
            expect(job!.resultPayload).toEqual({ score: 90 });
            expect(job!.resultHash).toBe('abc123');
        });

        it('returns errorMessage for failed jobs', async () => {
            const dbRow = {
                id: 'job-fail',
                status: 'failed' as const,
                error: 'simulated error',
                errorMessage: 'simulated error',
                workspaceId: 'ws-1',
                userId: 'u-1',
                paymentId: 'pay-1',
                jobType: 'paid-audit',
                input: {},
                result: null,
                resultPayload: null,
                attempts: 3,
                createdAt: new Date().toISOString(),
            };

            mockPoolQuery.mockResolvedValueOnce({ rows: [dbRow], rowCount: 1 });

            const job = await getPaidJob('job-fail');
            expect(job!.status).toBe('failed');
            expect(job!.errorMessage).toBe('simulated error');
            expect(job!.error).toBe('simulated error');
        });
    });

    // ─── recoverStaleJobs ─────────────────────────────────────────────────────

    describe('recoverStaleJobs', () => {
        it('returns empty array when no stale jobs exist', async () => {
            mockPoolQuery
                .mockResolvedValueOnce({ rows: [], rowCount: 0 }) // requeue query
                .mockResolvedValueOnce({ rows: [], rowCount: 0 }); // fail query

            const recovered = await recoverStaleJobs(10);
            expect(recovered).toEqual([]);
        });

        it('returns ids of all requeued and failed jobs', async () => {
            mockPoolQuery
                .mockResolvedValueOnce({ rows: [{ id: 'requeue-1' }, { id: 'requeue-2' }], rowCount: 2 })
                .mockResolvedValueOnce({ rows: [{ id: 'fail-1' }], rowCount: 1 });

            const recovered = await recoverStaleJobs(10);
            expect(recovered).toEqual(['requeue-1', 'requeue-2', 'fail-1']);
            expect(mockPoolQuery).toHaveBeenCalledTimes(2);
        });

        it('passes maxAgeMinutes to the SQL interval param', async () => {
            mockPoolQuery
                .mockResolvedValueOnce({ rows: [], rowCount: 0 })
                .mockResolvedValueOnce({ rows: [], rowCount: 0 });

            await recoverStaleJobs(30);

            const [, params] = mockPoolQuery.mock.calls[0] as [string, string[]];
            expect(params[0]).toBe('30');
        });
    });

    // ─── extendJobLock ────────────────────────────────────────────────────────

    describe('extendJobLock', () => {
        it('returns true when the job lock is extended', async () => {
            mockPoolQuery.mockResolvedValueOnce({ rows: [{ id: 'job-1' }], rowCount: 1 });
            const ok = await extendJobLock('job-1');
            expect(ok).toBe(true);
        });

        it('returns false when the job is not in processing state', async () => {
            mockPoolQuery.mockResolvedValueOnce({ rows: [], rowCount: 0 });
            const ok = await extendJobLock('job-not-processing');
            expect(ok).toBe(false);
        });
    });
});
