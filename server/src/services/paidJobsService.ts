/**
 * paidJobsService.ts
 *
 * Database operations for the x402 Paid Job Orchestration Layer.
 *
 * Tables: payments, paid_jobs, agent_budget_limits (migration 029)
 *
 * Invariants:
 *   - payments.transaction_hash is UNIQUE → replay protection enforced at DB level.
 *   - paid_jobs.payment_id is UNIQUE → one job per payment, no double-execution.
 *   - All payment records are append-only; status transitions are logged.
 *   - paidJobsService never calls AI models or executes audit logic.
 */

import { getPool } from './postgresql.js';
import crypto from 'crypto';

// ── Types ─────────────────────────────────────────────────────────────────────

export type PaymentStatus = 'pending' | 'verified' | 'failed' | 'refunded';
export type PaidJobStatus = 'queued' | 'running' | 'complete' | 'failed';

export interface CreatePaymentInput {
    /** AiVIS account that made the call; x402 payments require a linked account. */
    userId: string;
    network: string;
    asset: string;
    amount: number;
    payerWallet: string;
    payeeWallet: string;
    transactionHash: string;
    toolName: string;
    rawHeader?: string;
}

export interface PaidJob {
    id: string;
    workspaceId: string;
    userId: string;
    paymentId: string;
    jobType: string;
    status: PaidJobStatus;
    input: unknown;
    result?: unknown;
    resultHash?: string | null;
    attempts: number;
    maxAttempts: number;
    lockedAt?: string | null;
    lockedBy?: string | null;
    error?: string | null;
    createdAt: string;
    startedAt?: string | null;
    completedAt?: string | null;
    failedAt?: string | null;
    // Optional metadata and execution details
    toolName?: string;
    targetUrl?: string;
    // resultPayload kept separate from generic `result` for clarity in callers
    resultPayload?: unknown;
    // legacy / descriptive error field (some callers expect `errorMessage`)
    errorMessage?: string | null;
    transactionHash?: string | null;
    // Limits applied to this paid job (used by workers and creation helpers)
    limits?: {
        maxPages?: number;
        maxRuntimeMs?: number;
        maxLLMCalls?: number;
        maxCredits?: number;
        remainingCredits?: number;
        // allow extensions with additional limit fields
        [key: string]: any;
    };
}

// ── Payment record creation ───────────────────────────────────────────────────

/**
 * Write a verified x402 payment to the immutable ledger.
 * Returns the new payment row id.
 *
 * Throws if the transaction_hash already exists (replay protection).
 */
export async function recordPayment(input: CreatePaymentInput): Promise<string> {
    const pool = getPool();
    const res = await pool.query<{ id: string }>(
        `INSERT INTO payments
       (user_id, network, asset, amount, payer_wallet, payee_wallet, transaction_hash, tool_name, status, raw_header, method)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'verified',$9,'x402')
     RETURNING id`,
        [
            input.userId,
            input.network,
            input.asset,
            input.amount,
            input.payerWallet,
            input.payeeWallet,
            input.transactionHash,
            input.toolName,
            input.rawHeader ?? null,
        ],
    );
    return res.rows[0].id;
}

// ── Paid job creation ─────────────────────────────────────────────────────────

export interface CreatePaidJobInput {
    workspaceId: string;
    userId: string;
    paymentId: string;
    jobType: string;
    input: unknown;
    creditsCharged?: number;
    limits?: Partial<PaidJob['limits']>;
    idempotencyKey: string; // required for DB-level deduplication
}

const DEFAULT_LIMITS: PaidJob['limits'] = {
    maxPages: 500,
    maxRuntimeMs: 300_000,
    maxLLMCalls: 50,
};

/**
 * Create a paid_jobs row bridging the verified payment to the worker queue.
 * The UNIQUE(payment_id) constraint prevents double-job creation.
 */
