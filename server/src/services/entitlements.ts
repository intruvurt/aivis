import { randomUUID } from 'crypto';
import { getPool } from './postgresql.js';
import { ensureDefaultWorkspaceForUser } from './tenantService.js';
import { CANONICAL_BILLING_PLANS, getRequiredPlanForBillingFeature } from '@aivis/shared-types/server';
import type { BillingFeatureKey, BillingFeatures, BillingInterval, PlanKey } from '@aivis/shared-types';

export const AUDIT_USAGE_KEY = 'audits';
export const EVIDENCE_CREDIT_USAGE_KEY = 'evidence_credits';
const EVIDENCE_METER_PREFIX = 'evidence_meter:';

export type EvidenceCreditMeter = 'html_extraction' | 'image_ocr' | 'pdf_page' | 'video_minute';

export type EvidenceUsageBreakdown = {
  html_extraction: number;
  image_ocr: number;
  pdf_page: number;
  video_minute: number;
};

export class EntitlementError extends Error {
  status: number;
  code: 'AUTH_REQUIRED' | 'FEATURE_LOCKED' | 'QUOTA_EXCEEDED';
  details: Record<string, unknown>;

  constructor(status: number, code: EntitlementError['code'], message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface BillingPeriod {
  start: Date;
  end: Date;
  interval: BillingInterval;
  source: 'observer_calendar_month' | 'subscription_period' | 'yearly_month_bucket' | 'scorefix_window';
}

export interface WorkspaceEntitlements {
  workspaceId: string;
  planKey: PlanKey;
  status: string;
  billingInterval: BillingInterval;
  auditLimit: number;
  periodStart: string;
  periodEnd: string;
  usedAudits: number;
  remainingAudits: number;
  evidenceCreditLimit: number;
  usedEvidenceCredits: number;
  remainingEvidenceCredits: number;
  evidenceUsageBreakdown: EvidenceUsageBreakdown;
  resetAt: string;
  features: BillingFeatures;
  subscription: {
    stripeCustomerId: string | null;
    stripeSubscriptionId: string | null;
    stripePriceId: string | null;
    cancelAtPeriodEnd: boolean;
    currentPeriodStart: string | null;
    currentPeriodEnd: string | null;
    trialEnd: string | null;
  } | null;
}

type Db = { query: (text: string, params?: unknown[]) => Promise<{ rows: any[]; rowCount?: number | null }> };

function upgradeUrl(requiredPlan?: string): string {
  return requiredPlan ? `/pricing?tier=${encodeURIComponent(requiredPlan)}#plans` : '/pricing#plans';
}

function monthStart(date = new Date()): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1, 0, 0, 0, 0));
}

function addMonths(date: Date, months: number): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, date.getUTCDate(), date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds(), date.getUTCMilliseconds()));
}

export function deriveUsagePeriod(args: {
  planKey: PlanKey;
  interval?: BillingInterval | null;
  currentPeriodStart?: Date | string | null;
  currentPeriodEnd?: Date | string | null;
  now?: Date;
}): BillingPeriod {
  const now = args.now ?? new Date();
  const interval = args.interval ?? 'monthly';
  if (args.planKey === 'observer') {
    const start = monthStart(now);
    return { start, end: addMonths(start, 1), interval: 'monthly', source: 'observer_calendar_month' };
  }

  if (args.planKey === 'scorefix') {
    const start = args.currentPeriodStart ? new Date(args.currentPeriodStart) : now;
    const end = args.currentPeriodEnd ? new Date(args.currentPeriodEnd) : new Date(start.getTime() + 30 * 86_400_000);
    return { start, end, interval: 'one_time', source: 'scorefix_window' };
  }

  if (interval === 'yearly') {
    const subStart = args.currentPeriodStart ? new Date(args.currentPeriodStart) : now;
    let start = monthStart(now);
    if (start < monthStart(subStart)) start = monthStart(subStart);
    const subscriptionEnd = args.currentPeriodEnd ? new Date(args.currentPeriodEnd) : addMonths(subStart, 12);
    const nextMonth = addMonths(start, 1);
    return { start, end: nextMonth < subscriptionEnd ? nextMonth : subscriptionEnd, interval: 'yearly', source: 'yearly_month_bucket' };
  }

  const start = args.currentPeriodStart ? new Date(args.currentPeriodStart) : monthStart(now);
  const end = args.currentPeriodEnd ? new Date(args.currentPeriodEnd) : addMonths(start, 1);
  return { start, end, interval: 'monthly', source: 'subscription_period' };
}

