/**
 * Billing reconciliation — monetization-leakage detection (spec §4).
 *
 * AiVIS bills flat-rate subscriptions (not token-metered), so the reconciliation
 * is entitlement ↔ payment rather than usage-tokens ↔ invoice-lines:
 *
 *   - entitled_no_payment : real workspace member on a recurring paid tier (starter/alignment/
 *     signal/agency) with NO active Stripe subscription or active platform trial → revenue leakage.
 *   - paying_no_entitlement: active subscription but user.tier downgraded to
 *     observer → under-delivery / state drift.
 *
 * One-time ScoreFix (credit-based) is excluded — it has no recurring subscription.
 * Runs on a 6-hour poll (the spec's fallback cadence). Threshold severities follow
 * the spec: warning >0.5%, high >1%, critical >2%.
 */
import { getPool, dbConfigured } from './postgresql.js';
import { getAllowlistedElevatedEmails } from './entitlementGuard.js';

const RECURRING_PAID_TIERS = ['starter', 'alignment', 'signal', 'agency'];

export interface BillingReconciliationReport {
  generatedAt: string;
  totalRecurringPaidUsers: number;
  entitledNoPayment: number;   // paid tier with a Stripe footprint but no active billing — REAL leakage
  payingNoEntitlement: number; // active subscription, observer tier
  manualGrants: number;        // paid tier, no Stripe footprint ever — intentional comp/founder, NOT leakage
  gapCount: number;
  gapPercent: number;          // 0..100, computed over billable users only (excludes manualGrants)
  severity: 'ok' | 'warning' | 'high' | 'critical';
  sampleEntitledNoPayment: Array<{ user_id: string; tier: string }>;
}

function severityFor(gapPercent: number): BillingReconciliationReport['severity'] {
  if (gapPercent > 2) return 'critical';
  if (gapPercent > 1) return 'high';
  if (gapPercent > 0.5) return 'warning';
  return 'ok';
}

