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
import { createClient } from "@supabase/supabase-js";

let supabaseAdminClient: any = null;

function getSupabaseAdminClient(): any {
  if (supabaseAdminClient) return supabaseAdminClient;

  const supabaseUrl = process.env.SUPABASE_URL || "";
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY || "";

  if (!supabaseUrl || !supabaseKey) {
    throw new Error(
      "SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_KEY) are required for agent metering",
    );
  }

  supabaseAdminClient = createClient(supabaseUrl, supabaseKey);
  return supabaseAdminClient;
}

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

/** Credit rate in USD — used for display only, not for billing logic */
export const AGENT_CREDIT_RATE_USD = 0.01;

// ─────────────────────────────────────────────────────────────────────────────
// Middleware factory
// Usage: router.post('/analyze', agentMeteringGate('audit_trigger'), handler)
// ─────────────────────────────────────────────────────────────────────────────

export function agentMeteringGate(actionKey: keyof typeof AGENT_ACTION_PRICING) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    // Only apply metering to requests that carry an agent API key header.
    // Standard browser sessions authenticated via cookie are not metered here —
    // they go through the existing usageGate / incrementUsage middleware chain.
    const agentKeyHeader = req.headers["x-aivis-agent-key"];
    if (!agentKeyHeader) {
      // Not an agent API key request — pass through to standard auth middleware.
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
      const supabaseAdmin = getSupabaseAdminClient();

      // Resolve user from agent API key
      const { data: keyRow, error: keyErr } = await supabaseAdmin
        .from("agent_api_keys")
        .select("user_id, is_active, tier_override")
        .eq("key_hash", hashAgentKey(agentKey))
        .single();

      if (keyErr || !keyRow || !keyRow.is_active) {
        res.status(401).json({ error: "Agent API key invalid or inactive" });
        return;
      }

      const userId: string = keyRow.user_id;
      const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD

      // Read current credit balance
      const { data: usageRow } = await supabaseAdmin
        .from("agent_usage")
        .select("credits_remaining")
        .eq("user_id", userId)
        .eq("date", today)
        .single();

      const creditsRemaining: number = usageRow?.credits_remaining ?? 0;

      if (creditsRemaining < action.credits) {
        // Insufficient credits — return 402 with pricing context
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

      // Deduct credits — upsert to handle first-time usage today
      const newBalance = creditsRemaining - action.credits;
      await supabaseAdmin
        .from("agent_usage")
        .upsert(
          {
            user_id: userId,
            date: today,
            credits_remaining: newBalance,
          },
          { onConflict: "user_id,date" }
        );

      // Attach agent context to request for downstream handlers
      (req as Request & { agentContext?: unknown }).agentContext = {
        userId,
        actionKey,
        creditsDeducted: action.credits,
        creditsRemaining: newBalance,
      };

      next();
    } catch (err) {
      console.error("[agentMeteringGate] Error:", err);
      res.status(500).json({ error: "Agent metering check failed" });
    }
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Helper: hash an agent key before DB comparison.
// Agent keys are stored hashed — never in plaintext.
// ─────────────────────────────────────────────────────────────────────────────

import { createHash } from "crypto";

function hashAgentKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}
