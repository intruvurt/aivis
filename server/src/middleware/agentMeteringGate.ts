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
import { executeTransaction } from "../services/postgresql.js";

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
    min_tier: "signal",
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

/** Credit rate in USD , used for display only, not for billing logic */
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

export function agentMeteringGate(actionKey: keyof typeof AGENT_ACTION_PRICING) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    // Only apply metering to requests that carry an agent API key header.
    // Standard browser sessions authenticated via cookie are not metered here ,
    // they go through the existing usageGate / incrementUsage middleware chain.
    const agentKeyHeader = req.headers["x-aivis-agent-key"];
    if (!agentKeyHeader) {
      // Not an agent API key request , pass through to standard auth middleware.
      next();
      return;
    }

    const agentKey = Array.isArray(agentKeyHeader) ? agentKeyHeader[0] : agentKeyHeader;
    if (!agentKey || agentKey.trim().length === 0) {
      res.status(401).json({ error: "Invalid agent API key" });
      return;
    }

    const action = AGENT_ACTION_PRICING[actionKey];
    if (!action) {
      res.status(500).json({ error: "Unknown agent action" });
      return;
    }

    try {
      const { userId, newBalance, creditsBeforeDeduction } = await executeTransaction(async (client: any) => {
        const { rows: keyRows } = await client.query(
          `SELECT user_id, is_active
           FROM agent_api_keys
           WHERE key_hash = $1
           LIMIT 1`,
          [hashAgentKey(agentKey)],
        );

        const keyRow = keyRows[0];
        if (!keyRow || keyRow.is_active === false) {
          const err = new Error("AGENT_KEY_INVALID");
          (err as any).code = "AGENT_KEY_INVALID";
          throw err;
        }

        const userId = String(keyRow.user_id);

        await client.query(
          `INSERT INTO agent_usage (user_id, date, credits_remaining)
           VALUES ($1, CURRENT_DATE, 0)
           ON CONFLICT (user_id, date) DO NOTHING`,
          [userId],
        );

        const { rows: beforeRows } = await client.query(
          `SELECT credits_remaining
           FROM agent_usage
           WHERE user_id = $1 AND date = CURRENT_DATE
           LIMIT 1`,
          [userId],
        );

        const creditsBeforeDeduction = Number(beforeRows[0]?.credits_remaining ?? 0);
        if (creditsBeforeDeduction < action.credits) {
          const err = new Error("AGENT_CREDITS_INSUFFICIENT");
          (err as any).code = "AGENT_CREDITS_INSUFFICIENT";
          (err as any).creditsRemaining = creditsBeforeDeduction;
          throw err;
        }

        const { rows: updateRows } = await client.query(
          `UPDATE agent_usage
           SET credits_remaining = credits_remaining - $2
           WHERE user_id = $1
             AND date = CURRENT_DATE
             AND credits_remaining >= $2
           RETURNING credits_remaining`,
          [userId, action.credits],
        );

        if (!updateRows.length) {
          const err = new Error("AGENT_CREDITS_RACE_LOST");
          (err as any).code = "AGENT_CREDITS_RACE_LOST";
          throw err;
        }

        return {
          userId,
          newBalance: Number(updateRows[0].credits_remaining),
          creditsBeforeDeduction,
        };
      });

      // Attach agent context to request for downstream handlers
      (req as Request & { agentContext?: unknown }).agentContext = {
        userId,
        actionKey,
        creditsDeducted: action.credits,
        creditsRemaining: newBalance,
        creditsBeforeDeduction,
      };

      next();
    } catch (err) {
      const code = (err as any)?.code;
      if (code === "AGENT_KEY_INVALID") {
        res.status(401).json({ error: "Agent API key invalid or inactive" });
        return;
      }
      if (code === "AGENT_CREDITS_INSUFFICIENT" || code === "AGENT_CREDITS_RACE_LOST") {
        const creditsRemaining = Number((err as any)?.creditsRemaining ?? 0);
        res.status(402).json({
          error: "Insufficient agent credits",
          action: actionKey,
          required_credits: action.credits,
          available_credits: creditsRemaining,
          pricing_table: "https://aivis.biz/api/agent/pricing",
          top_up_url: "https://aivis.biz/pricing",
          message: `This action (${action.label}) costs ${action.credits} credits. You have ${creditsRemaining}. Top up at https://aivis.biz/pricing or see /api/agent/pricing for the full pricing table.`,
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
// Agent keys are stored hashed , never in plaintext.
// ─────────────────────────────────────────────────────────────────────────────

function hashAgentKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}