export async function createPaidJob(input: CreatePaidJobInput): Promise<string> {
    const limits = { ...DEFAULT_LIMITS, ...input.limits };
    const pool = getPool();
    // Prefer DB-level idempotency when an idempotency key is provided. Attempt
    // to insert using the idempotency key and upsert on that key. If the
    // payment_id unique constraint is violated (rare race), fall back to
    // selecting the existing job by payment_id to return its id.
    const idemp = input.idempotencyKey;
    try {
        const res = await pool.query<{ id: string }>(
            `INSERT INTO paid_jobs (workspace_id, user_id, payment_id, job_type, input, credits_charged, limits, idempotency_key)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (idempotency_key) DO UPDATE SET idempotency_key = EXCLUDED.idempotency_key
     RETURNING id`,
            [
                input.workspaceId,
                input.userId,
                input.paymentId,
                input.jobType,
                JSON.stringify(input.input),
                input.creditsCharged ?? 0,
                JSON.stringify(limits),
                idemp,
            ],
        );
        return res.rows[0].id;
    } catch (err: any) {
        // On unique_violation due to payment_id race, return existing job id.
        if (err && err.code === '23505') {
            const existing = await pool.query<{ id: string }>(
                `SELECT id FROM paid_jobs WHERE payment_id = $1 LIMIT 1`,
                [input.paymentId],
            );
            if (existing.rows[0]) return existing.rows[0].id;
        }
        throw err;
    }
}

// ── Worker claim / finalize ───────────────────────────────────────────────────

/**
 * Atomically claim the next queued paid job for execution.
 * Uses row-level locking so multiple workers don't pick the same job.
 */
export async function claimNextPaidJob(workerId: string): Promise<PaidJob | null> {
    const pool = getPool();
    // Use a SELECT FOR UPDATE SKIP LOCKED to pick a single id, then atomically
    // update the row to set processing/lock metadata. This two-step pattern
    // avoids race conditions and ensures proper visibility for RLS contexts.
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const pick = await client.query<{ id: string; input: any }>(
            `SELECT id, input
       FROM paid_jobs
       WHERE status = 'queued'
       ORDER BY created_at ASC
       FOR UPDATE SKIP LOCKED
       LIMIT 1`,
        );
        if (!pick.rows[0]) {
            await client.query('COMMIT');
            return null;
        }
        const id = pick.rows[0].id;
        const upd = await client.query<PaidJob & { id: string }>(
            `UPDATE paid_jobs
       SET status = 'processing', locked_at = NOW(), locked_by = $1, started_at = NOW(), attempts = attempts + 1
       WHERE id = $2
       RETURNING id, workspace_id AS "workspaceId", user_id AS "userId", payment_id AS "paymentId", job_type AS "jobType",
                 input, status, result_hash AS "resultHash", result AS "result", attempts, max_attempts, limits,
                 locked_by AS "workerId", created_at AS "createdAt",
                 started_at AS "startedAt", completed_at AS "completedAt", failed_at AS "failedAt", credits_charged`,
            [workerId, id],
        );
        // NOTE: The returned row intentionally does not include joined payment fields here.
        // We will hydrate additional fields (limits, result, etc.) in getPaidJob which is used
        // by public APIs. Workers receive `input` and `limits` via the returned row as needed.
        await client.query('COMMIT');
        return upd.rows[0] ?? null;
    } catch (e) {
        await client.query('ROLLBACK');
        throw e;
    } finally {
        client.release();
    }
}

/**
 * Recover stale jobs that have been `processing` longer than maxAgeMinutes.
 * Returns an array of recovered job ids for logging/metrics.
 */
export async function recoverStaleJobs(maxAgeMinutes = 10): Promise<string[]> {
    const pool = getPool();
    // Requeue jobs that are processing but whose lock has expired and still have retries left.
    const requeueRes = await pool.query<{ id: string; attempts: number }>(
        `UPDATE paid_jobs
         SET status = 'queued', locked_at = NULL, locked_by = NULL, started_at = NULL, error = NULL, attempts = attempts + 1
         WHERE status = 'processing'
           AND locked_at < NOW() - ($1 || ' minutes')::interval
           AND attempts < COALESCE(max_attempts, 3)
         RETURNING id, attempts`,
        [String(maxAgeMinutes)],
    );

    // Any processing jobs which have exhausted retries should be marked failed.
    const failRes = await pool.query<{ id: string }>(
        `UPDATE paid_jobs
         SET status = 'failed', failed_at = NOW(), error = 'Maximum retry attempts exceeded', completed_at = NOW(), locked_at = NULL, locked_by = NULL
         WHERE status = 'processing'
           AND locked_at < NOW() - ($1 || ' minutes')::interval
           AND attempts >= COALESCE(max_attempts, 3)
         RETURNING id`,
        [String(maxAgeMinutes)],
    );

    const recoveredIds = [...requeueRes.rows.map((r) => r.id), ...failRes.rows.map((r) => r.id)];
    if (recoveredIds.length > 0) {
        console.log('[PaidJobsService] Recovered stale jobs:', { count: recoveredIds.length, ids: recoveredIds });
    }
    return recoveredIds;
}