async function resolveWorkspaceOwner(workspaceId: string, db: Db = getPool()): Promise<string | null> {
  const { rows } = await db.query(
    `SELECT COALESCE(o.owner_user_id, w.created_by_user_id) AS owner_user_id
     FROM workspaces w
     JOIN organizations o ON o.id = w.organization_id
     WHERE w.id = $1
     LIMIT 1`,
    [workspaceId],
  );
  return rows[0]?.owner_user_id ? String(rows[0].owner_user_id) : null;
}

export async function getDefaultWorkspaceIdForUser(userId: string): Promise<string> {
  const ctx = await ensureDefaultWorkspaceForUser(userId);
  return ctx.workspaceId;
}

/**
 * The workspace owner's stored tier, used as a fallback plan when there is no
 * Stripe subscription/purchase on record (manual grants, comped/founder/agency
 * accounts, or tiers set before Stripe linkage). Unknown/legacy values resolve
 * to observer. This is what keeps the canonical entitlement path from silently
 * downgrading every non-Stripe paid account to the free tier.
 */
async function resolveOwnerPlanFromTier(ownerUserId: string, db: Db = getPool()): Promise<PlanKey> {
  const { rows } = await db.query(`SELECT tier FROM users WHERE id = $1 LIMIT 1`, [ownerUserId]);
  const raw = String(rows[0]?.tier || 'observer').trim().toLowerCase();
  return (raw in CANONICAL_BILLING_PLANS ? (raw as PlanKey) : 'observer');
}

async function getActiveSubscription(workspaceId: string, ownerUserId: string, db: Db = getPool()) {
  const { rows } = await db.query(
    `SELECT *
     FROM subscriptions
     WHERE (workspace_id = $1 OR (workspace_id IS NULL AND user_id = $2))
       AND status IN ('active', 'trialing', 'past_due')
     ORDER BY updated_at DESC
     LIMIT 1`,
    [workspaceId, ownerUserId],
  );
  return rows[0] || null;
}

async function getActiveScorefixPurchase(workspaceId: string, ownerUserId: string, db: Db = getPool()) {
  const { rows } = await db.query(
    `SELECT *
     FROM one_time_purchases
     WHERE (workspace_id = $1 OR (workspace_id IS NULL AND user_id = $2))
       AND plan_key = 'scorefix'
       AND status = 'active'
       AND expires_at > NOW()
     ORDER BY expires_at DESC
     LIMIT 1`,
    [workspaceId, ownerUserId],
  );
  return rows[0] || null;
}

function isSubscriptionEntitled(status: string): boolean {
  return status === 'active' || status === 'trialing';
}

/**
 * Audits consumed in the active billing period.
 *
 * The single source of truth for audit count is `usage_daily`, the same ledger
 * the analyze route increments via middleware/incrementUsage. Counting here over
 * the period derived by deriveUsagePeriod makes the canonical entitlement gates
 * agree exactly with the legacy quota path (no drift, one ledger) AND respects
 * billing-period reset (Stripe period for monthly, calendar-month bucket for
 * observer/yearly). It also fixes a latent bug: the old workspace_usage bucket
 * was never written by the analyze path, so the new gates never enforced quota.
 *
 * `workspace_usage` is also kept in sync as an auditable per-period rollup, but
 * usage_daily is authoritative for the count.
 */
async function countAuditsInPeriod(ownerUserId: string, period: BillingPeriod, db: Db = getPool()): Promise<number> {
  const { rows } = await db.query(
    `SELECT COALESCE(SUM(requests), 0)::int AS used
       FROM usage_daily
      WHERE user_id = $1
        AND date >= $2::date
        AND date <  $3::date`,
    [ownerUserId, period.start.toISOString().slice(0, 10), period.end.toISOString().slice(0, 10)],
  );
  return Math.max(0, Number(rows[0]?.used || 0));
}

