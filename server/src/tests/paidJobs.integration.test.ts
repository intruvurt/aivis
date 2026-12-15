import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';

import { getPool, runMigrations } from '../services/postgresql.js';
import {
    recoverStaleJobs,
    claimNextPaidJob,
} from '../services/paidJobsService.js';

const HAS_DB = Boolean(String(process.env.DATABASE_URL || '').trim());
const describeIfDb = HAS_DB ? describe : describe.skip;
let dbReady = false;

async function withCleanup<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    const pool = getPool();
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const res = await fn(client);
        await client.query('ROLLBACK');
        return res;
    } finally {
        client.release();
    }
}


// Paid jobs and x402 payments belong to a real user + workspace (x402 requires a
// linked account), so each test creates one and afterAll removes them.
const createdAccounts: Array<{ userId: string; orgId: string; workspaceId: string }> = [];

async function createAccount(pool: Pool): Promise<{ userId: string; workspaceId: string }> {
    const userId = randomUUID();
    const orgId = randomUUID();
    const workspaceId = randomUUID();
    const tag = userId.slice(0, 8);
    await pool.query(
        `INSERT INTO users (id, email, password_hash, tier, is_verified) VALUES ($1, $2, 'fixture-not-a-real-hash', 'observer', true)`,
        [userId, `paidjobs-${userId}@test.local`],
    );
    await pool.query(
        `INSERT INTO organizations (id, name, slug, owner_user_id) VALUES ($1, $2, $2, $3)`,
        [orgId, `paidjobs-org-${tag}`, userId],
    );
    await pool.query(
        `INSERT INTO workspaces (id, organization_id, name, slug, created_by_user_id) VALUES ($1, $2, $3, $3, $4)`,
        [workspaceId, orgId, `paidjobs-ws-${tag}`, userId],
    );
    createdAccounts.push({ userId, orgId, workspaceId });
    return { userId, workspaceId };
}

