/**
 * Billing rules for SYNTHETIC (deterministic fallback) audits.
 *
 * When every AI provider fails and /api/analyze falls back to the
 * deterministic scorer, the result is stamped provenance:'SYNTHETIC'. The
 * billing contract (Phase 13 G4 / Phase 14 P0.4–P0.5) says such a result must
 * not cost the user anything:
 *
 *   - pack / referral credits are never consumed for it, and
 *   - any monthly scan the request already metered is given back
 *     (usage_daily decrement and/or usage ledger reservation release).
 *
 * The response carries an explicit `billing` block so the client can show
 * "Not billed" next to the "Deterministic Fallback" label.
 */
import { executeTransaction } from './postgresql.js';
import { releaseUsage } from './usageLedger.js';

export const SYNTHETIC_FALLBACK_BILLING_REASON =
  'AI providers unavailable; deterministic fallback results are not billed';

export const SYNTHETIC_FALLBACK_FUNDING_SOURCE = 'not_billed_synthetic_fallback' as const;

export interface SyntheticAuditBilling {
  charged: false;
  credits_charged: 0;
  funding_source: typeof SYNTHETIC_FALLBACK_FUNDING_SOURCE;
  reason: string;
  monthly_scans_refunded: number;
  usage_reservation_released: boolean;
  refund_errors?: string[];
}

export interface RefundSyntheticAuditUsageOptions {
  userId: string | null | undefined;
  requestId: string;
  /** How many usage_daily rows this request incremented before falling back. */
  dailyIncrements: number;
  /** Usage ledger reservation created by incrementUsage, if any. */
  reservationId?: string | null;
  deps?: {
    executeTransaction?: typeof executeTransaction;
    releaseUsage?: typeof releaseUsage;
  };
}

/**
 * Give back any monthly scan usage that a request metered before it fell back
 * to a synthetic result. Never throws: a refund failure is logged and reported
 * in `refund_errors`, and the user is still not charged pack credits.
 */
export async function refundSyntheticAuditUsage(
  opts: RefundSyntheticAuditUsageOptions,
): Promise<SyntheticAuditBilling> {
  const runTx = opts.deps?.executeTransaction ?? executeTransaction;
  const release = opts.deps?.releaseUsage ?? releaseUsage;
  const errors: string[] = [];

  let monthlyScansRefunded = 0;
  const increments = Math.max(0, Math.floor(Number(opts.dailyIncrements) || 0));
  if (opts.userId && increments > 0) {
    try {
      await runTx(async (client: any) => {
        await client.query(
          `UPDATE usage_daily
             SET requests = GREATEST(requests - $2, 0)
           WHERE user_id = $1 AND date = CURRENT_DATE`,
          [opts.userId, increments],
        );
      });
      monthlyScansRefunded = increments;
    } catch (err: any) {
      const message = err?.message || String(err);
      errors.push(`usage_daily refund failed: ${message}`);
      console.error(`[${opts.requestId}] Synthetic fallback usage refund failed:`, message);
    }
  }

  let reservationReleased = false;
  if (opts.reservationId) {
    try {
      const released = await release(opts.reservationId, {
        reason: 'synthetic_fallback_not_billed',
      });
      reservationReleased = Boolean(released);
    } catch (err: any) {
      const message = err?.message || String(err);
      errors.push(`usage reservation release failed: ${message}`);
      console.error(`[${opts.requestId}] Synthetic fallback reservation release failed:`, message);
    }
  }

  return {
    charged: false,
    credits_charged: 0,
    funding_source: SYNTHETIC_FALLBACK_FUNDING_SOURCE,
    reason: SYNTHETIC_FALLBACK_BILLING_REASON,
    monthly_scans_refunded: monthlyScansRefunded,
    usage_reservation_released: reservationReleased,
    ...(errors.length ? { refund_errors: errors } : {}),
  };
}
