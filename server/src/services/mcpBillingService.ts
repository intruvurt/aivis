/**
 * mcpBillingService.ts
 *
 * Per-call credit billing layer for MCP and WebMCP tool invocations.
 *
 * Design:
 *   - TOOL_CREDIT_COST defines credits consumed per successful tool call.
 *   - Zero-cost tools (read-only lookups) pass through with no ledger write.
 *   - Insufficient balance → HTTP 402 with x402-compatible payload so autonomous
 *     agents can detect the condition and surface a recharge URL to the operator.
 *   - Deduction happens AFTER the tool succeeds (no reservation needed for credits —
 *     the monthly quota slot reservation already guards concurrency).
 *   - If deduction fails post-call it is logged but does NOT roll back the result —
 *     observability must never silently eat a successful tool execution.
 *
 * Free tier policy:
 *   - observer users get MCP_OBSERVER_FREE_CALLS free tool calls / month (default 10).
 *   - Once exhausted, charged as credits. If balance is also zero → 402.
 */

import crypto from 'node:crypto';
import { getCreditLedgerBalance, appendCreditLedgerEvent } from './creditLedger.js';
import { getPool } from './postgresql.js';

// ── Tool credit costs ─────────────────────────────────────────────────────────

/**
 * Credits consumed per successful invocation of each tool.
 * Read-only tools (0) are always free.
 * Write / AI-intensive tools consume non-zero credits.
 */
export const TOOL_CREDIT_COST: Record<string, number> = {
  run_audit: 5,
  scan_url: 5,
  run_citation_test: 3,
  reanalyze_url: 5,
  compare_competitors: 5,
  create_remediation_plan: 4,
  validate_queries_evidence: 2,
  run_page_validation: 1,
  list_audits: 0,
  get_audit_report: 0,
  export_report: 0,
  get_visibility_history: 0,
  get_audit: 0,
  get_analytics: 0,
  get_evidence: 0,
  get_usage: 0,
  list_competitors: 0,
  get_methodology: 0,
  list_projects: 0,
};

/** Credits consumed by a tool; defaults to 2 for unknown/future tools. */
export function getToolCreditCost(toolName: string): number {
  if (Object.prototype.hasOwnProperty.call(TOOL_CREDIT_COST, toolName)) {
    return TOOL_CREDIT_COST[toolName];
  }
  return 2;
}

// ── Free-tier observer allowance ──────────────────────────────────────────────

const MCP_OBSERVER_FREE_CALLS =
  Number(process.env.MCP_OBSERVER_FREE_CALLS_PER_MONTH ?? 10);

/**
 * For observer-tier callers: count how many paid (credit > 0) tool calls they have
 * already made this calendar month.
 */
async function getObserverFreeCallsUsed(userId: string): Promise<number> {
  const pool = getPool();
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0).toISOString().slice(0, 10);
  try {
    const { rows } = await pool.query<{ total: string }>(
      `SELECT COUNT(*)::int AS total
         FROM credit_ledger
        WHERE user_id = $1
          AND type = 'usage'
          AND source = 'mcp'
          AND created_at::date >= $2
          AND created_at::date <= $3
          AND delta < 0`,
      [userId, monthStart, monthEnd],
    );
    return Number(rows[0]?.total || 0);
  } catch {
    return 0;
  }
}

// ── 402 payload ───────────────────────────────────────────────────────────────

export interface McpPaymentRequired {
  error: string;
  code: 'INSUFFICIENT_CREDITS';
  required_credits: number;
  current_balance: number;
  recharge_url: string;
  /** x402-compatible payment descriptor */
  'x-payment': {
    scheme: 'aivis-credits';
    amount: number;
    currency: 'aivis_credits';
    recharge_url: string;
  };
}

export function build402Payload(args: {
  required: number;
  balance: number;
}): McpPaymentRequired {
  const rechargeUrl = `${process.env.CLIENT_ORIGIN ?? 'https://aivis.biz'}/pricing?intent=mcp-credits`;
  return {
    error: 'Insufficient credits for this tool call.',
    code: 'INSUFFICIENT_CREDITS',
    required_credits: args.required,
    current_balance: args.balance,
    recharge_url: rechargeUrl,
    'x-payment': {
      scheme: 'aivis-credits',
      amount: args.required,
      currency: 'aivis_credits',
      recharge_url: rechargeUrl,
    },
  };
}

