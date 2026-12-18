import { executeTransaction } from "./postgresql.js";
import {
  appendCreditLedgerEvent,
  getCreditLedgerBalance,
} from "./creditLedger.js";

/**
 * How a queued audit was paid for. Carried on the queue job so a final failure
 * can give back exactly what was taken (owner rule, 18 Dec: failed audits are
 * refunded).
 */
export interface AuditCharge {
  via: "monthly" | "pack_credit";
  /** UTC month the monthly audit was counted in, YYYY-MM. */
  month: string;
}

export function currentChargeMonth(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

export function auditChargeFor(
  viaPackCredits: boolean,
  now = new Date(),
): AuditCharge {
  return {
    via: viaPackCredits ? "pack_credit" : "monthly",
    month: currentChargeMonth(now),
  };
}

const REFUND_TABLE = `
CREATE TABLE IF NOT EXISTS audit_charge_refunds (
  audit_id TEXT PRIMARY KEY,
  user_id UUID NOT NULL,
  via TEXT NOT NULL,
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);`;

let tableReady = false;

/**
 * Returns the audit (monthly allowance) or pack credit that a failed audit
 * used. Runs at most once per audit id, so retries and duplicate failure
 * events never refund twice. Returns true when something was refunded.
 */
export async function refundFailedAuditCharge(args: {
  auditId: string;
  userId: string;
  charge: AuditCharge | null | undefined;
  reason?: string;
}): Promise<boolean> {
  const { auditId, userId, charge } = args;
  if (!charge || !auditId || !userId) return false;
  if (charge.via !== "monthly" && charge.via !== "pack_credit") return false;

  if (!tableReady) {
    await executeTransaction(async (client: any) => client.query(REFUND_TABLE));
    tableReady = true;
  }

  return executeTransaction(async (client: any) => {
    const claimed = await client.query(
      `INSERT INTO audit_charge_refunds (audit_id, user_id, via, reason)
       VALUES ($1, $2, $3, $4) ON CONFLICT (audit_id) DO NOTHING RETURNING audit_id`,
      [
        auditId,
        userId,
        charge.via,
        String(args.reason || "").slice(0, 300) || null,
      ],
    );
    if (!claimed.rows.length) return false;

    if (charge.via === "monthly") {
      // Take one off the latest day in that month that still counts audits.
      const monthStart = `${charge.month}-01`;
      await client.query(
        `UPDATE usage_daily SET requests = requests - 1
          WHERE (user_id, date) = (
            SELECT user_id, date FROM usage_daily
             WHERE user_id = $1 AND requests > 0
               AND date >= $2::date AND date < ($2::date + INTERVAL '1 month')
             ORDER BY date DESC LIMIT 1)`,
        [userId, monthStart],
      );
      return true;
    }

    await client.query(
      `INSERT INTO scan_pack_credits (user_id, credits_remaining, updated_at)
       VALUES ($1, 1, NOW())
       ON CONFLICT (user_id) DO UPDATE
         SET credits_remaining = ROUND((scan_pack_credits.credits_remaining + 1)::numeric, 2),
             updated_at = NOW()`,
      [userId],
    );
    await appendCreditLedgerEvent({
      userId,
      type: "refund",
      delta: 1,
      source: "system",
      requestId: `audit-refund:${auditId}`,
      metadata: { auditId, reason: "audit_failed_refund" },
      client,
    });
    const balanceAfter = await getCreditLedgerBalance(userId, client);
    await client.query(
      `INSERT INTO credit_usage_ledger (user_id, delta_credits, balance_after, reason, metadata)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        userId,
        1,
        balanceAfter,
        "audit_failed_refund",
        JSON.stringify({ auditId }),
      ],
    );
    return true;
  });
}