/**
 * Extend the lock timestamp for an actively-processing job. Used as a heartbeat
 * by workers to indicate liveness and prevent premature recovery.
 */
export async function extendJobLock(jobId: string): Promise<boolean> {
    const pool = getPool();
    const res = await pool.query<{ id: string }>(
        `UPDATE paid_jobs
         SET locked_at = NOW()
         WHERE id = $1 AND status = 'processing'
         RETURNING id`,
        [jobId],
    );
    const ok = (res.rowCount ?? 0) > 0;
    if (ok) console.log('[PaidJobsService] Extended lock for job', { jobId });
    return ok;
}

export interface FinalizeJobInput {
    jobId: string;
    status: 'complete' | 'failed';
    resultPayload?: unknown;
    errorMessage?: string;
}

/**
 * Mark a paid job as complete or failed and write the result.
 * result_hash is the SHA-256 of the canonical JSON result payload.
 */
export async function finalizePaidJob(input: FinalizeJobInput): Promise<void> {
    const pool = getPool();
    let resultHash: string | null = null;
    if (input.resultPayload) {
        resultHash = crypto
            .createHash('sha256')
            .update(JSON.stringify(input.resultPayload))
            .digest('hex');
    }
    // For success: mark complete and clear locks
    if (input.status === 'complete') {
        await pool.query(
            `UPDATE paid_jobs
         SET status = 'complete', result_hash = $1, result = $2, error = NULL,
             completed_at = NOW(), locked_at = NULL, locked_by = NULL
         WHERE id = $3`,
            [resultHash, input.resultPayload ? JSON.stringify(input.resultPayload) : null, input.jobId],
        );
        console.log('[PaidJobsService] finalizePaidJob: complete', { jobId: input.jobId });
        return;
    }

    // Failure handling with retry boundaries
    const cur = await pool.query<{ attempts: number; max_attempts: number }>(
        `SELECT attempts, COALESCE(max_attempts, 3) AS max_attempts FROM paid_jobs WHERE id = $1`,
        [input.jobId],
    );
    const row = cur.rows[0];
    const attempts = row?.attempts ?? 0;
    const maxAttempts = row?.max_attempts ?? 3;

    if (attempts < maxAttempts) {
        // Requeue for retry: clear locks and started_at so it can be claimed again
        await pool.query(
            `UPDATE paid_jobs
         SET status = 'queued', error = $1, locked_at = NULL, locked_by = NULL, started_at = NULL
         WHERE id = $2`,
            [input.errorMessage ?? null, input.jobId],
        );
        console.log('[PaidJobsService] finalizePaidJob: requeued for retry', {
            jobId: input.jobId,
            attempts,
            maxAttempts,
        });
        return;
    }

    // Exceeded retries: mark as failed
    await pool.query(
        `UPDATE paid_jobs
     SET status = 'failed', error = $1, failed_at = NOW(), completed_at = NOW(), locked_at = NULL, locked_by = NULL
     WHERE id = $2`,
        [input.errorMessage ?? null, input.jobId],
    );
    console.log('[PaidJobsService] finalizePaidJob: marked failed', { jobId: input.jobId, attempts, maxAttempts });
}

// ── Job retrieval (public API) ────────────────────────────────────────────────