async function countWorkspaceUsageInPeriod(args: {
  workspaceId: string;
  usageKey: string;
  period: BillingPeriod;
  db?: Db;
}): Promise<number> {
  const db = args.db ?? getPool();
  const { rows } = await db.query(
    `SELECT used_count
       FROM workspace_usage
      WHERE workspace_id = $1
        AND usage_key = $2
        AND period_start = $3::timestamptz
        AND period_end = $4::timestamptz
      LIMIT 1`,
    [
      args.workspaceId,
      args.usageKey,
      args.period.start.toISOString(),
      args.period.end.toISOString(),
    ],
  );
  return Math.max(0, Number(rows[0]?.used_count || 0));
}

async function getEvidenceUsageBreakdown(args: {
  workspaceId: string;
  period: BillingPeriod;
  db?: Db;
}): Promise<EvidenceUsageBreakdown> {
  const db = args.db ?? getPool();
  const { rows } = await db.query(
    `SELECT usage_key, used_count
       FROM workspace_usage
      WHERE workspace_id = $1
        AND period_start = $2::timestamptz
        AND period_end = $3::timestamptz
        AND usage_key LIKE $4`,
    [
      args.workspaceId,
      args.period.start.toISOString(),
      args.period.end.toISOString(),
      `${EVIDENCE_METER_PREFIX}%`,
    ],
  );

  const breakdown: EvidenceUsageBreakdown = {
    html_extraction: 0,
    image_ocr: 0,
    pdf_page: 0,
    video_minute: 0,
  };

  for (const row of rows) {
    const key = String(row.usage_key || '');
    const meter = key.startsWith(EVIDENCE_METER_PREFIX)
      ? key.slice(EVIDENCE_METER_PREFIX.length)
      : '';
    if (meter === 'html_extraction' || meter === 'image_ocr' || meter === 'pdf_page' || meter === 'video_minute') {
      breakdown[meter] = Math.max(0, Number(row.used_count || 0));
    }
  }

  return breakdown;
}

async function syncUsageBucket(args: {
  workspaceId: string;
  usageKey: string;
  period: BillingPeriod;
  limit: number;
  usedCount: number;
  planKey: PlanKey;
  db?: Db;
}) {
  const db = args.db ?? getPool();
  const id = randomUUID();
  await db
    .query(
      `INSERT INTO workspace_usage (id, workspace_id, usage_key, period_start, period_end, used_count, limit_count, source_plan_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (workspace_id, usage_key, period_start, period_end)
       DO UPDATE SET used_count = EXCLUDED.used_count,
                     limit_count = EXCLUDED.limit_count,
                     source_plan_key = EXCLUDED.source_plan_key,
                     updated_at = NOW()`,
      [id, args.workspaceId, args.usageKey, args.period.start.toISOString(), args.period.end.toISOString(), args.usedCount, args.limit, args.planKey],
    )
    .catch(() => undefined); // rollup is best-effort; usage_daily is authoritative
}

export async function getBillingPeriod(workspaceId: string): Promise<BillingPeriod> {
  const ownerUserId = await resolveWorkspaceOwner(workspaceId);
  if (!ownerUserId) throw new EntitlementError(401, 'AUTH_REQUIRED', 'Workspace owner not found');
  const scorefix = await getActiveScorefixPurchase(workspaceId, ownerUserId);
  if (scorefix) {
    return deriveUsagePeriod({ planKey: 'scorefix', interval: 'one_time', currentPeriodStart: scorefix.purchased_at, currentPeriodEnd: scorefix.expires_at });
  }
  const subscription = await getActiveSubscription(workspaceId, ownerUserId);
  if (subscription && isSubscriptionEntitled(String(subscription.status))) {
    return deriveUsagePeriod({
      planKey: String(subscription.plan_key || 'observer') as PlanKey,
      interval: String(subscription.billing_interval || 'monthly') as BillingInterval,
      currentPeriodStart: subscription.current_period_start,
      currentPeriodEnd: subscription.current_period_end,
    });
  }
  const ownerPlan = await resolveOwnerPlanFromTier(ownerUserId);
  return deriveUsagePeriod({ planKey: ownerPlan });
}

