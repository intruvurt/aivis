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
  paymentId: string;
  toolName: string;
  targetUrl: string;
  status: PaidJobStatus;
  limits: {
    maxPages: number;
    maxRuntimeMs: number;
    maxLLMCalls: number;
  };
  resultHash?: string | null;
  resultPayload?: unknown;
  errorMessage?: string | null;
  workerId?: string | null;
  createdAt: string;
  startedAt?: string | null;
  completedAt?: string | null;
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
       (network, asset, amount, payer_wallet, payee_wallet, transaction_hash, tool_name, status, raw_header)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'verified',$8)
     RETURNING id`,
    [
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
  paymentId: string;
  toolName: string;
  targetUrl: string;
  limits?: Partial<PaidJob['limits']>;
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
  const res = await pool.query<{ id: string }>(
    `INSERT INTO paid_jobs (payment_id, tool_name, target_url, limits)
     VALUES ($1,$2,$3,$4)
     ON CONFLICT (payment_id) DO UPDATE SET status = EXCLUDED.status
     RETURNING id`,
    [input.paymentId, input.toolName, input.targetUrl, JSON.stringify(limits)],
  );
  return res.rows[0].id;
}

// ── Worker claim / finalize ───────────────────────────────────────────────────

/**
 * Atomically claim the next queued paid job for execution.
 * Uses row-level locking so multiple workers don't pick the same job.
 */
export async function claimNextPaidJob(workerId: string): Promise<PaidJob | null> {
  const pool = getPool();
  const res = await pool.query<PaidJob & { id: string }>(
    `UPDATE paid_jobs
     SET status = 'running', worker_id = $1, started_at = NOW()
     WHERE id = (
       SELECT id FROM paid_jobs
       WHERE status = 'queued'
       ORDER BY created_at ASC
       LIMIT 1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING id, payment_id AS "paymentId", tool_name AS "toolName",
               target_url AS "targetUrl", status, limits, result_hash AS "resultHash",
               worker_id AS "workerId", created_at AS "createdAt",
               started_at AS "startedAt", completed_at AS "completedAt"`,
    [workerId],
  );
  return res.rows[0] ?? null;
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
  await pool.query(
    `UPDATE paid_jobs
     SET status       = $1,
         result_hash  = $2,
         result_payload = $3,
         error_message  = $4,
         completed_at   = NOW()
     WHERE id = $5`,
    [
      input.status,
      resultHash,
      input.resultPayload ? JSON.stringify(input.resultPayload) : null,
      input.errorMessage ?? null,
      input.jobId,
    ],
  );
}

// ── Job retrieval (public API) ────────────────────────────────────────────────

export async function getPaidJob(jobId: string): Promise<PaidJob | null> {
  const pool = getPool();
  const res = await pool.query<PaidJob>(
    `SELECT id, payment_id AS "paymentId", tool_name AS "toolName",
            target_url AS "targetUrl", status, limits,
            result_hash AS "resultHash", result_payload AS "resultPayload",
            error_message AS "errorMessage", worker_id AS "workerId",
            created_at AS "createdAt", started_at AS "startedAt",
            completed_at AS "completedAt"
     FROM paid_jobs WHERE id = $1`,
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
