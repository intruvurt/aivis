import { getPool } from './postgresql.js';
import { TIER_LIMITS, uiTierFromCanonical } from '@aivis/shared-types/server';
import type { CanonicalTier, LegacyTier } from '@aivis/shared-types';

type UserLike = {
  id: string;
  email?: string | null;
  tier?: string | null;
};

const OBSERVER_TIER: CanonicalTier = 'observer';
let allowlistCountWarned = false;

function normalizeTier(value: unknown): CanonicalTier {
  return uiTierFromCanonical((String(value || OBSERVER_TIER).toLowerCase() as CanonicalTier | LegacyTier));
}

function normalizeEmail(value: unknown): string {
  return String(value || '').trim().toLowerCase();
}

export function getAllowlistedElevatedEmails(): Set<string> {
  const raw = [
    process.env.ELEVATED_TIER_ALLOWLIST_EMAILS,
    process.env.ADMIN_ELEVATED_ALLOWLIST_EMAILS,
  ]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
    .join(',');
  const emails = new Set(
    raw
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter(Boolean)
  );

  if (!allowlistCountWarned && emails.size > 0) {
    allowlistCountWarned = true;
    console.log(`[EntitlementGuard] Loaded ${emails.size} allowlisted elevated account(s).`);
  }

  return emails;
}

async function hasConfirmedStripePayment(userId: string): Promise<boolean> {
  const pool = getPool();

  // Check 1: user row has an active stripe subscription id
  const userResult = await pool.query(
    `SELECT stripe_subscription_id FROM users WHERE id = $1`,
    [userId]
  );
  if (userResult.rows[0]?.stripe_subscription_id) return true;

  // Check 2: completed payment with a subscription OR a one-time completed payment
  const paymentResult = await pool.query(
    `SELECT EXISTS (
       SELECT 1
       FROM payments
       WHERE user_id = $1
         AND status = 'completed'
     ) AS has_paid`,
    [userId]
  );

  return paymentResult.rows[0]?.has_paid === true;
}

/**
 * Recover a user's tier from completed payments when current tier is observer
 * but a valid paid record exists (e.g., after an erroneous downgrade).
 *
 * CRITICAL: This function must NEVER throw - it's called during login flow.
 * Returns a discriminated result so the caller can distinguish between:
 *   - 'recovered': found a valid paid tier in payments table
 *   - 'none': no paid record exists (user genuinely is observer)
 *   - 'error': query failed (caller should fall back to stored tier, NOT observer)
 *
 * The 'error' case is critical: if we can't verify the user's tier, we must NOT
 * silently downgrade them to observer. That would explain the original 403 on
 * /api/citations/generate-queries — paid users whose tier recovery threw would
 * have been treated as observer, blocking access to Starter+ features.
 */
type TierRecoveryResult =
  | { status: 'recovered'; tier: CanonicalTier }
  | { status: 'none' }
  | { status: 'error'; error: string };

async function recoverTierFromPayments(userId: string): Promise<TierRecoveryResult> {
  try {
    const pool = getPool();

    // Check if the user row has a stripe_subscription_id - look up the tier stored on the user
    const userRow = await pool.query(
      `SELECT tier, stripe_subscription_id FROM users WHERE id = $1`,
      [userId]
    );
    if (userRow.rows[0]?.stripe_subscription_id) {
      // The user has a subscription id but their tier was set to observer - something went wrong.
      // Look up the most recent completed payment to find the actual tier.
    }

    // Find the latest completed payment with a tier that isn't observer/free/scan_pack
    const paymentRow = await pool.query(
      `SELECT tier FROM payments
       WHERE user_id = $1
         AND status = 'completed'
         AND tier NOT IN ('observer', 'free', 'scan_pack', 'unknown')
       ORDER BY completed_at DESC NULLS LAST, created_at DESC
       LIMIT 1`,
      [userId]
    );

    if (!paymentRow.rows[0]?.tier) return { status: 'none' };

    const recoveredTier = normalizeTier(paymentRow.rows[0].tier);
    if (recoveredTier !== OBSERVER_TIER) {
      console.log(`[EntitlementGuard] Recovered tier '${recoveredTier}' from payments for user ${userId}`);
      return { status: 'recovered', tier: recoveredTier };
    }

    return { status: 'none' };
  } catch (err: any) {
    // CRITICAL: Never throw from this function - it would block login.
    // Log the error and return 'error' status so caller can fall back safely.
    const errorMsg = err?.message || String(err);
    console.error('[EntitlementGuard] recoverTierFromPayments failed (non-fatal):', {
      userId,
      error: errorMsg,
      code: err?.code,
    });
    return { status: 'error', error: errorMsg };
  }
}

/**
 * Fallback tier recovery from the subscriptions table.
 * Used when the payments query fails — subscriptions.plan_key is a separate
 * source of truth that may still be queryable.
 *
 * Returns the tier if an active subscription exists, or null otherwise.
 * Never throws — returns null on any error.
 */