export async function getWorkspaceEntitlements(workspaceId: string): Promise<WorkspaceEntitlements> {
  const ownerUserId = await resolveWorkspaceOwner(workspaceId);
  if (!ownerUserId) throw new EntitlementError(401, 'AUTH_REQUIRED', 'Workspace owner not found');

  const scorefix = await getActiveScorefixPurchase(workspaceId, ownerUserId);
  const subscription = await getActiveSubscription(workspaceId, ownerUserId);

  let planKey: PlanKey = 'observer';
  let status = 'active';
  let billingInterval: BillingInterval = 'monthly';
  let periodArgs: Parameters<typeof deriveUsagePeriod>[0] = { planKey: 'observer' };
  let subscriptionView: WorkspaceEntitlements['subscription'] = null;

  if (subscription && isSubscriptionEntitled(String(subscription.status))) {
    planKey = String(subscription.plan_key || 'observer') as PlanKey;
    status = String(subscription.status || 'active');
    billingInterval = String(subscription.billing_interval || 'monthly') as BillingInterval;
    periodArgs = {
      planKey,
      interval: billingInterval,
      currentPeriodStart: subscription.current_period_start,
      currentPeriodEnd: subscription.current_period_end,
    };
    subscriptionView = {
      stripeCustomerId: subscription.stripe_customer_id ?? null,
      stripeSubscriptionId: subscription.stripe_subscription_id ?? null,
      stripePriceId: subscription.stripe_price_id ?? subscription.price_id ?? null,
      cancelAtPeriodEnd: Boolean(subscription.cancel_at_period_end),
      currentPeriodStart: subscription.current_period_start ? new Date(subscription.current_period_start).toISOString() : null,
      currentPeriodEnd: subscription.current_period_end ? new Date(subscription.current_period_end).toISOString() : null,
      trialEnd: subscription.trial_end ? new Date(subscription.trial_end).toISOString() : null,
    };
  }

  // Fallback: no entitled Stripe subscription and no active ScoreFix purchase,
  // but the workspace owner carries a paid tier (manual grant, comped/founder,
  // agency, or a tier set before Stripe linkage). Honor it so these accounts are
  // not silently downgraded to observer. A real ScoreFix purchase still wins.
  if (planKey === 'observer' && !scorefix) {
    const ownerPlan = await resolveOwnerPlanFromTier(ownerUserId);
    if (ownerPlan !== 'observer') {
      planKey = ownerPlan;
      status = 'active';
      billingInterval = 'monthly';
      periodArgs = { planKey, interval: 'monthly' };
    }
  }

  if (scorefix) {
    planKey = 'scorefix';
    status = 'active';
    billingInterval = 'one_time';
    periodArgs = { planKey, interval: 'one_time', currentPeriodStart: scorefix.purchased_at, currentPeriodEnd: scorefix.expires_at };
  }

  const plan = CANONICAL_BILLING_PLANS[planKey] ?? CANONICAL_BILLING_PLANS.observer;
  const period = deriveUsagePeriod(periodArgs);
  const usedAudits = await countAuditsInPeriod(ownerUserId, period);
  const evidenceCreditLimit = plan.auditLimit;
  const usedEvidenceCredits = await countWorkspaceUsageInPeriod({
    workspaceId,
    usageKey: EVIDENCE_CREDIT_USAGE_KEY,
    period,
  });
  await syncUsageBucket({ workspaceId, usageKey: AUDIT_USAGE_KEY, period, limit: plan.auditLimit, usedCount: usedAudits, planKey });
  await syncUsageBucket({
    workspaceId,
    usageKey: EVIDENCE_CREDIT_USAGE_KEY,
    period,
    limit: evidenceCreditLimit,
    usedCount: usedEvidenceCredits,
    planKey,
  });
  const evidenceUsageBreakdown = await getEvidenceUsageBreakdown({ workspaceId, period });

  return {
    workspaceId,
    planKey,
    status,
    billingInterval,
    auditLimit: plan.auditLimit,
    periodStart: period.start.toISOString(),
    periodEnd: period.end.toISOString(),
    usedAudits,
    remainingAudits: Math.max(0, plan.auditLimit - usedAudits),
    evidenceCreditLimit,
    usedEvidenceCredits,
    remainingEvidenceCredits: Math.max(0, evidenceCreditLimit - usedEvidenceCredits),
    evidenceUsageBreakdown,
    resetAt: period.end.toISOString(),
    features: plan.features,
    subscription: subscriptionView,
  };
}

