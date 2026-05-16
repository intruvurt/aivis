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
  run_citation_test: 3,
  validate_queries_evidence: 2,
  run_page_validation: 1,
  list_audits: 0,
  get_audit: 0,
  get_analytics: 0,
  get_evidence: 0,
  get_usage: 0,
  list_competitors: 0,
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
}): Promise<number | null> {
  if (args.creditCost <= 0) return null;

  try {
    await appendCreditLedgerEvent({
      userId: args.userId,
      type: 'usage',
      delta: -args.creditCost,
      source: 'mcp',
      requestId: args.requestId || args.traceId,
      metadata: {
        tool: args.toolName,
        trace_id: args.traceId,
      },
    });

    const remaining = await getCreditLedgerBalance(args.userId);
    return remaining;
  } catch (err) {
    console.error('[mcpBilling] deductToolCredits failed (non-fatal):', (err as Error).message);
    return null;
  }
}

// ── Credit balance summary (for get_usage tool) ───────────────────────────────

export interface McpCreditSummary {
  credit_balance: number;
  observer_free_calls_used: number | null;
  observer_free_calls_limit: number | null;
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