export async function getPaidJob(jobId: string): Promise<PaidJob | null> {
    const pool = getPool();
    const res = await pool.query<PaidJob>(
        `SELECT pj.id,
            pj.workspace_id AS "workspaceId",
            pj.user_id AS "userId",
            pj.payment_id AS "paymentId",
            pj.job_type AS "jobType",
            pj.status,
            pj.input,
            pj.result AS "result",
            pj.result AS "resultPayload",
            pj.result_hash AS "resultHash",
            pj.attempts,
            pj.max_attempts,
            pj.limits AS "limits",
            pj.locked_at,
            pj.locked_by,
            pj.error AS "error",
            pj.error AS "errorMessage",
            p.tool_name AS "toolName",
            p.transaction_hash AS "transactionHash",
            pj.created_at AS "createdAt",
            pj.started_at AS "startedAt",
            pj.completed_at AS "completedAt",
            pj.failed_at AS "failedAt"
     FROM paid_jobs pj
     LEFT JOIN payments p ON p.id = pj.payment_id
     WHERE pj.id = $1`,
        [jobId],
    );
    return res.rows[0] ?? null;
}

// ── Agent budget limits / rate limiting ───────────────────────────────────────

export interface AgentBudgetLimits {
    wallet: string;
    dailyLimit: number;
    monthlyLimit: number;
    callsPerMinute: number;
    blocked: boolean;
    blockReason?: string | null;
}

/**
 * Returns the budget limits for a wallet, or default limits if none recorded.
 */
export async function getAgentBudgetLimits(wallet: string): Promise<AgentBudgetLimits> {
    const pool = getPool();
    const res = await pool.query<AgentBudgetLimits>(
        `SELECT wallet,
            daily_limit   AS "dailyLimit",
            monthly_limit AS "monthlyLimit",
            calls_per_minute AS "callsPerMinute",
            blocked,
            block_reason AS "blockReason"
     FROM agent_budget_limits WHERE wallet = $1`,
        [wallet],
    );
    return res.rows[0] ?? {
        wallet,
        dailyLimit: 10.00,
        monthlyLimit: 100.00,
        callsPerMinute: 10,
        blocked: false,
        blockReason: null,
    };
}

/**
 * Upsert budget limits for a wallet (platform-admin use only).
 */
export async function setAgentBudgetLimits(
    wallet: string,
    limits: Partial<Omit<AgentBudgetLimits, 'wallet'>>,
): Promise<void> {
    const pool = getPool();
    await pool.query(
        `INSERT INTO agent_budget_limits (wallet, daily_limit, monthly_limit, calls_per_minute, blocked, block_reason)
     VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (wallet) DO UPDATE SET
       daily_limit      = COALESCE($2, agent_budget_limits.daily_limit),
       monthly_limit    = COALESCE($3, agent_budget_limits.monthly_limit),
       calls_per_minute = COALESCE($4, agent_budget_limits.calls_per_minute),
       blocked          = COALESCE($5, agent_budget_limits.blocked),
       block_reason     = COALESCE($6, agent_budget_limits.block_reason),
       updated_at       = NOW()`,
        [
            wallet,
            limits.dailyLimit ?? null,
            limits.monthlyLimit ?? null,
            limits.callsPerMinute ?? null,
            limits.blocked ?? null,
            limits.blockReason ?? null,
        ],
    );
}

/**
 * Check if a wallet has spent more than its daily limit today.
 * Fails open (returns false = not exceeded) if the DB query fails.
 */
export async function isDailyLimitExceeded(wallet: string, toolCost: number): Promise<boolean> {
    try {
        const pool = getPool();
        const [limitsRes, spentRes] = await Promise.all([
            getAgentBudgetLimits(wallet),
            pool.query<{ total: string }>(
                `SELECT COALESCE(SUM(amount), 0)::text AS total
         FROM payments
         WHERE payer_wallet = $1
           AND status = 'verified'
           AND created_at >= date_trunc('day', NOW())`,
                [wallet],
            ),
        ]);
        if (limitsRes.blocked) return true;
        const spent = parseFloat(spentRes.rows[0]?.total ?? '0');
        return spent + toolCost > limitsRes.dailyLimit;
    } catch {
        return false; // fail-open
    }
}