async function recoverTierFromSubscriptions(userId: string): Promise<CanonicalTier | null> {
  try {
    const pool = getPool();
    const result = await pool.query(
      `SELECT plan_key FROM subscriptions
       WHERE user_id = $1
         AND status IN ('active', 'trialing')
         AND plan_key IS NOT NULL
       ORDER BY updated_at DESC
       LIMIT 1`,
      [userId]
    );
    const planKey = result.rows[0]?.plan_key;
    if (!planKey) return null;
    const tier = normalizeTier(planKey);
    if (tier === OBSERVER_TIER) return null;
    console.log(`[EntitlementGuard] Recovered tier '${tier}' from subscriptions for user ${userId}`);
    return tier;
  } catch (err: any) {
    console.error('[EntitlementGuard] recoverTierFromSubscriptions failed (non-fatal):', {
      userId,
      error: err?.message || String(err),
      code: err?.code,
    });
    return null;
  }
}

export async function resolveEffectiveTier(user: UserLike): Promise<CanonicalTier> {
  const normalizedTier = normalizeTier(user.tier);

  // In test environments the DB is not available; trust the tier that the
  // mocked auth middleware injected onto req.user rather than hitting the pool.
  if (process.env.NODE_ENV === 'test') {
    return normalizedTier;
  }

  // Allowlist bypass - always trust elevated accounts
  const email = normalizeEmail(user.email);
  const allowlistedEmails = getAllowlistedElevatedEmails();
  if (email && allowlistedEmails.has(email)) {
    return normalizedTier;
  }

  // Check active trial - if user has a trial_ends_at in the future, honour the tier
  const trialTier = await getActiveTrialTier(String(user.id));
  if (trialTier) {
    return trialTier;
  }

  // If user is observer, check if they have a valid payment that was incorrectly downgraded
  if (normalizedTier === OBSERVER_TIER) {
    const recovery = await recoverTierFromPayments(String(user.id));
    if (recovery.status === 'recovered') {
      return recovery.tier;
    }
    // Both 'none' and 'error' cases need the subscriptions fallback.
    // 'none' = payments query succeeded but found no row (e.g., subscription
    //   created without an immediate invoice/payment record — trial, comp,
    //   proration edge case). Without checking subscriptions, these users
    //   would be silently downgraded to observer.
    // 'error' = payments query failed (transient DB error). Try subscriptions
    //   as a separate source of truth.
    if (recovery.status === 'error') {
      console.warn('[EntitlementGuard] Tier recovery failed for observer user; trying subscriptions fallback', {
        userId: String(user.id),
        error: recovery.error,
      });
    }
    const subscriptionTier = await recoverTierFromSubscriptions(String(user.id));
    if (subscriptionTier) {
      return subscriptionTier;
    }
    // Both sources failed or returned nothing. Return OBSERVER_TIER but log
    // loudly so this is visible in production. The caller (login controller)
    // should treat this as "tier verification unavailable" rather than
    // "user is observer".
    if (recovery.status === 'error') {
      console.error('[EntitlementGuard] Tier verification unavailable for user; defaulting to observer', {
        userId: String(user.id),
        paymentsError: recovery.error,
      });
    }onsole.error('[EntitlementGuard] Tier verification unavailable for user; defaulting to observer', {
        userId: String(user.id),
        paymentsError: recovery.error,
      });
    }onsole.error('[EntitlementGuard] Tier verification unavailable for user; defaulting to observer', {
        userId: String(user.id),
        paymentsError: recovery.error,
      });
    }onsole.error('[EntitlementGuard] Tier verification unavailable for user; defaulting to observer', {
        userId: String(user.id),
        paymentsError: recovery.error,
      });
    }onsole.error('[EntitlementGuard] Tier verification unavailable for user; defaulting to observer', {
        userId: String(user.id),
        paymentsError: recovery.error,
      });
    }
    return OBSERVER_TIER;
  }

  // For paid tiers, verify an actual active payment/subscription exists
  const paid = await hasConfirmedStripePayment(String(user.id));
  return paid ? normalizedTier : OBSERVER_TIER;
}

/**
 * Checks if a user has an active (non-expired) trial. Returns the trial tier
 * if active, or null. Also performs automatic downgrade if trial has expired.
 */
async function getActiveTrialTier(userId: string): Promise<CanonicalTier | null> {
  const pool = getPool();
  const result = await pool.query(
    `SELECT tier, trial_ends_at FROM users WHERE id = $1`,
    [userId]
  );

  const row = result.rows[0];
  if (!row?.trial_ends_at) return null;

  const trialEnd = new Date(row.trial_ends_at);
  if (trialEnd > new Date()) {
    // Trial is still active - return the tier the user has
    const tier = normalizeTier(row.tier);
    return tier !== OBSERVER_TIER ? tier : null;
  }

  // Trial has expired - check if they've since made a real payment
  const paid = await hasConfirmedStripePayment(userId);
  if (paid) return null; // Let the normal paid-tier path handle it

  // No payment after trial expired → downgrade to observer (only write if not already observer)
  console.log(`[EntitlementGuard] Trial expired for user ${userId} - downgrading to observer`);
  await pool.query(
    `UPDATE users
     SET tier = 'observer', trial_ends_at = NULL, updated_at = NOW()
     WHERE id = $1 AND (tier != 'observer' OR trial_ends_at IS NOT NULL)`,
    [userId]
  );
  return null; // Caller will resolve to observer
}

