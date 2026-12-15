import { randomUUID } from 'crypto';
import type { PoolClient } from 'pg';
import { executeTransaction, getPool } from './postgresql.js';
import { ensureDefaultWorkspaceForUser } from './tenantService.js';
import { appendCreditLedgerEvent, getCreditLedgerBalance } from './creditLedger.js';
import { CANONICAL_BILLING_PLANS, canonicalizeBillingTier, getRequiredPlanForBillingFeature } from '@aivis/shared-types/server';
import type { BillingFeatureKey, BillingFeatures, BillingInterval, PlanKey } from '@aivis/shared-types';

export const AUDIT_USAGE_KEY = 'audits';
export const EVIDENCE_CREDIT_USAGE_KEY = 'evidence_credits';
const EVIDENCE_METER_PREFIX = 'evidence_meter:';

export type EvidenceCreditMeter = 'html_extraction' | 'image_ocr' | 'pdf_page' | 'video_minute';

const EVIDENCE_CONCURRENCY_LIMIT_BY_TIER: Record<string, number> = {
  observer: 0,
  starter: 2,
  alignment: 10,
  signal: 25,
  agency: 100,
  scorefix: 10,
};

const EVIDENCE_RATE_LIMIT_PER_HOUR_BY_TIER: Record<string, number> = {
  observer: 0,
  starter: 20,
  alignment: 100,
  signal: 500,
  agency: 2000,
  scorefix: 250,
};

export type EvidenceUsageBreakdown = {
  html_extraction: number;
  image_ocr: number;
  pdf_page: number;
  video_minute: number;
};

export type EvidenceCreditLedgerEventType = 'RESERVE' | 'COMMIT' | 'RELEASE' | 'REFUND' | 'ADJUSTMENT';
export type EvidenceCreditLedgerSourceType = 'HTML_EXTRACTION' | 'IMAGE_OCR' | 'PDF_PAGE' | 'VIDEO_MINUTE' | 'AUDIO_TRANSCRIPT';

export interface EvidenceCreditLedgerEntry {
  id: string;
  workspace_id: string;
  user_id: string;
  audit_id: string | null;
  evidence_entry_id: string | null;
  event_type: EvidenceCreditLedgerEventType;
  source_type: EvidenceCreditLedgerSourceType;
  quantity: number;
  multiplier: number;
  final_cost: number;
  billing_period: string;
  idempotency_key: string;
  reservation_key: string;
  included_credit_amount?: number;
  purchased_credit_amount?: number;
  purchased_credit_reservation_id?: string | null;
  funding_source?: 'included' | 'purchased' | 'mixed';
  created_at: string;
}

export interface EvidenceCreditReservation {
  reservationKey: string;
  reserveEntry: EvidenceCreditLedgerEntry;
  entitlements: WorkspaceEntitlements;
}

export interface EvidenceCreditCommitResult {
  reservationKey: string;
  commitEntry: EvidenceCreditLedgerEntry;
  entitlements: WorkspaceEntitlements;
}

export interface EvidenceCreditReleaseResult {
  reservationKey: string;
  releaseEntry: EvidenceCreditLedgerEntry;
  entitlements: WorkspaceEntitlements;
}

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
  purchasedEvidenceCreditsRemaining: number;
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

function normalizePlanKey(raw: string | null | undefined): PlanKey {
  const canonical = canonicalizeBillingTier(raw ?? '');
  return (canonical in CANONICAL_BILLING_PLANS ? (canonical as PlanKey) : 'observer');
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
  return normalizePlanKey(raw);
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

function buildBillingPeriodKey(period: BillingPeriod): string {
  return `${period.start.toISOString()}__${period.end.toISOString()}`;
}

function meterToLedgerSourceType(meter: EvidenceCreditMeter): EvidenceCreditLedgerSourceType {
  switch (meter) {
    case 'image_ocr':
      return 'IMAGE_OCR';
    case 'pdf_page':
      return 'PDF_PAGE';
    case 'video_minute':
      return 'VIDEO_MINUTE';
    case 'html_extraction':
    default:
      return 'HTML_EXTRACTION';
  }
}

function ledgerSourceTypeToMeter(sourceType: EvidenceCreditLedgerSourceType): EvidenceCreditMeter {
  switch (sourceType) {
    case 'IMAGE_OCR':
      return 'image_ocr';
    case 'PDF_PAGE':
      return 'pdf_page';
    case 'VIDEO_MINUTE':
      return 'video_minute';
    case 'AUDIO_TRANSCRIPT':
    case 'HTML_EXTRACTION':
    default:
      return 'html_extraction';
  }
}

async function lockEvidenceCreditLedger(client: PoolClient, workspaceId: string): Promise<void> {
  await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`evidence-credit:${workspaceId}`]);
}

