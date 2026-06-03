/**
 * Tenant Context Service , AiVIS Cite Ledger Multi-Tenant Isolation Layer
 *
 * The canonical isolation primitive for all multi-tenant operations.
 * Every CCPR call, agent job, and DB write that touches user data
 * must carry a RuntimeContext produced by buildRuntimeContext().
 *
 * Isolation boundaries:
 *   DATA     → tenant_id column on all CCPR tables + RLS via app.current_tenant
 *   STATE    → Per-tenant domain state machine scoped to tenantId
 *   QUEUE    → Shared BullMQ queue + tenant partition key in every job payload
 *   EVENTS   → Tenant-scoped Redis streams (ai:events:{tenantId}) + global (ai:events:global)
 *   PRs      → assertCrossTenantGuard() in every PR worker loop iteration
 *   CACHE    → aivis:{tenantId}: key prefix in all Redis cache operations
 *
 * Isolation modes:
 *   shared  → observer/starter: userId === tenantId, single-instance limits
 *   hybrid  → alignment/signal: workspaceId if set, else userId
 *   strict  → agency: workspaceId is mandatory, hard DB isolation via RLS
 */

import { getPool } from './postgresql.js';
import type { CanonicalTier } from '../../../shared/types.js';

// ─── Isolation mode ───────────────────────────────────────────────────────────

export type TenantIsolationMode = 'strict' | 'hybrid' | 'shared';

function resolveIsolationMode(tier: CanonicalTier): TenantIsolationMode {
  if (tier === 'agency') return 'strict';
  if (tier === 'signal' || tier === 'alignment') return 'hybrid';
  return 'shared';
}

// ─── Tenant limits ────────────────────────────────────────────────────────────

export interface TenantLimits {
  scansPerDay: number;
  concurrentJobs: number;
  eventRetentionDays: number;
  /** CCPR loop cadence in milliseconds */
  ccprIntervalMs: number;
}

const TENANT_LIMITS_BY_TIER: Record<CanonicalTier, TenantLimits> = {
  observer:  { scansPerDay: 1,   concurrentJobs: 1,  eventRetentionDays: 7,  ccprIntervalMs: 300_000 },
  starter:   { scansPerDay: 3,   concurrentJobs: 2,  eventRetentionDays: 14, ccprIntervalMs: 300_000 },
  alignment: { scansPerDay: 10,  concurrentJobs: 4,  eventRetentionDays: 30, ccprIntervalMs: 120_000 },
  signal:    { scansPerDay: 30,  concurrentJobs: 10, eventRetentionDays: 60, ccprIntervalMs: 30_000  },
  agency:    { scansPerDay: 100, concurrentJobs: 50, eventRetentionDays: 90, ccprIntervalMs: 60_000  },
  scorefix:  { scansPerDay: 15,  concurrentJobs: 5,  eventRetentionDays: 30, ccprIntervalMs: 120_000 },
};

export function getTenantLimits(tier: CanonicalTier): TenantLimits {
  return TENANT_LIMITS_BY_TIER[tier] ?? TENANT_LIMITS_BY_TIER.observer;
}

// ─── Runtime Context ──────────────────────────────────────────────────────────

export interface RuntimeContext {
  /** Isolation root , workspaceId for agency plans, userId otherwise */
  tenantId: string;
  /** Authenticated user (always the individual performing the action) */
  userId: string;
  /** Target domain for this operation (may be empty for non-domain calls) */
  domainId: string;
  tier: CanonicalTier;
  isolationMode: TenantIsolationMode;
  limits: TenantLimits;
  /** Redis cache key prefix: `aivis:{tenantId}:` */
  cachePrefix: string;
  /** BullMQ job partition key: `{tenantId}:{tier}` */
  queuePartitionKey: string;
  /** Tenant-scoped Redis event stream: `ai:events:{tenantId}` */
  eventStreamKey: string;
}

/**
 * Build a RuntimeContext from auth identity.
 * workspaceId is the agency-tier isolation boundary; falls back to userId
 * so single-user plans always have tenantId === userId.
 */
export function buildRuntimeContext(opts: {
  userId: string;
  tier: CanonicalTier | string;
  workspaceId?: string | null;
  domainId?: string;
}): RuntimeContext {
  const tier = (opts.tier ?? 'observer') as CanonicalTier;
  const tenantId = opts.workspaceId ?? opts.userId;
  const domainId = opts.domainId ?? '';
  const limits = getTenantLimits(tier);

  return {
    tenantId,
    userId: opts.userId,
    domainId,
    tier,
    isolationMode: resolveIsolationMode(tier),
    limits,
    cachePrefix: `aivis:${tenantId}:`,
    queuePartitionKey: `${tenantId}:${tier}`,
    eventStreamKey: `ai:events:${tenantId}`,
  };
}