// ── Core gate ─────────────────────────────────────────────────────────────────

export type CreditGateResult =
  | { allowed: true; creditCost: number; isFreeCall: boolean }
  | { allowed: false; payload: McpPaymentRequired };

/**
 * Check whether the caller has enough credits (or free-tier allowance) to run
 * the tool.  Returns `allowed: true` with the resolved cost, or `allowed: false`
 * with the 402 payload.
 *
 * This does NOT deduct credits — call `deductToolCredits` after the tool succeeds.
 */
export async function checkMcpCredits(args: {
  userId: string;
  toolName: string;
  tier: string;
}): Promise<CreditGateResult> {
  const creditCost = getToolCreditCost(args.toolName);

  // Zero-cost tool — always allowed
  if (creditCost === 0) {
    return { allowed: true, creditCost: 0, isFreeCall: true };
  }

  // Observer free-call allowance
  if (args.tier === 'observer') {
    const used = await getObserverFreeCallsUsed(args.userId);
    if (used < MCP_OBSERVER_FREE_CALLS) {
      return { allowed: true, creditCost: 0, isFreeCall: true };
    }
    // Exhausted free allowance — fall through to credit check
  }

  const balance = await getCreditLedgerBalance(args.userId);
  if (balance >= creditCost) {
    return { allowed: true, creditCost, isFreeCall: false };
  }

  return {
    allowed: false,
    payload: build402Payload({ required: creditCost, balance }),
  };
}

// ── Deduction recovery queue ──────────────────────────────────────────────────

const MCP_DEDUCTION_RECOVERY_INTERVAL_MS = Math.max(
  10_000,
  Number(process.env.MCP_DEDUCTION_RECOVERY_INTERVAL_MS || 30_000),
);
const MCP_DEDUCTION_RETRY_BATCH_SIZE = Math.max(
  1,
  Number(process.env.MCP_DEDUCTION_RETRY_BATCH_SIZE || 25),
);
const MCP_DEDUCTION_MAX_ATTEMPTS = Math.max(
  3,
  Number(process.env.MCP_DEDUCTION_MAX_ATTEMPTS || 12),
);

let recoveryLoop: NodeJS.Timeout | null = null;
let recoveryLoopRunning = false;
let recoveryTableEnsured = false;

function isMissingRelationError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: string; message?: string };
  return e.code === '42P01' || /relation .* does not exist/i.test(String(e.message || ''));
}