async function reservePurchasedCreditsInTransaction(args: {
  client: PoolClient;
  userId: string;
  amount: number;
  requestId: string;
}): Promise<{ reserved: boolean; reservationId?: string; availableBalance: number }> {
  const amount = Math.max(0, Number(args.amount || 0));
  if (amount <= 0) {
    const balance = await getCreditLedgerBalance(args.userId, args.client);
    return { reserved: false, availableBalance: balance };
  }

  const existing = await args.client.query(
    `SELECT id, amount, status
       FROM credit_reservations
      WHERE user_id = $1 AND request_id = $2
      LIMIT 1`,
    [args.userId, args.requestId],
  );
  if (existing.rows[0]?.id) {
    const balance = await getCreditLedgerBalance(args.userId, args.client);
    return { reserved: true, reservationId: String(existing.rows[0].id), availableBalance: balance };
  }

  const balance = await getCreditLedgerBalance(args.userId, args.client);
  const reserveAgg = await args.client.query(
    `SELECT COALESCE(SUM(amount), 0) AS reserved
       FROM credit_reservations
      WHERE user_id = $1
        AND status = 'reserved'
        AND expires_at > NOW()`,
    [args.userId],
  );
  const reserved = Math.max(0, Number(reserveAgg.rows?.[0]?.reserved || 0));
  const spendable = Math.max(0, balance - reserved);
  if (spendable < amount) {
    return { reserved: false, availableBalance: spendable };
  }

  const reservationId = randomUUID();
  await args.client.query(
    `INSERT INTO credit_reservations
       (id, user_id, amount, request_id, source, status, expires_at)
     VALUES ($1, $2, $3, $4, 'evidence', 'reserved', NOW() + ('300 seconds')::interval)`,
    [reservationId, args.userId, amount, args.requestId],
  );

  return { reserved: true, reservationId, availableBalance: Math.max(0, spendable - amount) };
}

async function commitPurchasedReservationInTransaction(args: {
  client: PoolClient;
  reservationId: string;
  userId: string;
  requestId: string;
  metadata?: Record<string, unknown>;
}): Promise<void> {
  const lock = await args.client.query(
    `SELECT id, amount, status
       FROM credit_reservations
      WHERE id = $1 AND user_id = $2
      FOR UPDATE`,
    [args.reservationId, args.userId],
  );
  const row = lock.rows[0];
  if (!row) return;
  if (String(row.status) === 'committed') return;
  if (String(row.status) !== 'reserved') {
    throw new Error(`Purchased credit reservation ${args.reservationId} is not reservable`);
  }

  const amount = Math.max(0, Number(row.amount || 0));
  if (amount > 0) {
    await appendCreditLedgerEvent({
      userId: args.userId,
      type: 'consume',
      delta: -amount,
      source: 'gateway',
      requestId: args.requestId,
      metadata: args.metadata || {},
      client: args.client,
    });
  }

  await args.client.query(
    `UPDATE credit_reservations
        SET status = 'committed', committed_at = NOW(), updated_at = NOW()
      WHERE id = $1`,
    [args.reservationId],
  );
}

async function releasePurchasedReservationInTransaction(args: {
  client: PoolClient;
  reservationId: string;
}): Promise<void> {
  await args.client.query(
    `UPDATE credit_reservations
        SET status = 'released', released_at = NOW(), updated_at = NOW()
      WHERE id = $1 AND status = 'reserved'`,
    [args.reservationId],
  );
}