export async function assertFeature(workspaceId: string, featureKey: BillingFeatureKey): Promise<void> {
  const entitlements = await getWorkspaceEntitlements(workspaceId);
  if (!entitlements.features[featureKey]) {
    const requiredPlan = getRequiredPlanForBillingFeature(featureKey) ?? 'observer';
    throw new EntitlementError(403, 'FEATURE_LOCKED', 'Feature requires an upgraded plan', {
      featureKey,
      currentPlan: entitlements.planKey,
      requiredPlan,
      upgradeUrl: upgradeUrl(requiredPlan),
    });
  }
}

export async function assertAnyFeature(workspaceId: string, featureKeys: BillingFeatureKey[]): Promise<void> {
  const entitlements = await getWorkspaceEntitlements(workspaceId);
  if (!featureKeys.some((key) => entitlements.features[key])) {
    const requiredPlan = featureKeys.map((key) => getRequiredPlanForBillingFeature(key)).find(Boolean) || 'signal';
    throw new EntitlementError(403, 'FEATURE_LOCKED', 'Feature requires an upgraded plan', {
      featureKey: featureKeys.join('|'),
      currentPlan: entitlements.planKey,
      requiredPlan,
      upgradeUrl: upgradeUrl(requiredPlan),
    });
  }
}

export async function assertAuditQuota(workspaceId: string): Promise<void> {
  const entitlements = await getWorkspaceEntitlements(workspaceId);
  if (entitlements.usedAudits >= entitlements.auditLimit) {
    throw new EntitlementError(402, 'QUOTA_EXCEEDED', 'Audit quota exceeded', {
      currentPlan: entitlements.planKey,
      limit: entitlements.auditLimit,
      used: entitlements.usedAudits,
      resetAt: entitlements.resetAt,
      requiredPlan: entitlements.planKey === 'observer' ? 'starter' : entitlements.planKey === 'starter' ? 'alignment' : 'signal',
      upgradeUrl: upgradeUrl(entitlements.planKey === 'observer' ? 'starter' : entitlements.planKey === 'starter' ? 'alignment' : 'signal'),
    });
  }
}

export async function consumeAuditUsage(workspaceId: string, _auditType = AUDIT_USAGE_KEY): Promise<WorkspaceEntitlements> {
  await assertAuditQuota(workspaceId);
  // Increment the authoritative usage_daily ledger, the exact write performed by
  // middleware/incrementUsage, so the canonical gate and the legacy analyze path
  // share one count. getWorkspaceEntitlements re-reads usage_daily (and refreshes
  // the workspace_usage rollup) on the next line.
  const ownerUserId = await resolveWorkspaceOwner(workspaceId);
  if (ownerUserId) {
    await getPool().query(
      `INSERT INTO usage_daily (user_id, date, requests)
       VALUES ($1, CURRENT_DATE, 1)
       ON CONFLICT (user_id, date)
       DO UPDATE SET requests = usage_daily.requests + 1`,
      [ownerUserId],
    );
  }
  return getWorkspaceEntitlements(workspaceId);
}

export async function assertEvidenceCreditQuota(workspaceId: string, amount = 1): Promise<void> {
  const needed = Math.max(1, Math.ceil(Number(amount) || 1));
  const entitlements = await getWorkspaceEntitlements(workspaceId);
  if (entitlements.usedEvidenceCredits + needed > entitlements.evidenceCreditLimit) {
    throw new EntitlementError(402, 'QUOTA_EXCEEDED', 'Evidence credit quota exceeded', {
      metric: 'evidence_credits_monthly',
      currentPlan: entitlements.planKey,
      limit: entitlements.evidenceCreditLimit,
      used: entitlements.usedEvidenceCredits,
      requested: needed,
      remaining: entitlements.remainingEvidenceCredits,
      resetAt: entitlements.resetAt,
      requiredPlan: entitlements.planKey === 'observer' ? 'starter' : entitlements.planKey === 'starter' ? 'alignment' : 'signal',
      upgradeUrl: upgradeUrl(entitlements.planKey === 'observer' ? 'starter' : entitlements.planKey === 'starter' ? 'alignment' : 'signal'),
    });
  }
}