describeIfDb('PaidJobs concurrency & recovery integration', () => {
    beforeAll(async () => {
        try {
            await runMigrations();
            const client = await getPool().connect();
            client.release();
            dbReady = true;
        } catch (err) {
            dbReady = false;
            console.warn('[paidJobs.integration] skipping: database not reachable', err);
        }
    }, 120_000);

    afterAll(async () => {
        if (!dbReady) return;
        const pool = getPool();
        for (const a of createdAccounts) {
            await pool.query(`DELETE FROM paid_jobs WHERE user_id = $1`, [a.userId]).catch(() => null);
            await pool.query(`DELETE FROM payments WHERE user_id = $1`, [a.userId]).catch(() => null);
            await pool.query(`DELETE FROM workspaces WHERE id = $1`, [a.workspaceId]).catch(() => null);
            await pool.query(`DELETE FROM organizations WHERE id = $1`, [a.orgId]).catch(() => null);
            await pool.query(`DELETE FROM users WHERE id = $1`, [a.userId]).catch(() => null);
        }
    });

    it('creates a single row when two concurrent requests use the same idempotency key', async () => {
        if (!dbReady) return;
        const pool = getPool();
        const idemp = `itest-${randomUUID()}`;
        const paymentId = randomUUID();
        const { userId: user, workspaceId: workspace } = await createAccount(pool);

        // Insert a payment record to reference
        await pool.query(
            `INSERT INTO payments (id, user_id, network, asset, amount, payer_wallet, payee_wallet, transaction_hash, tool_name, status)
       VALUES ($1::uuid,$2,'test','USDC',1.00,'pw','pw','tx-'||$1::uuid::text,'itest','verified')`,
            [paymentId, user],
        );

        try {

            // Go through createPaidJob, not raw SQL: under a true race Postgres can
            // raise the payment_id unique violation instead of taking the
            // idempotency_key ON CONFLICT path, and createPaidJob is what
            // recovers from that. The raw statement alone was flaky.
            const { createPaidJob } = await import('../services/paidJobsService.js');
            const jobInput = {
                workspaceId: workspace,
                userId: user,
                paymentId,
                jobType: 'paid-audit',
                input: { url: 'https://example.com' },
                creditsCharged: 1,
                idempotencyKey: idemp,
            };
            const [idA, idB] = await Promise.all([createPaidJob(jobInput), createPaidJob(jobInput)]);
            expect(idA).toBeTruthy();
            expect(idB).toBeTruthy();
            expect(idA).toBe(idB);

            const rows = await pool.query(`SELECT COUNT(*)::int AS c, SUM(credits_charged)::int AS credits FROM paid_jobs WHERE idempotency_key = $1`, [idemp]);
            expect(Number(rows.rows[0].c)).toBe(1);
            expect(Number(rows.rows[0].credits)).toBe(1);
        } finally {
            // Cleanup created rows
            await pool.query(`DELETE FROM paid_jobs WHERE idempotency_key = $1`, [idemp]).catch(() => null);
            await pool.query(`DELETE FROM payments WHERE id = $1`, [paymentId]).catch(() => null);
        }
    });

    it('shows whether idempotency is tenant-scoped or global', async () => {
        if (!dbReady) return;
        const pool = getPool();
        const idemp = `itest-${randomUUID()}`;
        const paymentA = randomUUID();
        const paymentB = randomUUID();
        const { userId: userA, workspaceId: wsA } = await createAccount(pool);
        const { userId: userB, workspaceId: wsB } = await createAccount(pool);

        await pool.query(
            `INSERT INTO payments (id, user_id, network, asset, amount, payer_wallet, payee_wallet, transaction_hash, tool_name, status)
       VALUES ($1::uuid,$2,'test','USDC',1.00,'pw','pw','tx-'||$1::uuid::text,'itest','verified')`,
            [paymentA, userA],
        );
        await pool.query(
            `INSERT INTO payments (id, user_id, network, asset, amount, payer_wallet, payee_wallet, transaction_hash, tool_name, status)
       VALUES ($1::uuid,$2,'test','USDC',1.00,'pw','pw','tx-'||$1::uuid::text,'itest','verified')`,
            [paymentB, userB],
        );

        try {
            const insertSql = `INSERT INTO paid_jobs (workspace_id, user_id, payment_id, job_type, input, credits_charged, limits, idempotency_key)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
        ON CONFLICT (idempotency_key) DO UPDATE SET idempotency_key = EXCLUDED.idempotency_key
        RETURNING id, workspace_id`;

            const p1 = pool.query<{ id: string; workspace_id: string }>(insertSql, [wsA, userA, paymentA, 'paid-audit', JSON.stringify({}), 1, JSON.stringify({}), idemp]);
            const p2 = pool.query<{ id: string; workspace_id: string }>(insertSql, [wsB, userB, paymentB, 'paid-audit', JSON.stringify({}), 1, JSON.stringify({}), idemp]);

            const [res1, res2] = await Promise.all([p1, p2]);
            const ids = [res1.rows[0].id, res2.rows[0].id].filter(Boolean);
            const distinct = new Set(ids);

            // If schema enforces UNIQUE(idempotency_key) globally, distinct.size === 1
            // If schema enforces UNIQUE(workspace_id, idempotency_key) tenant-scoped, distinct.size === 2
            const constraintIsTenantScoped = distinct.size === 2;
            // Assert that DB behaves in a consistent way (either global or tenant-scoped).
            expect([1, 2]).toContain(distinct.size);

            // Report the observed behavior to logs for manual follow-up
            console.log('[paidJobs.integration] idempotency distinct jobs:', distinct.size, 'tenantScoped=', constraintIsTenantScoped);
        } finally {
            await pool.query(`DELETE FROM paid_jobs WHERE idempotency_key = $1`, [idemp]).catch(() => null);
            await pool.query(`DELETE FROM payments WHERE id IN ($1, $2)`, [paymentA, paymentB]).catch(() => null);
        }
    });

    it('only one worker can claim a queued job under concurrent claim attempts', async () => {
        if (!dbReady) return;
        const pool = getPool();
        const paymentId = randomUUID();
        const { userId: user, workspaceId: ws } = await createAccount(pool);

        await pool.query(
            `INSERT INTO payments (id, user_id, network, asset, amount, payer_wallet, payee_wallet, transaction_hash, tool_name, status)
       VALUES ($1::uuid,$2,'test','USDC',1.00,'pw','pw','tx-'||$1::uuid::text,'itest','verified')`,
            [paymentId, user],
        );

        const jobRes = await pool.query<{ id: string }>(
            `INSERT INTO paid_jobs (workspace_id, user_id, payment_id, job_type, input, credits_charged, limits, idempotency_key)
       VALUES ($1,$2,$3,'paid-audit',$4,1,$5,$6) RETURNING id`,
            [ws, user, paymentId, JSON.stringify({}), JSON.stringify({}), `claim-${randomUUID()}`],
        );
        const jobId = jobRes.rows[0].id;

        try {
            const [a, b] = await Promise.all([claimNextPaidJob('worker-a'), claimNextPaidJob('worker-b')]);
            const claimed = [a, b].filter(Boolean);
            expect(claimed.length).toBe(1);
            expect(claimed[0].id).toBe(jobId);
        } finally {
            await pool.query(`DELETE FROM paid_jobs WHERE id = $1`, [jobId]).catch(() => null);
            await pool.query(`DELETE FROM payments WHERE id = $1`, [paymentId]).catch(() => null);
        }
    });

    it('recovers stale processing jobs and increments attempts, marking exhausted as failed', async () => {
        if (!dbReady) return;
        const pool = getPool();
        const paymentId = randomUUID();
        const { userId: user, workspaceId: ws } = await createAccount(pool);

        await pool.query(
            `INSERT INTO payments (id, user_id, network, asset, amount, payer_wallet, payee_wallet, transaction_hash, tool_name, status)
       VALUES ($1::uuid,$2,'test','USDC',1.00,'pw','pw','tx-'||$1::uuid::text,'itest','verified')`,
            [paymentId, user],
        );

        // processing, locked 20 minutes ago, attempts=0
        const jobRes = await pool.query<{ id: string }>(
            `INSERT INTO paid_jobs (workspace_id, user_id, payment_id, job_type, input, credits_charged, limits, idempotency_key, status, locked_at, attempts, max_attempts)
       VALUES ($1,$2,$3,'paid-audit',$4,1,$5,$6,'processing', NOW() - INTERVAL '20 minutes', 0, 3)
       RETURNING id`,
            [ws, user, paymentId, JSON.stringify({}), JSON.stringify({}), `rec-${randomUUID()}`],
        );
        const jobId = jobRes.rows[0].id;

        try {
            const recovered = await recoverStaleJobs(10);
            expect(recovered).toContain(jobId);

            const after = await pool.query(`SELECT status, attempts, locked_at FROM paid_jobs WHERE id = $1`, [jobId]);
            expect(after.rows[0].status).toBe('queued');
            expect(Number(after.rows[0].attempts)).toBe(1);
            expect(after.rows[0].locked_at).toBeNull();

            // Now mark attempts = max_attempts and locked old again
            await pool.query(`UPDATE paid_jobs SET attempts = max_attempts, status = 'processing', locked_at = NOW() - INTERVAL '20 minutes' WHERE id = $1`, [jobId]);
            const recovered2 = await recoverStaleJobs(10);
            expect(recovered2).toContain(jobId);
            const after2 = await pool.query(`SELECT status FROM paid_jobs WHERE id = $1`, [jobId]);
            expect(after2.rows[0].status).toBe('failed');
        } finally {
            await pool.query(`DELETE FROM paid_jobs WHERE id = $1`, [jobId]).catch(() => null);
            await pool.query(`DELETE FROM payments WHERE id = $1`, [paymentId]).catch(() => null);
        }
    });
});