async function ensureMcpDeductionRecoveryTable(): Promise<void> {
  if (recoveryTableEnsured) return;
  const pool = getPool();
  await pool.query(
    `CREATE TABLE IF NOT EXISTS mcp_credit_deduction_failures (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      tool_name VARCHAR(120) NOT NULL,
      credit_cost NUMERIC(12,2) NOT NULL,
      trace_id VARCHAR(120) NOT NULL,
      request_id VARCHAR(255) NOT NULL,
      dedupe_key CHAR(64) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'pending',
      attempts INTEGER NOT NULL DEFAULT 0,
      next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      processed_at TIMESTAMPTZ,
      last_error TEXT,
      metadata JSONB,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      CONSTRAINT chk_mcp_credit_deduction_status CHECK (status IN ('pending', 'completed', 'failed')),
      CONSTRAINT chk_mcp_credit_deduction_attempts_non_negative CHECK (attempts >= 0)
    )`,
  );
  await pool.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_mcp_credit_deduction_dedupe ON mcp_credit_deduction_failures(dedupe_key)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_mcp_credit_deduction_status_next ON mcp_credit_deduction_failures(status, next_attempt_at)`);
  await pool.query(`CREATE INDEX IF NOT EXISTS idx_mcp_credit_deduction_user_created ON mcp_credit_deduction_failures(user_id, created_at DESC)`);
  recoveryTableEnsured = true;
}

function buildDeductionDedupeKey(args: {
  userId: string;
  toolName: string;
  creditCost: number;
  requestId: string;
}): string {
  return crypto
    .createHash('sha256')
    .update(`${args.userId}|${args.toolName}|${args.creditCost}|${args.requestId}`)
    .digest('hex');
}

async function queueMcpCreditDeductionFailure(args: {
  userId: string;
  toolName: string;
  creditCost: number;
  traceId: string;
  requestId: string;
  lastError: string;
}): Promise<void> {
  await ensureMcpDeductionRecoveryTable();
  const pool = getPool();
  const dedupeKey = buildDeductionDedupeKey({
    userId: args.userId,
    toolName: args.toolName,
    creditCost: args.creditCost,
    requestId: args.requestId,
  });

  await pool.query(
    `INSERT INTO mcp_credit_deduction_failures (
       user_id,
       tool_name,
       credit_cost,
       trace_id,
       request_id,
       dedupe_key,
       status,
       attempts,
       next_attempt_at,
       last_error,
       metadata
     )
     VALUES ($1, $2, $3, $4, $5, $6, 'pending', 0, NOW(), $7, $8)
     ON CONFLICT (dedupe_key)
     DO UPDATE SET
       status = 'pending',
       next_attempt_at = NOW(),
       last_error = EXCLUDED.last_error,
       updated_at = NOW()`,
    [
      args.userId,
      args.toolName,
      args.creditCost,
      args.traceId,
      args.requestId,
      dedupeKey,
      args.lastError.slice(0, 800),
      JSON.stringify({ queued_at: new Date().toISOString() }),
    ],
  );
}

async function processMcpCreditDeductionFailures(): Promise<void> {
  if (recoveryLoopRunning) return;
  recoveryLoopRunning = true;
  try {
    await ensureMcpDeductionRecoveryTable();
  } catch (ensureErr) {
    console.warn('[mcpBilling] recovery table ensure failed:', (ensureErr as Error).message);
    recoveryLoopRunning = false;
    return;
  }

  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const pending = await client.query<{
      id: string;
      user_id: string;
      tool_name: string;
      credit_cost: string;
      trace_id: string;
      request_id: string;
      attempts: number;
    }>(
      `SELECT id, user_id, tool_name, credit_cost, trace_id, request_id, attempts
       FROM mcp_credit_deduction_failures
       WHERE status = 'pending'
         AND next_attempt_at <= NOW()
       ORDER BY created_at ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [MCP_DEDUCTION_RETRY_BATCH_SIZE],
    );

    if (!pending.rows.length) {
      await client.query('COMMIT');
      return;
    }

    for (const row of pending.rows) {
      try {
        const inserted = await appendCreditLedgerEvent({
          userId: row.user_id,
          type: 'usage',
          delta: -Number(row.credit_cost || 0),
          source: 'mcp',
          requestId: row.request_id,
          metadata: {
            tool: row.tool_name,
            trace_id: row.trace_id,
            recovered_from_queue: true,
          },
          client,
        });

        // inserted=false means request_id already charged; treat as success.
        if (inserted.inserted || !inserted.inserted) {
          await client.query(
            `UPDATE mcp_credit_deduction_failures
             SET status = 'completed',
                 processed_at = NOW(),
                 updated_at = NOW()
             WHERE id = $1`,
            [row.id],
          );
        }
      } catch (err) {
        const nextAttempts = Number(row.attempts || 0) + 1;
        const terminal = nextAttempts >= MCP_DEDUCTION_MAX_ATTEMPTS;
        const backoffMinutes = Math.min(60, Math.pow(2, Math.min(nextAttempts, 6)));
        await client.query(
          `UPDATE mcp_credit_deduction_failures
           SET attempts = $2,
               status = $3,
               next_attempt_at = NOW() + ($4::text || ' minutes')::interval,
               last_error = $5,
               updated_at = NOW()
           WHERE id = $1`,
          [
            row.id,
            nextAttempts,
            terminal ? 'failed' : 'pending',
            backoffMinutes,
            String((err as Error)?.message || err || 'unknown').slice(0, 800),
          ],
        );
      }
    }

    await client.query('COMMIT');
  } catch (err) {
    if (isMissingRelationError(err)) {
      recoveryTableEnsured = false;
      console.warn('[mcpBilling] recovery table missing; will self-heal on next loop');
    }
    await client.query('ROLLBACK').catch(() => undefined);
    console.warn('[mcpBilling] recovery processing failed:', (err as Error).message);
  } finally {
    client.release();
    recoveryLoopRunning = false;
  }
}

