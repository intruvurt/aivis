/**
 * Agent Metering Gate
 *
 * Per-action credit computation and deduction for AI agent API access.
 * Agents authenticated via bearer token are subject to per-use credit costs
 * in addition to their tier's monthly scan allotment.
 *
 * Credit costs are deterministic per action class. The pricing table is
 * authoritative here and is served at GET /api/agent/pricing.
 *
 * Flow:
 *   1. Extract bearer token → resolve user + tier
 *   2. Check credit balance in usage_daily (agent_credits column)
 *   3. If insufficient credits → 402 with pricing table in response
 *   4. If sufficient → deduct credits, continue to handler
 *   5. Write usage record to agent_usage table
 */

import type { Request, Response, NextFunction } from "express";
import { createHash } from "crypto";
import { executeTransaction, getPool } from "../services/postgresql.js";
import {
  getCreditLedgerBalance,
  appendCreditLedgerEvent,
  withCreditDecisionLock,
} from "../services/creditLedger.js";

// ─────────────────────────────────────────────────────────────────────────────
// Canonical agent action credit costs
// These are the authoritative values served at GET /api/agent/pricing.
// Do not define agent credit costs anywhere else.
// ─────────────────────────────────────────────────────────────────────────────

export interface AgentActionPrice {
  /** Human-readable action label */
  label: string;
  /** Credits deducted per invocation */
  credits: number;
  /** USD equivalent at the standard credit rate ($0.01/credit) */
  usd_equivalent: string;
  /** Minimum canonical tier required to invoke this action via agent API */
  min_tier: "observer" | "starter" | "alignment" | "signal";
  /** Whether this action is also available via x402 micropayment */
  x402_payable: boolean;
}

export const AGENT_ACTION_PRICING: Readonly<Record<string, AgentActionPrice>> = {
  audit_trigger: {
    label: "Trigger visibility audit",
    credits: 5,
    usd_equivalent: "$0.05",
    min_tier: "starter",
    x402_payable: true,
  },
  audit_retrieve: {
    label: "Retrieve audit result",
    credits: 1,
    usd_equivalent: "$0.01",
    min_tier: "observer",
    x402_payable: false,
  },
  citation_test: {
    label: "Run citation test (single engine)",
    credits: 3,
    usd_equivalent: "$0.03",
    min_tier: "alignment",
    x402_payable: true,
  },
  cite_ledger_query: {
    label: "Query CITE LEDGER evidence record",
    credits: 1,
    usd_equivalent: "$0.01",
    min_tier: "signal",
    x402_payable: false,
  },
  competitor_comparison: {
    label: "Run competitor comparison (up to 5 entities)",
    credits: 5,
    usd_equivalent: "$0.05",
    min_tier: "alignment",
    x402_payable: true,
  },
  mention_scan: {
    label: "Scan brand mentions (all 19 sources)",
    credits: 2,
    usd_equivalent: "$0.02",
    min_tier: "alignment",
    x402_payable: false,
  },
  analytics_retrieve: {
    label: "Retrieve analytics / score history",
    credits: 1,
    usd_equivalent: "$0.01",
    min_tier: "starter",
    x402_payable: false,
  },
  schema_generate: {
    label: "Generate entity schema (JSON-LD output)",
    credits: 2,
    usd_equivalent: "$0.02",
    min_tier: "starter",
    x402_payable: false,
  },
  reverse_engineer: {
    label: "Reverse-engineer AI answer for entity signals",
    credits: 4,
    usd_equivalent: "$0.04",
    min_tier: "signal",
    x402_payable: true,
  },
} as const;

/** Credit rate in USD, used for display only, not for billing logic */
export const AGENT_CREDIT_RATE_USD = 0.01;

export interface AgentSuitePlan {
  key: "starter" | "builder" | "pro";
  name: string;
  monthly_usd: number;
  monthly_credits: number;
  tools_access: number;
  best_for: string;
  stripe_price_env: string;
  stripe_price_id: string | null;
}

/**
 * External agent monetization rails.
 * Utility pricing remains action-based (AGENT_ACTION_PRICING), while these plans
 * define suite access + monthly credit budgets for SaaS-style packaging.
 */
export const AGENT_SUITE_PLANS: Readonly<AgentSuitePlan[]> = [
  {
    key: "starter",
    name: "Starter",
    monthly_usd: 29,
    monthly_credits: 500,
    tools_access: 5,
    best_for: "Testing agents",
    stripe_price_env: "MCP_AGENT_TOOL_500",
    stripe_price_id: String(process.env.MCP_AGENT_TOOL_500 || "").trim() || null,
  },
  {
    key: "builder",
    name: "Builder",
    monthly_usd: 79,
    monthly_credits: 2000,
    tools_access: 15,
    best_for: "Active dev",
    stripe_price_env: "MCP_AGENT_TOOL_2000",
    stripe_price_id: String(process.env.MCP_AGENT_TOOL_2000 || "").trim() || null,
  },
  {
    key: "pro",
    name: "Pro",
    monthly_usd: 199,
    monthly_credits: 8000,
    tools_access: 20,
    best_for: "Production agents",
    stripe_price_env: "MCP_AGENT_TOOL_8000",
    stripe_price_id: String(process.env.MCP_AGENT_TOOL_8000 || "").trim() || null,
  },
];