async function insertEvidenceCreditLedgerEntry(
  client: PoolClient,
  input: Omit<EvidenceCreditLedgerEntry, 'id' | 'created_at'>,
): Promise<EvidenceCreditLedgerEntry> {
  const insert = await client.query(
    `INSERT INTO evidence_credit_ledger (
       workspace_id,
       user_id,
       audit_id,
       evidence_entry_id,
       event_type,
       source_type,
       quantity,
       multiplier,
       final_cost,
       included_credit_amount,
       purchased_credit_amount,
       purchased_credit_reservation_id,
       funding_source,
       billing_period,
       idempotency_key,
       reservation_key
     ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
     ON CONFLICT (workspace_id, idempotency_key) DO NOTHING
     RETURNING *`,
    [
      input.workspace_id,
      input.user_id,
      input.audit_id,
      input.evidence_entry_id,
      input.event_type,
      input.source_type,
      input.quantity,
      input.multiplier,
      input.final_cost,
      input.included_credit_amount ?? null,
      input.purchased_credit_amount ?? null,
      input.purchased_credit_reservation_id ?? null,
      input.funding_source ?? null,
      input.billing_period,
      input.idempotency_key,
      input.reservation_key,
    ],
  );

  if (insert.rows[0]) {
    const row = insert.rows[0];
    return {
      ...row,
      created_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    } as EvidenceCreditLedgerEntry;
  }

  const existing = await client.query(
    `SELECT *
       FROM evidence_credit_ledger
      WHERE workspace_id = $1 AND idempotency_key = $2
      LIMIT 1`,
    [input.workspace_id, input.idempotency_key],
  );
  const row = existing.rows[0];
  if (!row) {
    throw new Error(`Failed to persist evidence credit ledger entry for ${input.idempotency_key}`);
  }
  return {
    ...row,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  } as EvidenceCreditLedgerEntry;
}

async function getOutstandingReservedEvidenceCredits(args: {
  workspaceId: string;
  billingPeriod: string;
  client: PoolClient;
}): Promise<number> {
  const { rows } = await args.client.query(
    `SELECT COALESCE(SUM(COALESCE(r.included_credit_amount, r.final_cost)), 0)::int AS reserved
       FROM evidence_credit_ledger r
      WHERE r.workspace_id = $1
        AND r.billing_period = $2
        AND r.event_type = 'RESERVE'
        AND NOT EXISTS (
          SELECT 1
            FROM evidence_credit_ledger x
           WHERE x.workspace_id = r.workspace_id
             AND x.reservation_key = r.reservation_key
             AND x.event_type IN ('COMMIT', 'RELEASE', 'REFUND')
        )`,
    [args.workspaceId, args.billingPeriod],
  );
  return Math.max(0, Number(rows[0]?.reserved || 0));
}

async function getOpenEvidenceReservationCount(args: {
  workspaceId: string;
  client: PoolClient;
}): Promise<number> {
  const { rows } = await args.client.query(
    `SELECT COUNT(*)::int AS count
       FROM evidence_credit_ledger r
      WHERE r.workspace_id = $1
        AND r.event_type = 'RESERVE'
        AND NOT EXISTS (
          SELECT 1
            FROM evidence_credit_ledger x
           WHERE x.workspace_id = r.workspace_id
             AND x.reservation_key = r.reservation_key
             AND x.event_type IN ('COMMIT', 'RELEASE', 'REFUND')
        )`,
    [args.workspaceId],
  );
  return Math.max(0, Number(rows[0]?.count || 0));
}

async function getEvidenceRequestsLastHour(args: {
  workspaceId: string;
  client: PoolClient;
}): Promise<number> {
  const { rows } = await args.client.query(
    `SELECT COUNT(*)::int AS count
       FROM evidence_credit_ledger
      WHERE workspace_id = $1
        AND event_type = 'RESERVE'
        AND created_at >= NOW() - INTERVAL '1 hour'`,
    [args.workspaceId],
  );
  return Math.max(0, Number(rows[0]?.count || 0));
}

async function getLedgerEntryByReservation(args: {
  workspaceId: string;
  reservationKey: string;
  eventType: EvidenceCreditLedgerEventType;
  client: PoolClient;
}): Promise<EvidenceCreditLedgerEntry | null> {
  const { rows } = await args.client.query(
    `SELECT *
       FROM evidence_credit_ledger
      WHERE workspace_id = $1
        AND reservation_key = $2
        AND event_type = $3
      ORDER BY created_at ASC
      LIMIT 1`,
    [args.workspaceId, args.reservationKey, args.eventType],
  );
  const row = rows[0];
  if (!row) return null;
  return {
    ...row,
    created_at: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
  } as EvidenceCreditLedgerEntry;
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
    const normalizedPlanKey = normalizePlanKey(subscription.plan_key);
    return deriveUsagePeriod({
      planKey: normalizedPlanKey,
      interval: String(subscription.billing_interval || 'monthly') as BillingInterval,
      currentPeriodStart: subscription.current_period_start,
      currentPeriodEnd: subscription.current_period_end,
    });
  }
  const ownerPlan = await resolveOwnerPlanFromTier(ownerUserId);
  return deriveUsagePeriod({ planKey: ownerPlan });
}