export function startMcpCreditDeductionRecoveryLoop(): void {
  if (recoveryLoop) return;
  recoveryLoop = setInterval(() => {
    processMcpCreditDeductionFailures().catch(() => undefined);
  }, MCP_DEDUCTION_RECOVERY_INTERVAL_MS);
  processMcpCreditDeductionFailures().catch(() => undefined);
}

export function stopMcpCreditDeductionRecoveryLoop(): void {
  if (!recoveryLoop) return;
  clearInterval(recoveryLoop);
  recoveryLoop = null;
}

// ── Deduction ─────────────────────────────────────────────────────────────────

/**
 * Deduct tool-call credits from the ledger AFTER a successful execution.
 * Non-blocking on failure — logs error but does not throw.
 *
 * @returns balance remaining after deduction, or null on error.
 */
export async function deductToolCredits(args: {
  userId: string;
  toolName: string;
  creditCost: number;
  traceId: string;
  requestId?: string;
  source?: 'mcp' | 'webmcp';
}): Promise<number | null> {
  if (args.creditCost <= 0) return null;

  const requestId = args.requestId || args.traceId;

  try {
    const inserted = await appendCreditLedgerEvent({
        userId: args.userId,
        type: 'usage',
        delta: -args.creditCost,
        source: args.source || 'mcp',
        requestId,
        metadata: {
        tool: args.toolName,
        trace_id: args.traceId,
      },
    });

    // request_id uniqueness guarantees idempotency. If already charged, this is still success.
    if (!inserted.inserted) {
      return await getCreditLedgerBalance(args.userId);
    }

    const remaining = await getCreditLedgerBalance(args.userId);
    return remaining;
  } catch (err) {
    const message = String((err as Error)?.message || err || 'unknown');
    console.error('[mcpBilling] deductToolCredits failed, queuing recovery:', message);
    try {
      await queueMcpCreditDeductionFailure({
        userId: args.userId,
        toolName: args.toolName,
        creditCost: args.creditCost,
        traceId: args.traceId,
        requestId,
        lastError: message,
      });
    } catch (queueErr) {
      console.error('[mcpBilling] queueMcpCreditDeductionFailure failed:', (queueErr as Error).message);
    }
    return null;
  }
}

// ── Credit balance summary (for get_usage tool) ───────────────────────────────

export interface McpCreditSummary {
  credit_balance: number;
  observer_free_calls_used: number | null;
  observer_free_calls_limit: number | null;
}

export interface McpDeductionRecoverySnapshot {
  pending: number;
  failed: number;
  retried: number;
  completed: number;
  total: number;
  max_attempts: number;
  last_updated_at: string | null;
}

export async function getMcpDeductionRecoverySnapshot(): Promise<McpDeductionRecoverySnapshot> {
  await ensureMcpDeductionRecoveryTable();
  const pool = getPool();
  const { rows } = await pool.query<{
    pending: string;
    failed: string;
    retried: string;
    completed: string;
    total: string;
    max_attempts: string;
    last_updated_at: string | null;
  }>(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
       COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
       COUNT(*) FILTER (WHERE attempts > 0)::int AS retried,
       COUNT(*) FILTER (WHERE status = 'completed')::int AS completed,
       COUNT(*)::int AS total,
       COALESCE(MAX(attempts), 0)::int AS max_attempts,
       MAX(updated_at) AS last_updated_at
     FROM mcp_credit_deduction_failures`,
  );

  const row = rows[0] || {};
  return {
    pending: Number(row.pending || 0),
    failed: Number(row.failed || 0),
    retried: Number(row.retried || 0),
    completed: Number(row.completed || 0),
    total: Number(row.total || 0),
    max_attempts: Number(row.max_attempts || 0),
    last_updated_at: row.last_updated_at || null,
  };
}

export async function getMcpCreditSummary(userId: string, tier: string): Promise<McpCreditSummary> {
  const balance = await getCreditLedgerBalance(userId);
  const isObserver = tier === 'observer';

  return {
    credit_balance: balance,
    observer_free_calls_used: isObserver ? await getObserverFreeCallsUsed(userId) : null,
    observer_free_calls_limit: isObserver ? MCP_OBSERVER_FREE_CALLS : null,
  };
}