// ─── DB isolation wrapper ─────────────────────────────────────────────────────

// UUID or short alphanumeric slug , nothing else passes
const SAFE_TENANT_ID_RE = /^[0-9a-f-]{8,36}$|^[a-zA-Z0-9_-]{1,64}$/i;

function assertSafeTenantIdInternal(id: string): string {
  if (!id || !SAFE_TENANT_ID_RE.test(id)) {
    throw new Error(`[TenantContext] Unsafe tenantId rejected: ${JSON.stringify(id)}`);
  }
  return id;
}

/**
 * Execute fn within a PostgreSQL tenant context.
 * Sets `app.current_tenant` (transaction-local, is_local=true) to enable RLS
 * on CCPR tables. is_local=true means the setting is scoped to the current
 * transaction only , never bleeds across PgBouncer pool connections.
 */
export async function withTenant<T>(ctx: RuntimeContext, fn: () => Promise<T>): Promise<T> {
  const pool = getPool();
  const safeTenantId = assertSafeTenantIdInternal(ctx.tenantId);
  await pool.query('SELECT set_config($1, $2, true)', ['app.current_tenant', safeTenantId]);
  return fn();
}

// ─── Cross-tenant guard ───────────────────────────────────────────────────────

/**
 * Hard guard: reject any job whose tenant differs from the current context.
 * Call this in every worker loop before touching job data.
 * Fail loud, fail safe , never silently process another tenant's data.
 *
 * Note: If jobTenantId is null/undefined (legacy jobs pre-dating tenant_id),
 * the guard passes through. Enforce schema migration to populate tenant_id
 * before relying on this guard for all jobs.
 */
export function assertCrossTenantGuard(
  ctxTenantId: string,
  jobTenantId: string | null | undefined,
  label = 'operation',
): void {
  if (!jobTenantId) return; // legacy records without tenant_id pass through
  if (ctxTenantId !== jobTenantId) {
    throw new Error(
      `[TenantContext] Cross-tenant violation in ${label}: ` +
      `ctx.tenantId=${ctxTenantId} job.tenantId=${jobTenantId}`,
    );
  }
}

// ─── Usage emission ───────────────────────────────────────────────────────────

export type TenantUsageAction =
  | 'CITATION_SIMULATION'
  | 'CCPR_TICK'
  | 'SCAN_STARTED'
  | 'PR_OPENED'
  | 'RESCAN_COMPLETED'
  | 'CITATION_DROP_DETECTED'
  | 'CONTINUOUS_MODE_ENABLED'
  | 'CONTINUOUS_MODE_DISABLED';

/**
 * Fire-and-forget usage event for billing isolation and tier enforcement.
 * Writes to tenant_usage_events table. Never throws , failures logged only.
 */
export function emitTenantUsage(
  ctx: RuntimeContext,
  action: TenantUsageAction,
  units = 1,
): void {
  getPool()
    .query(
      `INSERT INTO tenant_usage_events (tenant_id, user_id, action, units, event_at)
       VALUES ($1, $2, $3, $4, NOW())`,
      [ctx.tenantId, ctx.userId, action, units],
    )
    .catch((err: unknown) => {
      console.warn('[TenantUsage] emit failed (non-fatal):', (err as Error).message);
    });
}

// ─── Usage table bootstrap ────────────────────────────────────────────────────

let _usageTableReady = false;

export async function ensureTenantUsageTable(): Promise<void> {
  if (_usageTableReady) return;
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS tenant_usage_events (
      id        BIGSERIAL PRIMARY KEY,
      tenant_id TEXT NOT NULL,
      user_id   TEXT NOT NULL,
      action    TEXT NOT NULL,
      units     INT  NOT NULL DEFAULT 1,
      event_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_tenant_usage_tenant_at
      ON tenant_usage_events(tenant_id, event_at DESC)
  `);
  _usageTableReady = true;
}

// ─── Tenant job payload ───────────────────────────────────────────────────────

export interface TenantJobPayload {
  tenantId: string;
  userId: string;
  queuePartitionKey: string;
  jobType: string;
}

/**
 * Wrap any job data with tenant partition metadata.
 * Workers MUST call assertCrossTenantGuard() before processing the job.
 */
export function createTenantJob<T extends Record<string, unknown>>(
  ctx: RuntimeContext,
  jobType: string,
  data: T,
): TenantJobPayload & T {
  return {
    tenantId: ctx.tenantId,
    userId: ctx.userId,
    queuePartitionKey: ctx.queuePartitionKey,
    jobType,
    ...data,
  };
}