function mergePlanFeatures<T extends Record<string, unknown>>(a: T, b: T): T {
  const out: Record<string, unknown> = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = Boolean(out[k]) || Boolean(v);
  return out as T;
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
    planKey = normalizePlanKey(subscription.plan_key);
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

  // Plan the workspace is on before a ScoreFix purchase takes over planKey.
  // Used to keep subscription features (see `features` below).
  const subscriptionPlanKey: PlanKey = planKey;

  if (scorefix) {
    planKey = 'scorefix';
    status = 'active';
    billingInterval = 'one_time';
    periodArgs = { planKey, interval: 'one_time', currentPeriodStart: scorefix.purchased_at, currentPeriodEnd: scorefix.expires_at };
  }

  const plan = CANONICAL_BILLING_PLANS[planKey] ?? CANONICAL_BILLING_PLANS.observer;
  const period = deriveUsagePeriod(periodArgs);
  const usedAudits = await countAuditsInPeriod(ownerUserId, period);
  const evidenceCreditLimit = Number((plan as any).evidenceCreditLimit ?? plan.auditLimit ?? 0);
  const usedEvidenceCredits = await countWorkspaceUsageInPeriod({
    workspaceId,
    usageKey: EVIDENCE_CREDIT_USAGE_KEY,
    period,
  });
  const purchasedEvidenceCreditsRemaining = await getCreditLedgerBalance(ownerUserId);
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
    purchasedEvidenceCreditsRemaining,
    evidenceUsageBreakdown,
    resetAt: period.end.toISOString(),
    // A ScoreFix purchase used to replace the subscription's features, so a
    // Signal subscriber who bought ScoreFix lost competitor analysis, citation
    // tests, triple-check, etc. and got 403s on every feature-gated route.
    // Keep both: subscription features OR ScoreFix features.
    features:
      scorefix && subscriptionPlanKey !== 'observer'
        ? mergePlanFeatures(
            (CANONICAL_BILLING_PLANS[subscriptionPlanKey] ?? CANONICAL_BILLING_PLANS.observer).features,
            plan.features,
          )
        : plan.features,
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

export async function reserveEvidenceCredits(args: {
  workspaceId: string;
  userId: string;
  auditId?: string | null;
  evidenceEntryId?: string | null;
  meter: EvidenceCreditMeter;
  quantity: number;
  multiplier: number;
  finalCost?: number;
  reservationKey: string;
  idempotencyKey: string;
}): Promise<EvidenceCreditReservation> {
  const quantity = Math.max(1, Math.ceil(Number(args.quantity) || 1));
  const multiplier = Math.max(1, Math.ceil(Number(args.multiplier) || 1));
  const finalCost = Math.max(1, Math.ceil(Number(args.finalCost ?? quantity * multiplier) || 1));
  const entitlementsBefore = await getWorkspaceEntitlements(args.workspaceId);
  const period: BillingPeriod = {
    start: new Date(entitlementsBefore.periodStart),
    end: new Date(entitlementsBefore.periodEnd),
    interval: entitlementsBefore.billingInterval,
    source: 'subscription_period',
  };
  const billingPeriod = buildBillingPeriodKey(period);

  const reserveEntry = await executeTransaction(async (client) => {
    await lockEvidenceCreditLedger(client, args.workspaceId);

    const existingReserve = await getLedgerEntryByReservation({
      workspaceId: args.workspaceId,
      reservationKey: args.reservationKey,
      eventType: 'RESERVE',
      client,
    });
    const existingRefund = await getLedgerEntryByReservation({
      workspaceId: args.workspaceId,
      reservationKey: args.reservationKey,
      eventType: 'REFUND',
      client,
    });
    const existingRelease = await getLedgerEntryByReservation({
      workspaceId: args.workspaceId,
      reservationKey: args.reservationKey,
      eventType: 'RELEASE',
      client,
    });
    if (existingRefund) {
      throw new EntitlementError(409, 'FEATURE_LOCKED', 'Reservation key is closed after refund; retry with a new idempotency key', {
        reservationKey: args.reservationKey,
        refundedAt: existingRefund.created_at,
      });
    }
    if (existingRelease) {
      throw new EntitlementError(409, 'FEATURE_LOCKED', 'Reservation key is closed after release; retry with a new idempotency key', {
        reservationKey: args.reservationKey,
        releasedAt: existingRelease.created_at,
      });
    }
    if (existingReserve) {
      return existingReserve;
    }

    const usedCommitted = await countWorkspaceUsageInPeriod({
      workspaceId: args.workspaceId,
      usageKey: EVIDENCE_CREDIT_USAGE_KEY,
      period,
      db: client,
    });
    const openReservations = await getOpenEvidenceReservationCount({ workspaceId: args.workspaceId, client });
    const requestsLastHour = await getEvidenceRequestsLastHour({ workspaceId: args.workspaceId, client });
    const concurrencyLimit = EVIDENCE_CONCURRENCY_LIMIT_BY_TIER[entitlementsBefore.planKey] ?? 0;
    const hourlyLimit = EVIDENCE_RATE_LIMIT_PER_HOUR_BY_TIER[entitlementsBefore.planKey] ?? 0;
    if (concurrencyLimit > 0 && openReservations >= concurrencyLimit) {
      throw new EntitlementError(429, 'FEATURE_LOCKED', 'Concurrent evidence extraction limit reached', {
        workspaceId: args.workspaceId,
        currentPlan: entitlementsBefore.planKey,
        concurrentOpenJobs: openReservations,
        concurrencyLimit,
      });
    }
    if (hourlyLimit > 0 && requestsLastHour >= hourlyLimit) {
      throw new EntitlementError(429, 'FEATURE_LOCKED', 'Hourly evidence extraction rate limit reached', {
        workspaceId: args.workspaceId,
        currentPlan: entitlementsBefore.planKey,
        requestsLastHour,
        hourlyLimit,
      });
    }
    const reservedOpen = await getOutstandingReservedEvidenceCredits({
      workspaceId: args.workspaceId,
      billingPeriod,
      client,
    });

    const remainingIncluded = Math.max(0, entitlementsBefore.evidenceCreditLimit - usedCommitted - reservedOpen);
    const includedCreditAmount = Math.min(finalCost, remainingIncluded);
    const purchasedCreditAmount = Math.max(0, finalCost - includedCreditAmount);
    let purchasedReservationId: string | null = null;

    if (purchasedCreditAmount > 0) {
      const purchasedReservation = await reservePurchasedCreditsInTransaction({
        client,
        userId: args.userId,
        amount: purchasedCreditAmount,
        requestId: `${args.reservationKey}:purchased`,
      });
      if (!purchasedReservation.reserved || !purchasedReservation.reservationId) {
        throw new EntitlementError(402, 'QUOTA_EXCEEDED', 'Evidence credit quota exceeded', {
          metric: 'evidence_credits_monthly',
          currentPlan: entitlementsBefore.planKey,
          limit: entitlementsBefore.evidenceCreditLimit,
          used: usedCommitted,
          reserved: reservedOpen,
          requested: finalCost,
          remaining: Math.max(0, entitlementsBefore.evidenceCreditLimit - usedCommitted - reservedOpen),
          purchasedCreditsRemaining: purchasedReservation.availableBalance,
          resetAt: entitlementsBefore.resetAt,
        });
      }
      purchasedReservationId = purchasedReservation.reservationId;
    }

    if (includedCreditAmount <= 0 && purchasedCreditAmount <= 0) {
      throw new EntitlementError(402, 'QUOTA_EXCEEDED', 'Evidence credit quota exceeded', {
        metric: 'evidence_credits_monthly',
        currentPlan: entitlementsBefore.planKey,
        limit: entitlementsBefore.evidenceCreditLimit,
        used: usedCommitted,
        reserved: reservedOpen,
        requested: finalCost,
        remaining: Math.max(0, entitlementsBefore.evidenceCreditLimit - usedCommitted - reservedOpen),
        resetAt: entitlementsBefore.resetAt,
      });
    }

    return insertEvidenceCreditLedgerEntry(client, {
      workspace_id: args.workspaceId,
      user_id: args.userId,
      audit_id: args.auditId ?? null,
      evidence_entry_id: args.evidenceEntryId ?? null,
      event_type: 'RESERVE',
      source_type: meterToLedgerSourceType(args.meter),
      quantity,
      multiplier,
      final_cost: finalCost,
      included_credit_amount: includedCreditAmount,
      purchased_credit_amount: purchasedCreditAmount,
      purchased_credit_reservation_id: purchasedReservationId,
      funding_source:
        includedCreditAmount > 0 && purchasedCreditAmount > 0
          ? 'mixed'
          : purchasedCreditAmount > 0
            ? 'purchased'
            : 'included',
      billing_period: billingPeriod,
      idempotency_key: args.idempotencyKey,
      reservation_key: args.reservationKey,
    });
  });

  return {
    reservationKey: args.reservationKey,
    reserveEntry,
    entitlements: await getWorkspaceEntitlements(args.workspaceId),
  };
}

export async function commitEvidenceCreditReservation(args: {
  workspaceId: string;
  userId: string;
  reservationKey: string;
  idempotencyKey: string;
  evidenceEntryId?: string | null;
  auditId?: string | null;
}): Promise<EvidenceCreditCommitResult> {
  const entitlementsBefore = await getWorkspaceEntitlements(args.workspaceId);
  const commitEntry = await executeTransaction(async (client) => {
    await lockEvidenceCreditLedger(client, args.workspaceId);

    const reserveEntry = await getLedgerEntryByReservation({
      workspaceId: args.workspaceId,
      reservationKey: args.reservationKey,
      eventType: 'RESERVE',
      client,
    });
    if (!reserveEntry) {
      throw new Error(`No RESERVE entry found for reservation ${args.reservationKey}`);
    }

    const existingCommit = await getLedgerEntryByReservation({
      workspaceId: args.workspaceId,
      reservationKey: args.reservationKey,
      eventType: 'COMMIT',
      client,
    });
    const existingRefund = await getLedgerEntryByReservation({
      workspaceId: args.workspaceId,
      reservationKey: args.reservationKey,
      eventType: 'REFUND',
      client,
    });
    const existingRelease = await getLedgerEntryByReservation({
      workspaceId: args.workspaceId,
      reservationKey: args.reservationKey,
      eventType: 'RELEASE',
      client,
    });
    if (existingRefund) {
      throw new EntitlementError(409, 'FEATURE_LOCKED', 'Reservation key was already refunded and cannot be committed again', {
        reservationKey: args.reservationKey,
        refundedAt: existingRefund.created_at,
      });
    }
    if (existingRelease) {
      throw new EntitlementError(409, 'FEATURE_LOCKED', 'Reservation key was already released and cannot be committed again', {
        reservationKey: args.reservationKey,
        releasedAt: existingRelease.created_at,
      });
    }
    if (existingCommit) {
      return existingCommit;
    }

    const commitEntry = await insertEvidenceCreditLedgerEntry(client, {
      workspace_id: args.workspaceId,
      user_id: args.userId,
      audit_id: args.auditId ?? reserveEntry.audit_id ?? null,
      evidence_entry_id: args.evidenceEntryId ?? reserveEntry.evidence_entry_id ?? null,
      event_type: 'COMMIT',
      source_type: reserveEntry.source_type,
      quantity: reserveEntry.quantity,
      multiplier: reserveEntry.multiplier,
      final_cost: reserveEntry.final_cost,
      billing_period: reserveEntry.billing_period,
      idempotency_key: args.idempotencyKey,
      reservation_key: args.reservationKey,
    });

    const [periodStart, periodEnd] = reserveEntry.billing_period.split('__');
    const includedCreditAmount = Math.max(0, Number(reserveEntry.included_credit_amount ?? reserveEntry.final_cost ?? 0));
    const purchasedCreditAmount = Math.max(0, Number(reserveEntry.purchased_credit_amount ?? 0));

    if (includedCreditAmount > 0) {
      await client.query(
        `INSERT INTO workspace_usage (id, workspace_id, usage_key, period_start, period_end, used_count, limit_count, source_plan_key)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (workspace_id, usage_key, period_start, period_end)
         DO UPDATE SET used_count = workspace_usage.used_count + EXCLUDED.used_count,
                       limit_count = EXCLUDED.limit_count,
                       source_plan_key = EXCLUDED.source_plan_key,
                       updated_at = NOW()`,
        [
          randomUUID(),
          args.workspaceId,
          EVIDENCE_CREDIT_USAGE_KEY,
          periodStart,
          periodEnd,
          includedCreditAmount,
          entitlementsBefore.evidenceCreditLimit,
          entitlementsBefore.planKey,
        ],
      );
    }

    if (purchasedCreditAmount > 0 && reserveEntry.purchased_credit_reservation_id) {
      await commitPurchasedReservationInTransaction({
        client,
        reservationId: reserveEntry.purchased_credit_reservation_id,
        userId: args.userId,
        requestId: `${args.reservationKey}:purchased:commit`,
        metadata: {
          workspaceId: args.workspaceId,
          auditId: args.auditId ?? reserveEntry.audit_id ?? null,
          evidenceEntryId: args.evidenceEntryId ?? reserveEntry.evidence_entry_id ?? null,
          reservationKey: args.reservationKey,
        },
      });
    }

    const meterUsageKey = `${EVIDENCE_METER_PREFIX}${ledgerSourceTypeToMeter(reserveEntry.source_type)}`;
    await client.query(
      `INSERT INTO workspace_usage (id, workspace_id, usage_key, period_start, period_end, used_count, limit_count, source_plan_key)
       VALUES ($1, $2, $3, $4, $5, $6, 0, $7)
       ON CONFLICT (workspace_id, usage_key, period_start, period_end)
       DO UPDATE SET used_count = workspace_usage.used_count + EXCLUDED.used_count,
                     source_plan_key = EXCLUDED.source_plan_key,
                     updated_at = NOW()`,
      [
        randomUUID(),
        args.workspaceId,
        meterUsageKey,
        entitlementsBefore.periodStart,
        entitlementsBefore.periodEnd,
        reserveEntry.quantity,
        entitlementsBefore.planKey,
      ],
    );

    return commitEntry;
  });

  return {
    reservationKey: args.reservationKey,
    commitEntry,
    entitlements: await getWorkspaceEntitlements(args.workspaceId),
  };
}

export async function releaseEvidenceCreditReservation(args: {
  workspaceId: string;
  userId: string;
  reservationKey: string;
  idempotencyKey: string;
  eventType?: 'RELEASE' | 'REFUND';
  auditId?: string | null;
  evidenceEntryId?: string | null;
}): Promise<EvidenceCreditReleaseResult> {
  const releaseEventType = args.eventType ?? 'RELEASE';
  const entitlementsBefore = await getWorkspaceEntitlements(args.workspaceId);
  const releaseEntry = await executeTransaction(async (client) => {
    await lockEvidenceCreditLedger(client, args.workspaceId);

    const reserveEntry = await getLedgerEntryByReservation({
      workspaceId: args.workspaceId,
      reservationKey: args.reservationKey,
      eventType: 'RESERVE',
      client,
    });
    if (!reserveEntry) {
      throw new Error(`No RESERVE entry found for reservation ${args.reservationKey}`);
    }

    const existing = await getLedgerEntryByReservation({
      workspaceId: args.workspaceId,
      reservationKey: args.reservationKey,
      eventType: releaseEventType,
      client,
    });
    if (existing) {
      return existing;
    }

    const releaseEntry = await insertEvidenceCreditLedgerEntry(client, {
      workspace_id: args.workspaceId,
      user_id: args.userId,
      audit_id: args.auditId ?? reserveEntry.audit_id ?? null,
      evidence_entry_id: args.evidenceEntryId ?? reserveEntry.evidence_entry_id ?? null,
      event_type: releaseEventType,
      source_type: reserveEntry.source_type,
      quantity: reserveEntry.quantity,
      multiplier: reserveEntry.multiplier,
      final_cost: reserveEntry.final_cost,
      billing_period: reserveEntry.billing_period,
      idempotency_key: args.idempotencyKey,
      reservation_key: args.reservationKey,
    });

    if (releaseEventType === 'REFUND') {
      const includedCreditAmount = Math.max(0, Number(reserveEntry.included_credit_amount ?? reserveEntry.final_cost ?? 0));
      const purchasedCreditAmount = Math.max(0, Number(reserveEntry.purchased_credit_amount ?? 0));

      if (includedCreditAmount > 0) {
        await client.query(
          `INSERT INTO workspace_usage (id, workspace_id, usage_key, period_start, period_end, used_count, limit_count, source_plan_key)
         VALUES ($1, $2, $3, $4, $5, 0, $6, $7)
         ON CONFLICT (workspace_id, usage_key, period_start, period_end)
         DO UPDATE SET used_count = GREATEST(workspace_usage.used_count - $8, 0),
                       limit_count = EXCLUDED.limit_count,
                       source_plan_key = EXCLUDED.source_plan_key,
                       updated_at = NOW()`,
          [
            randomUUID(),
            args.workspaceId,
            EVIDENCE_CREDIT_USAGE_KEY,
            entitlementsBefore.periodStart,
            entitlementsBefore.periodEnd,
            entitlementsBefore.evidenceCreditLimit,
            entitlementsBefore.planKey,
            includedCreditAmount,
          ],
        );
      }

      if (purchasedCreditAmount > 0) {
        await appendCreditLedgerEvent({
          userId: args.userId,
          type: 'refund',
          delta: purchasedCreditAmount,
          source: 'stripe',
          requestId: `${args.reservationKey}:purchased:refund`,
          metadata: {
            workspaceId: args.workspaceId,
            auditId: args.auditId ?? reserveEntry.audit_id ?? null,
            evidenceEntryId: args.evidenceEntryId ?? reserveEntry.evidence_entry_id ?? null,
            reservationKey: args.reservationKey,
            reason: 'evidence_credit_refund',
          },
          client,
        });
      }

      await client.query(
        `INSERT INTO workspace_usage (id, workspace_id, usage_key, period_start, period_end, used_count, limit_count, source_plan_key)
         VALUES ($1, $2, $3, $4, $5, 0, 0, $6)
         ON CONFLICT (workspace_id, usage_key, period_start, period_end)
         DO UPDATE SET used_count = GREATEST(workspace_usage.used_count - $7, 0),
                       source_plan_key = EXCLUDED.source_plan_key,
                       updated_at = NOW()`,
        [
          randomUUID(),
          args.workspaceId,
          `${EVIDENCE_METER_PREFIX}${ledgerSourceTypeToMeter(reserveEntry.source_type)}`,
          entitlementsBefore.periodStart,
          entitlementsBefore.periodEnd,
          entitlementsBefore.planKey,
          reserveEntry.quantity,
        ],
      );
    } else if (releaseEventType === 'RELEASE' && reserveEntry.purchased_credit_reservation_id) {
      await releasePurchasedReservationInTransaction({
        client,
        reservationId: reserveEntry.purchased_credit_reservation_id,
      });
    }

    return releaseEntry;
  });

  return {
    reservationKey: args.reservationKey,
    releaseEntry,
    entitlements: await getWorkspaceEntitlements(args.workspaceId),
  };
}

export async function consumeEvidenceCredits(
  workspaceId: string,
  amount = 1,
  opts?: { meter?: EvidenceCreditMeter; units?: number; userId?: string; auditId?: string | null; reservationKey?: string; idempotencyKey?: string },
): Promise<WorkspaceEntitlements> {
  const meter = opts?.meter ?? 'html_extraction';
  const quantity = Math.max(1, Math.ceil(Number(opts?.units || amount) || 1));
  const multiplier = quantity > 0 ? Math.max(1, Math.ceil((Number(amount) || 1) / quantity)) : 1;
  const reservationKey = opts?.reservationKey || `legacy:${workspaceId}:${meter}:${randomUUID()}`;
  const userId = String(opts?.userId || await resolveWorkspaceOwner(workspaceId) || '').trim();
  if (!userId) throw new EntitlementError(401, 'AUTH_REQUIRED', 'Workspace owner not found');
  const reserve = await reserveEvidenceCredits({
    workspaceId,
    userId,
    auditId: opts?.auditId ?? null,
    meter,
    quantity,
    multiplier,
    finalCost: Math.max(1, Math.ceil(Number(amount) || 1)),
    reservationKey,
    idempotencyKey: opts?.idempotencyKey || `${reservationKey}:reserve`,
  });
  const commit = await commitEvidenceCreditReservation({
    workspaceId,
    userId,
    reservationKey: reserve.reservationKey,
    auditId: opts?.auditId ?? null,
    idempotencyKey: `${reserve.reservationKey}:commit`,
  });
  return commit.entitlements;
}

export async function releaseEvidenceCredits(
  workspaceId: string,
  amount = 1,
  opts?: { meter?: EvidenceCreditMeter; units?: number; userId?: string; auditId?: string | null; reservationKey?: string; idempotencyKey?: string; eventType?: 'RELEASE' | 'REFUND' },
): Promise<WorkspaceEntitlements> {
  const userId = String(opts?.userId || await resolveWorkspaceOwner(workspaceId) || '').trim();
  if (!userId) throw new EntitlementError(401, 'AUTH_REQUIRED', 'Workspace owner not found');
  if (!opts?.reservationKey) {
    return getWorkspaceEntitlements(workspaceId);
  }
  const released = await releaseEvidenceCreditReservation({
    workspaceId,
    userId,
    reservationKey: opts.reservationKey,
    auditId: opts?.auditId ?? null,
    idempotencyKey: opts?.idempotencyKey || `${opts.reservationKey}:${opts?.eventType || 'RELEASE'}`.toLowerCase(),
    eventType: opts?.eventType || 'RELEASE',
  });
  return released.entitlements;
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