export async function consumeEvidenceCredits(
  workspaceId: string,
  amount = 1,
  opts?: { meter?: EvidenceCreditMeter; units?: number },
): Promise<WorkspaceEntitlements> {
  const needed = Math.max(1, Math.ceil(Number(amount) || 1));
  await assertEvidenceCreditQuota(workspaceId, needed);

  const entitlements = await getWorkspaceEntitlements(workspaceId);
  await getPool().query(
    `INSERT INTO workspace_usage (id, workspace_id, usage_key, period_start, period_end, used_count, limit_count, source_plan_key)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (workspace_id, usage_key, period_start, period_end)
     DO UPDATE SET used_count = workspace_usage.used_count + EXCLUDED.used_count,
                   limit_count = EXCLUDED.limit_count,
                   source_plan_key = EXCLUDED.source_plan_key,
                   updated_at = NOW()`,
    [
      randomUUID(),
      workspaceId,
      EVIDENCE_CREDIT_USAGE_KEY,
      entitlements.periodStart,
      entitlements.periodEnd,
      needed,
      entitlements.evidenceCreditLimit,
      entitlements.planKey,
    ],
  );

  if (opts?.meter) {
    const meterUnits = Math.max(1, Math.ceil(Number(opts.units || 1)));
    const meterUsageKey = `${EVIDENCE_METER_PREFIX}${opts.meter}`;
    await getPool().query(
      `INSERT INTO workspace_usage (id, workspace_id, usage_key, period_start, period_end, used_count, limit_count, source_plan_key)
       VALUES ($1, $2, $3, $4, $5, $6, 0, $7)
       ON CONFLICT (workspace_id, usage_key, period_start, period_end)
       DO UPDATE SET used_count = workspace_usage.used_count + EXCLUDED.used_count,
                     source_plan_key = EXCLUDED.source_plan_key,
                     updated_at = NOW()`,
      [
        randomUUID(),
        workspaceId,
        meterUsageKey,
        entitlements.periodStart,
        entitlements.periodEnd,
        meterUnits,
        entitlements.planKey,
      ],
    );
  }

  return getWorkspaceEntitlements(workspaceId);
}

export async function releaseEvidenceCredits(
  workspaceId: string,
  amount = 1,
  opts?: { meter?: EvidenceCreditMeter; units?: number },
): Promise<WorkspaceEntitlements> {
  const creditDelta = Math.max(1, Math.ceil(Number(amount) || 1));
  const entitlements = await getWorkspaceEntitlements(workspaceId);
  await getPool().query(
    `INSERT INTO workspace_usage (id, workspace_id, usage_key, period_start, period_end, used_count, limit_count, source_plan_key)
     VALUES ($1, $2, $3, $4, $5, 0, $6, $7)
     ON CONFLICT (workspace_id, usage_key, period_start, period_end)
     DO UPDATE SET used_count = GREATEST(workspace_usage.used_count - $8, 0),
                   limit_count = EXCLUDED.limit_count,
                   source_plan_key = EXCLUDED.source_plan_key,
                   updated_at = NOW()`,
    [
      randomUUID(),
      workspaceId,
      EVIDENCE_CREDIT_USAGE_KEY,
      entitlements.periodStart,
      entitlements.periodEnd,
      entitlements.evidenceCreditLimit,
      entitlements.planKey,
      creditDelta,
    ],
  );

  if (opts?.meter) {
    const meterUnits = Math.max(1, Math.ceil(Number(opts.units || 1)));
    const meterUsageKey = `${EVIDENCE_METER_PREFIX}${opts.meter}`;
    await getPool().query(
      `INSERT INTO workspace_usage (id, workspace_id, usage_key, period_start, period_end, used_count, limit_count, source_plan_key)
       VALUES ($1, $2, $3, $4, $5, 0, 0, $6)
       ON CONFLICT (workspace_id, usage_key, period_start, period_end)
       DO UPDATE SET used_count = GREATEST(workspace_usage.used_count - $7, 0),
                     source_plan_key = EXCLUDED.source_plan_key,
                     updated_at = NOW()`,
      [
        randomUUID(),
        workspaceId,
        meterUsageKey,
        entitlements.periodStart,
        entitlements.periodEnd,
        entitlements.planKey,
        meterUnits,
      ],
    );
  }

  return getWorkspaceEntitlements(workspaceId);
}

export async function resetUsageIfNeeded(workspaceId: string): Promise<WorkspaceEntitlements> {
  return getWorkspaceEntitlements(workspaceId);
}

export function entitlementErrorResponse(err: unknown) {
  if (err instanceof EntitlementError) {
    return {
      status: err.status,
      body: {
        error: err.message,
        code: err.code,
        ...err.details,
      },
    };
  }
  return null;
}
