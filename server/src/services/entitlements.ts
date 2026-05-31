import { randomUUID } from 'crypto';
import { getPool } from './postgresql.js';
import { ensureDefaultWorkspaceForUser } from './tenantService.js';
import {
  BILLING_FEATURE_REQUIRED_PLAN,
  CANONICAL_BILLING_PLANS,
  type BillingFeatureKey,
  type BillingFeatures,
  type BillingInterval,
  type PlanKey,
} from '../../../shared/billing/plans.js';

export const AUDIT_USAGE_KEY = 'audits';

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

async function findOrCreateUsageBucket(args: {
  workspaceId: string;
  usageKey: string;
  period: BillingPeriod;
  limit: number;
  planKey: PlanKey;
  db?: Db;
}) {
  const db = args.db ?? getPool();
  const id = randomUUID();
  const { rows } = await db.query(
    `INSERT INTO workspace_usage (id, workspace_id, usage_key, period_start, period_end, used_count, limit_count, source_plan_key)
     VALUES ($1, $2, $3, $4, $5, 0, $6, $7)
     ON CONFLICT (workspace_id, usage_key, period_start, period_end)
     DO UPDATE SET limit_count = EXCLUDED.limit_count,
                   source_plan_key = EXCLUDED.source_plan_key,
                   updated_at = NOW()
     RETURNING *`,
    [id, args.workspaceId, args.usageKey, args.period.start.toISOString(), args.period.end.toISOString(), args.limit, args.planKey],
  );
  return rows[0];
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
  return deriveUsagePeriod({ planKey: 'observer' });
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

  if (scorefix) {
    planKey = 'scorefix';
    status = 'active';
    billingInterval = 'one_time';
    periodArgs = { planKey, interval: 'one_time', currentPeriodStart: scorefix.purchased_at, currentPeriodEnd: scorefix.expires_at };
  }

  const plan = CANONICAL_BILLING_PLANS[planKey] ?? CANONICAL_BILLING_PLANS.observer;
  const period = deriveUsagePeriod(periodArgs);
  const usage = await findOrCreateUsageBucket({ workspaceId, usageKey: AUDIT_USAGE_KEY, period, limit: plan.auditLimit, planKey });
  const usedAudits = Math.max(0, Number(usage?.used_count || 0));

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
    resetAt: period.end.toISOString(),
    features: plan.features,
    subscription: subscriptionView,
  };
}

export async function assertFeature(workspaceId: string, featureKey: BillingFeatureKey): Promise<void> {
  const entitlements = await getWorkspaceEntitlements(workspaceId);
  if (!entitlements.features[featureKey]) {
    const requiredPlan = BILLING_FEATURE_REQUIRED_PLAN[featureKey];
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
    const requiredPlan = featureKeys.map((key) => BILLING_FEATURE_REQUIRED_PLAN[key]).find(Boolean) || 'signal';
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

export async function consumeAuditUsage(workspaceId: string, auditType = AUDIT_USAGE_KEY): Promise<WorkspaceEntitlements> {
  await assertAuditQuota(workspaceId);
  const entitlements = await getWorkspaceEntitlements(workspaceId);
  await getPool().query(
    `UPDATE workspace_usage
     SET used_count = used_count + 1,
         updated_at = NOW()
     WHERE workspace_id = $1
       AND usage_key = $2
       AND period_start = $3
       AND period_end = $4`,
    [workspaceId, auditType || AUDIT_USAGE_KEY, entitlements.periodStart, entitlements.periodEnd],
  );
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