// ─────────────────────────────────────────────────────────────────────────────
// Middleware factory
// Usage: router.post('/analyze', agentMeteringGate('audit_trigger'), handler)
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Resolve userId from either x-aivis-agent-key header or A2A Bearer token.
 * Returns null if neither credential is present (caller should fall through to
 * standard session auth).
 */
async function resolveAgentUserId(req: Request): Promise<{ userId: string; credentialType: "api_key" | "a2a_bearer" } | null> {
  const agentKeyHeader = req.headers["x-aivis-agent-key"];
  if (agentKeyHeader) {
    const agentKey = Array.isArray(agentKeyHeader) ? agentKeyHeader[0] : agentKeyHeader;
    if (!agentKey?.trim()) return null;
    const { rows } = await getPool().query(
      `SELECT user_id, is_active FROM agent_api_keys WHERE key_hash = $1 LIMIT 1`,
      [hashAgentKey(agentKey)],
    );
    const row = rows[0];
    if (!row || row.is_active === false) {
      const err = new Error("AGENT_KEY_INVALID");
      (err as any).code = "AGENT_KEY_INVALID";
      throw err;
    }
    return { userId: String(row.user_id), credentialType: "api_key" };
  }

  const authHeader = req.headers["authorization"];
  if (authHeader?.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (!token) return null;
    const { rows } = await getPool().query(
      `SELECT u.id AS user_id, at.expires_at, at.revoked_at
       FROM agent_tokens at
       JOIN agent_identities ai ON ai.agent_id = at.agent_id
       JOIN users u ON u.email = ai.email
       WHERE at.token_hash = $1
       LIMIT 1`,
      [createHash("sha256").update(token).digest("hex")],
    );
    const row = rows[0];
    if (!row) {
      const err = new Error("AGENT_KEY_INVALID");
      (err as any).code = "AGENT_KEY_INVALID";
      throw err;
    }
    if (row.revoked_at || (row.expires_at && new Date(row.expires_at) < new Date())) {
      const err = new Error("AGENT_KEY_INVALID");
      (err as any).code = "AGENT_KEY_INVALID";
      throw err;
    }
    return { userId: String(row.user_id), credentialType: "a2a_bearer" };
  }

  return null;
}

export function agentMeteringGate(actionKey: keyof typeof AGENT_ACTION_PRICING) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const action = AGENT_ACTION_PRICING[actionKey];
    if (!action) {
      res.status(500).json({ error: "Unknown agent action" });
      return;
    }

    let resolved: { userId: string; credentialType: "api_key" | "a2a_bearer" } | null;
    try {
      resolved = await resolveAgentUserId(req);
    } catch (err) {
      if ((err as any)?.code === "AGENT_KEY_INVALID") {
        res.status(401).json({ error: "Agent credential invalid or inactive" });
        return;
      }
      console.error("[agentMeteringGate] credential resolution error:", err);
      res.status(500).json({ error: "Agent authentication failed" });
      return;
    }

    if (!resolved) {
      // No agent credential — pass through to standard session auth.
      next();
      return;
    }

    const { userId, credentialType } = resolved;

    // Idempotency key for this request (caller-supplied or generated from body hash)
    const requestId = String(
      req.headers["x-request-id"] ||
      req.headers["idempotency-key"] ||
      `agent:${actionKey}:${userId}:${Date.now()}`
    ).slice(0, 128);

    try {
      const { newBalance, creditsBeforeDeduction } = await withCreditDecisionLock(userId, requestId, async () => {
        const balance = await getCreditLedgerBalance(userId);
        if (balance < action.credits) {
          const err = new Error("AGENT_CREDITS_INSUFFICIENT");
          (err as any).code = "AGENT_CREDITS_INSUFFICIENT";
          (err as any).creditsRemaining = balance;
          throw err;
        }
        await appendCreditLedgerEvent({
          userId,
          type: "usage",
          delta: -action.credits,
          source: "api",
          requestId,
          metadata: { actionKey, credentialType, label: action.label },
        });
        const newBalance = balance - action.credits;
        return { newBalance, creditsBeforeDeduction: balance };
      });

      (req as Request & { agentContext?: unknown }).agentContext = {
        userId,
        actionKey,
        credentialType,
        creditsDeducted: action.credits,
        creditsRemaining: newBalance,
        creditsBeforeDeduction,
      };

      next();
    } catch (err) {
      const code = (err as any)?.code;
      if (code === "AGENT_CREDITS_INSUFFICIENT") {
        const creditsRemaining = Number((err as any)?.creditsRemaining ?? 0);
        res.status(402).json({
          error: "Insufficient agent credits",
          action: actionKey,
          required_credits: action.credits,
          available_credits: creditsRemaining,
          pricing_table: "https://api.aivis.biz/api/agent/pricing",
          payment_url: "https://api.aivis.biz/api/agent/credits/checkout",
          x402_compatible: true,
          message: `Action '${action.label}' costs ${action.credits} credits. Balance: ${creditsRemaining}. Purchase credits at /api/agent/credits/checkout.`,
        });
        return;
      }
      console.error("[agentMeteringGate] Error:", err);
      res.status(500).json({ error: "Agent metering check failed" });
    }
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Helper: hash an agent key before DB comparison.
// Agent keys are stored hashed, never in plaintext.
// ─────────────────────────────────────────────────────────────────────────────

function hashAgentKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}