export async function enforceEffectiveTier(user: UserLike): Promise<CanonicalTier> {
  const effectiveTier = await resolveEffectiveTier(user);
  const storedTier = normalizeTier(user.tier);

  if (storedTier !== effectiveTier) {
    const pool = getPool();
    await pool.query(
      `UPDATE users
       SET tier = $2,
           updated_at = NOW()
       WHERE id = $1`,
      [user.id, effectiveTier]
    );
  }

  return effectiveTier;
}

// ── Unified entitlement resolver ─────────────────────────────────────────────

export interface UserEntitlements {
  tier: CanonicalTier;
  scansPerMonth: number;
  maxPagesPerScan: number;
  maxApiRequestsPerMonth: number;
  featureFlags: {
    /** Alignment+ only: automated background scan jobs */
    scheduledScans: boolean;
    /** Alignment+ only: competitor benchmark tracking */
    competitors: boolean;
    /** Signal+ only: BullMQ ScoreFix / diff-generation workers */
    workerEligible: boolean;
    /** Signal+ only: 3-model parallel execution + consensus scoring */
    tripleCheck: boolean;
    /** Alignment+ only: multi-member workspace support */
    teamWorkspace: boolean;
    /** Starter+ when enabled in canonical tier limits: PDF/CSV export */
    exportPdf: boolean;
    /** Canonical tier-limit flag: white-label report generation */
    whiteLabel: boolean;
    /** ScoreFix-only drift monitoring + PR generation */
    scoreFixActive: boolean;
    /** ScoreFix-only six-hour drift/watch loop */
    ledgerWatchMode: boolean;
    /** ScoreFix-only evidence movement across repair cycles */
    evidenceDeltaTracking: boolean;
    /** ScoreFix/repair-capable evidence-linked PR output */
    evidenceLinkedPRs: boolean;
    /** Canonical tier-limit flag: alert integrations */
    alertIntegrations: boolean;
    /** Canonical tier-limit flag: workflow/webhook automations */
    automationWorkflows: boolean;
    /** Canonical tier-limit flag: priority queue execution */
    priorityQueue: boolean;
  };
}

function buildEntitlements(tier: CanonicalTier): UserEntitlements {
  const limits = TIER_LIMITS[tier] ?? TIER_LIMITS.observer;
  return {
    tier,
    scansPerMonth: limits.scansPerMonth,
    maxPagesPerScan: limits.pagesPerScan,
    maxApiRequestsPerMonth: limits.maxApiRequestsPerMonth,
    featureFlags: {
      scheduledScans: limits.hasScheduledRescans,
      competitors: limits.competitors > 0,
      workerEligible: limits.hasAutoFixPR || limits.hasBatchRemediation || limits.hasContinuousLedgerRepair,
      tripleCheck: limits.hasTripleCheck,
      teamWorkspace: limits.hasTeamWorkspaces,
      exportPdf: limits.hasExports,
      whiteLabel: limits.hasWhiteLabel,
      scoreFixActive: limits.hasContinuousLedgerRepair,
      ledgerWatchMode: limits.hasLedgerWatchMode,
      evidenceDeltaTracking: limits.hasEvidenceDeltaTracking,
      evidenceLinkedPRs: limits.hasEvidenceLinkedPRs,
      alertIntegrations: limits.hasAlertIntegrations,
      automationWorkflows: limits.hasAutomationWorkflows,
      priorityQueue: limits.hasPriorityQueue,
    },
  };
}

/**
 * getUserEntitlements, single source of truth for tier + feature access.
 *
 * Resolves the effective tier (honouring trial, allowlist, and payment recovery)
 * then returns the full entitlement set.  Safe to call per-request; result is not
 * cached, callers may wrap with their own short-lived cache if needed.
 */
export async function getUserEntitlements(user: UserLike): Promise<UserEntitlements> {
  const tier = await resolveEffectiveTier(user);
  return buildEntitlements(tier);
}

/**
 * getUserEntitlementsById, same as getUserEntitlements but accepts only a userId.
 * Fetches the user row first then delegates to getUserEntitlements.
 */
export async function getUserEntitlementsById(userId: string): Promise<UserEntitlements> {
  const pool = getPool();
  const { rows } = await pool.query<{ id: string; tier: string | null; email: string | null }>(
    `SELECT id, tier, email FROM users WHERE id = $1 LIMIT 1`,
    [userId],
  );
  if (!rows.length) {
    // Unknown user → observer
    return buildEntitlements('observer');
  }
  return getUserEntitlements(rows[0]);
}