export async function reconcileEntitlementBilling(): Promise<BillingReconciliationReport> {
  const empty: BillingReconciliationReport = {
    generatedAt: new Date().toISOString(),
    totalRecurringPaidUsers: 0,
    entitledNoPayment: 0,
    payingNoEntitlement: 0,
    manualGrants: 0,
    gapCount: 0,
    gapPercent: 0,
    severity: 'ok',
    sampleEntitledNoPayment: [],
  };
  if (!dbConfigured) return empty;

  try {
    const pool = getPool();
    const elevatedAllowlistEmails = Array.from(getAllowlistedElevatedEmails());

    // Entitled (recurring paid tier) but no active/trialing subscription with a
    // live period. The active billing set intentionally includes both the
    // canonical subscriptions table and the payment lifecycle table because
    // checkout.session.completed can be the first authoritative Stripe event we
    // receive. Active platform trials are also excluded: they are temporary
    // entitlements, not monetization leakage.
    const entitledNoPaymentRes = await pool.query(
      `WITH active_billing AS (
          SELECT s.user_id
            FROM subscriptions s
           WHERE s.status IN ('active', 'trialing', 'past_due')
             AND (s.current_period_end IS NULL OR s.current_period_end > NOW())
          UNION
          SELECT p.user_id
            FROM payments p
           WHERE p.stripe_subscription_id IS NOT NULL
             AND COALESCE(p.subscription_status, p.status) IN ('active', 'trialing', 'past_due', 'completed')
             AND (p.current_period_end IS NULL OR p.current_period_end > NOW())
          UNION
          SELECT u_sub.id AS user_id
            FROM users u_sub
           WHERE NULLIF(BTRIM(u_sub.stripe_subscription_id), '') IS NOT NULL
             AND NOT EXISTS (
               SELECT 1 FROM subscriptions s_terminal
                WHERE s_terminal.stripe_subscription_id = u_sub.stripe_subscription_id
                  AND s_terminal.status IN ('canceled', 'cancelled', 'unpaid', 'incomplete_expired')
             )
             AND NOT EXISTS (
               SELECT 1 FROM payments p_terminal
                WHERE p_terminal.stripe_subscription_id = u_sub.stripe_subscription_id
                  AND COALESCE(p_terminal.subscription_status, p_terminal.status) IN ('canceled', 'cancelled', 'failed', 'unpaid', 'incomplete_expired')
             )
        )
        SELECT u.id::text AS user_id, u.tier
          FROM users u
         WHERE u.tier = ANY($1)
           AND COALESCE(u.is_test, FALSE) = FALSE
           AND NOT (LOWER(COALESCE(u.email, '')) = ANY($2::text[]))
           AND NOT (u.trial_ends_at IS NOT NULL AND u.trial_ends_at > NOW())
           AND NOT EXISTS (SELECT 1 FROM active_billing b WHERE b.user_id = u.id)
           -- Real leakage only: the account must have SOME Stripe footprint (a
           -- customer/subscription id, or any payments/subscriptions row — even
           -- terminal). Paid-tier accounts with zero Stripe footprint are
           -- intentional comps/manual grants, counted separately, not leakage.
           AND (
             NULLIF(BTRIM(u.stripe_customer_id), '') IS NOT NULL
             OR NULLIF(BTRIM(u.stripe_subscription_id), '') IS NOT NULL
             OR EXISTS (SELECT 1 FROM payments p2 WHERE p2.user_id = u.id)
             OR EXISTS (SELECT 1 FROM subscriptions s2 WHERE s2.user_id = u.id)
           )`,
      [RECURRING_PAID_TIERS, elevatedAllowlistEmails],
    );

    // Manual grants / comps: paid tier, not test/allowlisted/trialing, with NO
    // active billing AND no Stripe footprint at all. Informational, never leakage.
    const manualGrantsRes = await pool.query(
      `SELECT COUNT(*)::int AS c
         FROM users u
        WHERE u.tier = ANY($1)
          AND COALESCE(u.is_test, FALSE) = FALSE
          AND NOT (LOWER(COALESCE(u.email, '')) = ANY($2::text[]))
          AND NOT (u.trial_ends_at IS NOT NULL AND u.trial_ends_at > NOW())
          AND NULLIF(BTRIM(u.stripe_customer_id), '') IS NULL
          AND NULLIF(BTRIM(u.stripe_subscription_id), '') IS NULL
          AND NOT EXISTS (SELECT 1 FROM payments p2 WHERE p2.user_id = u.id)
          AND NOT EXISTS (SELECT 1 FROM subscriptions s2 WHERE s2.user_id = u.id)`,
      [RECURRING_PAID_TIERS, elevatedAllowlistEmails],
    );

    // Paying (active subscription) but entitlement downgraded to observer.
    const payingNoEntitlementRes = await pool.query(
      `WITH active_billing AS (
          SELECT s.user_id
            FROM subscriptions s
           WHERE s.status IN ('active', 'trialing')
             AND (s.current_period_end IS NULL OR s.current_period_end > NOW())
          UNION
          SELECT p.user_id
            FROM payments p
           WHERE p.stripe_subscription_id IS NOT NULL
             AND COALESCE(p.subscription_status, p.status) IN ('active', 'trialing', 'completed')
             AND (p.current_period_end IS NULL OR p.current_period_end > NOW())
          UNION
          SELECT u_sub.id AS user_id
            FROM users u_sub
           WHERE NULLIF(BTRIM(u_sub.stripe_subscription_id), '') IS NOT NULL
             AND NOT EXISTS (
               SELECT 1 FROM subscriptions s_terminal
                WHERE s_terminal.stripe_subscription_id = u_sub.stripe_subscription_id
                  AND s_terminal.status IN ('canceled', 'cancelled', 'unpaid', 'incomplete_expired')
             )
             AND NOT EXISTS (
               SELECT 1 FROM payments p_terminal
                WHERE p_terminal.stripe_subscription_id = u_sub.stripe_subscription_id
                  AND COALESCE(p_terminal.subscription_status, p_terminal.status) IN ('canceled', 'cancelled', 'failed', 'unpaid', 'incomplete_expired')
             )
        )
        SELECT COUNT(DISTINCT b.user_id)::int AS c
          FROM active_billing b
          JOIN users u ON u.id = b.user_id
         WHERE u.tier = 'observer'
           AND COALESCE(u.is_test, FALSE) = FALSE
           AND NOT (LOWER(COALESCE(u.email, '')) = ANY($1::text[]))`,
      [elevatedAllowlistEmails],
    );

    const totalRes = await pool.query(
      `SELECT COUNT(*)::int AS c
         FROM users
        WHERE tier = ANY($1)
          AND COALESCE(is_test, FALSE) = FALSE
          AND NOT (LOWER(COALESCE(email, '')) = ANY($2::text[]))
          AND NOT (trial_ends_at IS NOT NULL AND trial_ends_at > NOW())`,
      [RECURRING_PAID_TIERS, elevatedAllowlistEmails],
    );

    const entitledNoPayment = entitledNoPaymentRes.rows.length;
    const payingNoEntitlement = Number(payingNoEntitlementRes.rows[0]?.c || 0);
    const manualGrants = Number(manualGrantsRes.rows[0]?.c || 0);
    const totalRecurringPaidUsers = Number(totalRes.rows[0]?.c || 0);

    // Severity reflects genuine billing drift only. Manual grants/comps (no Stripe
    // footprint ever) are excluded from both numerator and denominator — they are an
    // intentional product state, not monetization leakage.
    const gapCount = entitledNoPayment + payingNoEntitlement;
    const billableUsers = Math.max(0, totalRecurringPaidUsers - manualGrants);
    const denom = Math.max(1, billableUsers + payingNoEntitlement);
    const gapPercent = Number(((gapCount / denom) * 100).toFixed(4));
    const severity = severityFor(gapPercent);

    const report: BillingReconciliationReport = {
      generatedAt: new Date().toISOString(),
      totalRecurringPaidUsers,
      entitledNoPayment,
      payingNoEntitlement,
      manualGrants,
      gapCount,
      gapPercent,
      severity,
      sampleEntitledNoPayment: entitledNoPaymentRes.rows.slice(0, 20).map((r: any) => ({
        user_id: String(r.user_id),
        tier: String(r.tier),
      })),
    };

    if (severity !== 'ok') {
      console.error('[BillingReconciliation] GAP DETECTED', {
        severity,
        gapPercent,
        entitledNoPayment,
        payingNoEntitlement,
        manualGrants,
        totalRecurringPaidUsers,
      });
    } else {
      console.info('[BillingReconciliation] clean', { gapPercent, manualGrants, totalRecurringPaidUsers });
    }
    return report;
  } catch (err: any) {
    console.warn('[BillingReconciliation] failed (non-fatal):', err?.message || err);
    return empty;
  }
}

let reconciliationInterval: ReturnType<typeof setInterval> | null = null;

/** Starts the 6-hour reconciliation poll (spec §4 fallback cadence). */
export function startBillingReconciliationLoop(): void {
  if (reconciliationInterval) return;
  const everyMs = Math.max(60 * 60 * 1000, Number(process.env.BILLING_RECONCILIATION_INTERVAL_MS || 6 * 60 * 60 * 1000));
  // Run once shortly after boot, then on the interval.
  setTimeout(() => { void reconcileEntitlementBilling(); }, 30_000).unref?.();
  reconciliationInterval = setInterval(() => { void reconcileEntitlementBilling(); }, everyMs);
  reconciliationInterval.unref?.();
  console.info(`[BillingReconciliation] loop started (interval=${Math.round(everyMs / 3600000)}h)`);
}
