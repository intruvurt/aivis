/**
 * Citation Control Plane Runtime (CCPR)
 *
 * Unifies the full visibility repair loop into one always-on orchestration layer:
 *
 *   DOMAIN → OBSERVE → SCORE → DECIDE → PATCH → DEPLOY → VERIFY → LEARN → REPEAT
 *
 * Architecture:
 *  - Event bus: Redis Streams (`ai:visibility:events`) when available,
 *               in-process EventEmitter fallback otherwise.
 *  - Domain state machine: HEALTHY | DEGRADED | REPAIRING | RECOVERING | IMPROVED
 *  - Live tick feed: SSE via sseHub (pushToUser + pushToAll)
 *  - Persistent state + event log in Postgres (survives restarts, multi-instance safe)
 *
 * Integration points (outbound):
 *  - citationScheduler     → publishCCPREvent('CITATION_DROP_DETECTED')
 *  - autoScoreFixService   → publishCCPREvent('PR_OPENED') + publishCCPREvent('RESCAN_COMPLETED')
 *  - prWorker              → publishCCPREvent('PR_OPENED')
 *  - GitHub webhook        → publishCCPREvent('PR_MERGED')
 *
 * The CCPR does NOT replace existing services.
 * It is a read/react layer that listens to events and emits ticks.
 */

import { EventEmitter } from 'events';
import { createHmac, randomUUID } from 'crypto';
import { getPool } from './postgresql.js';
import { getRedis } from '../infra/redis.js';
import { pushToUser, pushToAll } from './sseHub.js';
import { runWithDistributedLock } from './distributedLock.js';
import { assertCrossTenantGuard } from './tenantContext.js';

// ─── Event Types ──────────────────────────────────────────────────────────────

export type CCPREventType =
  | 'SCAN_STARTED'
  | 'CITATION_DROP_DETECTED'
  | 'RULE_FAILURE'
  | 'PATCH_GENERATED'
  | 'PR_OPENED'
  | 'PR_MERGED'
  | 'RESCAN_COMPLETED'
  | 'REVALIDATION_UPDATED'
  | 'DOMAIN_STATE_CHANGED'
  | 'CONTINUOUS_MODE_ENABLED'
  | 'CONTINUOUS_MODE_DISABLED';

export interface CCPREvent {
  id: string;
  type: CCPREventType;
  domainId: string;   // normalized URL / domain key
  userId: string;
  /** Isolation root, workspaceId for agency plans, userId otherwise */
  tenantId: string;
  ts: string;         // ISO-8601
  payload: Record<string, unknown>;
}

// ─── Domain State Machine ─────────────────────────────────────────────────────

export type DomainCitationState =
  | 'HEALTHY'
  | 'DEGRADED'
  | 'REPAIRING'
  | 'RECOVERING'
  | 'IMPROVED';

export interface DomainStateRecord {
  domainId: string;
  userId: string;
  state: DomainCitationState;
  continuousModeEnabled: boolean;
  lastCitationScore: number | null;
  lastEventType: CCPREventType | null;
  lastEventAt: string | null;
  scoreBeforeRepair: number | null;
  scoreAfterRepair: number | null;
  currentJobId: string | null;
  updatedAt: string;
}

// ─── Tick (live feed payload) ─────────────────────────────────────────────────

export interface CCPRTick {
  domainId: string;
  label: string;
  status: DomainCitationState;
  score: number | null;
  delta: number | null;
  eventType: CCPREventType;
  ts: string;
}

// ─── Internal event bus ───────────────────────────────────────────────────────

const _localBus = new EventEmitter();
_localBus.setMaxListeners(500);

/** Legacy global stream, kept for backward compat with existing consumers */
const STREAM_KEY = 'ai:visibility:events';
/** New canonical aggregate stream, all tenants, used by the consumer loop */
const GLOBAL_STREAM_KEY = 'ai:events:global';
/** Per-tenant stream prefix, ai:events:{tenantId} */
const TENANT_STREAM_PREFIX = 'ai:events';
const CONSUMER_GROUP = 'ccpr-consumer-group';
const CONSUMER_NAME = `ccpr-worker-${process.pid}`;
const BLOCK_MS = 2_000;
const LOOP_INTERVAL_MS = 5_000;

let _loopRunning = false;
let _loopTimer: ReturnType<typeof setInterval> | null = null;

// ─── DB bootstrap ─────────────────────────────────────────────────────────────

let _tableReady = false;

async function ensureTablesReady(): Promise<void> {
  if (_tableReady) return;
  const pool = getPool();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ccpr_domain_states (
      id          TEXT PRIMARY KEY DEFAULT gen_random_uuid()::TEXT,
      domain_id   TEXT NOT NULL,
      user_id     TEXT NOT NULL,
      state       TEXT NOT NULL DEFAULT 'HEALTHY',
      continuous_mode_enabled BOOLEAN NOT NULL DEFAULT false,
      last_citation_score     FLOAT,
      last_event_type         TEXT,
      last_event_at           TIMESTAMPTZ,
      score_before_repair     FLOAT,
      score_after_repair      FLOAT,
      current_job_id          TEXT,
      updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE(domain_id, user_id)
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_ccpr_states_user
      ON ccpr_domain_states(user_id, updated_at DESC)
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS ccpr_events (
      id         TEXT PRIMARY KEY,
      domain_id  TEXT NOT NULL,
      user_id    TEXT NOT NULL,
      event_type TEXT NOT NULL,
      payload    JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_ccpr_events_domain
      ON ccpr_events(domain_id, user_id, created_at DESC)
  `);

  // ── tenant_id migration (idempotent) ───────────────────────────────────────
  await pool.query(`
    ALTER TABLE ccpr_domain_states
      ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT ''
  `);
  await pool.query(`
    UPDATE ccpr_domain_states SET tenant_id = user_id WHERE tenant_id = ''
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_ccpr_states_tenant
      ON ccpr_domain_states(tenant_id, updated_at DESC)
  `);

  await pool.query(`
    ALTER TABLE ccpr_events
      ADD COLUMN IF NOT EXISTS tenant_id TEXT NOT NULL DEFAULT ''
  `);
  await pool.query(`
    UPDATE ccpr_events SET tenant_id = user_id WHERE tenant_id = ''
  `);

  // ── RLS for CCPR tables ────────────────────────────────────────────────────
  // Server uses service-role (RLS bypassed intentionally per AGENTS.md).
  // RLS is a safety layer for direct client connections.
  await pool.query(`ALTER TABLE ccpr_domain_states ENABLE ROW LEVEL SECURITY`).catch((err: unknown) => {
    console.error('[CCPR] Failed to enable RLS on ccpr_domain_states', err);
    throw err;
  });
  await pool.query(`
    DO $$ BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE tablename = 'ccpr_domain_states' AND policyname = 'ccpr_tenant_isolation'
      ) THEN
        CREATE POLICY ccpr_tenant_isolation ON ccpr_domain_states
          USING (tenant_id = NULLIF(current_setting('app.current_tenant', true), ''));
      END IF;
    END $$
  `).catch((err: unknown) => {
    console.error('[CCPR] Failed to enforce RLS tenant policy for ccpr_domain_states', err);
    throw err;
  });

  _tableReady = true;
}

// ─── Event publishing ─────────────────────────────────────────────────────────

/**
 * Publish a CCPR event to the Redis Stream (if available) and the local bus.
 * Non-blocking, failures are logged but never thrown.
 */
export function publishCCPREvent(
  type: CCPREventType,
  domainId: string,
  userId: string,
  payload: Record<string, unknown> = {},
): void {
  // tenantId can be passed in payload for workspace-isolated plans;
  // defaults to userId so single-user plans have tenantId === userId.
  const tenantId = (payload.tenantId as string | undefined) ?? userId;

  const event: CCPREvent = {
    id: `ccpr_${new Date().getTime()}_${randomUUID().slice(0, 8)}`,
    type,
    domainId,
    userId,
    tenantId,
    ts: new Date().toISOString(),
    payload,
  };

  // Persist to DB + Redis streams (fire-and-forget with structured failure telemetry)
  const publishTasks: Array<Promise<unknown>> = [persistEventRecord(event)];

  // Local bus, always fires (in-process, zero latency)
  _localBus.emit('event', event);

  // Redis Streams, fires when Redis is available (cross-process, durable)
  const redis = getRedis();
  if (redis) {
    const serialized = JSON.stringify(event);
    const tenantKey = `${TENANT_STREAM_PREFIX}:${tenantId}`;
    const TENANT_STREAM_TTL_SECONDS = 7 * 24 * 60 * 60; // 7 days
    publishTasks.push(
      // Publish to tenant-scoped stream — capped + TTL so inactive tenant keys expire.
      redis.xadd(tenantKey, 'MAXLEN', '~', '5000', '*', 'event', serialized)
        .then(() => redis.expire(tenantKey, TENANT_STREAM_TTL_SECONDS)),
      // Publish to aggregate global stream (ai:events:global) for platform analytics
      redis.xadd(GLOBAL_STREAM_KEY, 'MAXLEN', '~', '10000', '*', 'event', serialized),
      // Legacy stream, backward compat with any existing consumers
      redis.xadd(STREAM_KEY, 'MAXLEN', '~', '5000', '*', 'event', serialized),
    );
  }

  void Promise.allSettled(publishTasks).then((results) => {
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        console.error('[CCPR] Event publish step failed', {
          eventId: event.id,
          eventType: event.type,
          domainId: event.domainId,
          tenantId: event.tenantId,
          stepIndex: index,
          reason: result.reason instanceof Error ? result.reason.message : String(result.reason),
        });
      }
    });
  });
}

async function persistEventRecord(event: CCPREvent): Promise<void> {
  const pool = getPool();
  await pool.query(
    `INSERT INTO ccpr_events (id, domain_id, user_id, tenant_id, event_type, payload, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (id) DO NOTHING`,
    [event.id, event.domainId, event.userId, event.tenantId, event.type, JSON.stringify(event.payload), event.ts],
  );
}

// ─── Domain state helpers ─────────────────────────────────────────────────────

export async function getDomainState(
  domainId: string,
  userId: string,
  tenantId: string = userId,
): Promise<DomainStateRecord | null> {
  try {
    await ensureTablesReady();
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT domain_id, user_id, state, continuous_mode_enabled,
              last_citation_score, last_event_type, last_event_at,
              score_before_repair, score_after_repair, current_job_id, updated_at
       FROM ccpr_domain_states
       WHERE domain_id = $1 AND user_id = $2 AND tenant_id = $3
       LIMIT 1`,
      [domainId, userId, tenantId],
    );
    if (!rows.length) return null;
    const r = rows[0];
    return {
      domainId: r.domain_id,
      userId: r.user_id,
      state: r.state as DomainCitationState,
      continuousModeEnabled: Boolean(r.continuous_mode_enabled),
      lastCitationScore: r.last_citation_score != null ? Number(r.last_citation_score) : null,
      lastEventType: r.last_event_type ?? null,
      lastEventAt: r.last_event_at?.toISOString?.() ?? r.last_event_at ?? null,
      scoreBeforeRepair: r.score_before_repair != null ? Number(r.score_before_repair) : null,
      scoreAfterRepair: r.score_after_repair != null ? Number(r.score_after_repair) : null,
      currentJobId: r.current_job_id ?? null,
      updatedAt: r.updated_at?.toISOString?.() ?? r.updated_at,
    };
  } catch (err: unknown) {
    console.error('[CCPR] getDomainState failed', { domainId, userId, error: (err as Error).message });
    return null;
  }
}

export async function transitionDomainState(
  domainId: string,
  userId: string,
  newState: DomainCitationState,
  meta: {
    lastEventType?: CCPREventType;
    lastCitationScore?: number;
    scoreBeforeRepair?: number;
    scoreAfterRepair?: number;
    currentJobId?: string | null;
  } = {},
): Promise<void> {
  try {
    await ensureTablesReady();
    const pool = getPool();
    await pool.query(
      `INSERT INTO ccpr_domain_states
         (domain_id, user_id, state, last_event_type, last_event_at,
          last_citation_score, score_before_repair, score_after_repair, current_job_id, updated_at)
       VALUES ($1,$2,$3,$4,NOW(),$5,$6,$7,$8,NOW())
       ON CONFLICT (domain_id, user_id) DO UPDATE
         SET state              = EXCLUDED.state,
             last_event_type    = EXCLUDED.last_event_type,
             last_event_at      = EXCLUDED.last_event_at,
             last_citation_score = COALESCE(EXCLUDED.last_citation_score, ccpr_domain_states.last_citation_score),
             score_before_repair = COALESCE(EXCLUDED.score_before_repair, ccpr_domain_states.score_before_repair),
             score_after_repair  = COALESCE(EXCLUDED.score_after_repair, ccpr_domain_states.score_after_repair),
             current_job_id      = COALESCE(EXCLUDED.current_job_id, ccpr_domain_states.current_job_id),
             updated_at          = NOW()`,
      [
        domainId,
        userId,
        newState,
        meta.lastEventType ?? null,
        meta.lastCitationScore ?? null,
        meta.scoreBeforeRepair ?? null,
        meta.scoreAfterRepair ?? null,
        meta.currentJobId ?? null,
      ],
    );
  } catch (err: unknown) {
    console.warn('[CCPR] transitionDomainState failed:', (err as Error).message);
  }
}

export async function enableContinuousMonitoring(
  domainId: string,
  userId: string,
  tenantId?: string,
): Promise<void> {
  await ensureTablesReady();
  const effectiveTenantId = tenantId ?? userId;
  const pool = getPool();
  await pool.query(
    `INSERT INTO ccpr_domain_states (domain_id, user_id, tenant_id, continuous_mode_enabled, updated_at)
     VALUES ($1,$2,$3,true,NOW())
     ON CONFLICT (domain_id, user_id) DO UPDATE
       SET continuous_mode_enabled = true, tenant_id = EXCLUDED.tenant_id, updated_at = NOW()`,
    [domainId, userId, effectiveTenantId],
  );
  publishCCPREvent('CONTINUOUS_MODE_ENABLED', domainId, userId, { tenantId: effectiveTenantId });
}

export async function disableContinuousMonitoring(
  domainId: string,
  userId: string,
  tenantId?: string,
): Promise<void> {
  await ensureTablesReady();
  const pool = getPool();
  await pool.query(
    `UPDATE ccpr_domain_states
     SET continuous_mode_enabled = false, updated_at = NOW()
     WHERE domain_id = $1 AND user_id = $2`,
    [domainId, userId],
  );
  publishCCPREvent('CONTINUOUS_MODE_DISABLED', domainId, userId, { tenantId: tenantId ?? userId });
}

// ─── Citation drop detection ──────────────────────────────────────────────────

/**
 * Read the last 2 mention-rate snapshots and return true (+ publish event)
 * if the drop magnitude exceeds the threshold.
 * Called by citationScheduler after each ranking run.
 */
export async function detectCitationDrop(
  domainId: string,
  userId: string,
  threshold = 8,
): Promise<boolean> {
  try {
    const pool = getPool();
    const { rows } = await pool.query<{
      mention_rate: string;
      sampled_at: string;
    }>(
      `SELECT mention_rate, sampled_at
       FROM citation_mention_trends
       WHERE user_id = $1 AND url = $2
       ORDER BY sampled_at DESC
       LIMIT 2`,
      [userId, domainId],
    );

    if (rows.length < 2) return false;

    const latest   = Number(rows[0].mention_rate);
    const previous = Number(rows[1].mention_rate);
    const drop     = previous - latest;

    if (drop > threshold) {
      publishCCPREvent('CITATION_DROP_DETECTED', domainId, userId, {
        drop,
        previousScore: previous,
        latestScore: latest,
        threshold,
      });
      return true;
    }
    return false;
  } catch (err: unknown) {
    console.error('[CCPR] detectCitationDrop failed', { domainId, userId, error: (err as Error).message });
    return false;
  }
}

// ─── Tick transformation ──────────────────────────────────────────────────────

function transformToTick(event: CCPREvent): CCPRTick {
  const score = (event.payload.latestScore ?? event.payload.scoreAfter ?? null) as number | null;
  const delta = (event.payload.scoreDelta ?? event.payload.drop ?? null) as number | null;

  const LABEL: Record<CCPREventType, string> = {
    SCAN_STARTED:             'SCAN INITIATED',
    CITATION_DROP_DETECTED:   'CITATION DECAY',
    RULE_FAILURE:             'RULE VIOLATION',
    PATCH_GENERATED:          'PATCH READY',
    PR_OPENED:                'REPAIR INITIATED',
    PR_MERGED:                'PATCH MERGED',
    RESCAN_COMPLETED:         'RECOVERY VERIFIED',
    REVALIDATION_UPDATED:     'REVALIDATION RUN',
    DOMAIN_STATE_CHANGED:     'STATE TRANSITION',
    CONTINUOUS_MODE_ENABLED:  'CONTINUOUS MODE ON',
    CONTINUOUS_MODE_DISABLED: 'CONTINUOUS MODE OFF',
  };

  const STATE_FOR_EVENT: Record<CCPREventType, DomainCitationState> = {
    SCAN_STARTED:             'HEALTHY',
    CITATION_DROP_DETECTED:   'DEGRADED',
    RULE_FAILURE:             'DEGRADED',
    PATCH_GENERATED:          'REPAIRING',
    PR_OPENED:                'REPAIRING',
    PR_MERGED:                'RECOVERING',
    RESCAN_COMPLETED:         'IMPROVED',
    REVALIDATION_UPDATED:     'HEALTHY',
    DOMAIN_STATE_CHANGED:     (event.payload.newState as DomainCitationState) ?? 'HEALTHY',
    CONTINUOUS_MODE_ENABLED:  'HEALTHY',
    CONTINUOUS_MODE_DISABLED: 'HEALTHY',
  };

  return {
    domainId: event.domainId,
    label:    LABEL[event.type] ?? 'SYSTEM EVENT',
    status:   STATE_FOR_EVENT[event.type] ?? 'HEALTHY',
    score:    score != null ? Number(score) : null,
    delta:    delta != null ? Number(delta) : null,
    eventType: event.type,
    ts:       event.ts,
  };
}

// ─── SSE tick push ────────────────────────────────────────────────────────────

function pushTick(event: CCPREvent): void {
  const tick = transformToTick(event);
  const channel = 'ccpr:tick';

  // Push to the event's owner
  pushToUser(event.userId, channel, tick);
  // Broadcast (operators / multi-tab)
  pushToAll(channel, tick);
}

// ─── Event handler (core logic) ───────────────────────────────────────────────

async function handleEvent(event: CCPREvent, ctxTenantId?: string): Promise<void> {
  // Cross-tenant guard: reject events that don't belong to this context.
  // ctxTenantId is set when processing from the Redis loop with explicit tenant scope.
  if (ctxTenantId) {
    assertCrossTenantGuard(ctxTenantId, event.tenantId, `CCPR.handleEvent(${event.type})`);
  }

  switch (event.type) {
    case 'CITATION_DROP_DETECTED': {
      await transitionDomainState(event.domainId, event.userId, 'DEGRADED', {
        lastEventType: event.type,
        lastCitationScore: event.payload.latestScore as number | undefined,
        scoreBeforeRepair: event.payload.latestScore as number | undefined,
      });
      break;
    }
    case 'PATCH_GENERATED':
    case 'PR_OPENED': {
      await transitionDomainState(event.domainId, event.userId, 'REPAIRING', {
        lastEventType: event.type,
        currentJobId: event.payload.jobId as string | undefined,
      });
      break;
    }
    case 'PR_MERGED': {
      await transitionDomainState(event.domainId, event.userId, 'RECOVERING', {
        lastEventType: event.type,
      });
      break;
    }
    case 'RESCAN_COMPLETED': {
      const scoreDelta = Number(event.payload.scoreDelta ?? 0);
      const newState: DomainCitationState = scoreDelta > 0 ? 'IMPROVED' : 'DEGRADED';
      await transitionDomainState(event.domainId, event.userId, newState, {
        lastEventType: event.type,
        scoreAfterRepair: event.payload.scoreAfter as number | undefined,
        currentJobId: null,
      });
      break;
    }
    default:
      break;
  }

  // Always push a live tick to connected SSE clients
  pushTick(event);
}

// ─── Redis Stream consumer loop ───────────────────────────────────────────────

async function ensureConsumerGroup(): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.xgroup('CREATE', GLOBAL_STREAM_KEY, CONSUMER_GROUP, '$', 'MKSTREAM');
  } catch (err: unknown) {
    const msg = String((err as Error).message ?? '');
    // BUSYGROUP = group already exists; that's fine
    if (!msg.includes('BUSYGROUP')) {
      console.warn('[CCPR] xgroup create warning:', msg);
    }
  }
}

async function drainRedisMessages(): Promise<void> {
  const redis = getRedis();
  if (!redis) return;

  const raw = await redis.xreadgroup(
    'GROUP', CONSUMER_GROUP, CONSUMER_NAME,
    'COUNT', '50',
    'BLOCK', BLOCK_MS,
    'STREAMS', GLOBAL_STREAM_KEY,
    '>',
  ) as Array<[string, Array<[string, string[]]>]> | null;

  if (!raw || !raw.length) return;

  for (const [, entries] of raw) {
    for (const [msgId, fields] of entries) {
      try {
        const idx = fields.indexOf('event');
        if (idx === -1 || idx + 1 >= fields.length) continue;
        const event: CCPREvent = JSON.parse(fields[idx + 1]);
        await handleEvent(event);
        await redis.xack(GLOBAL_STREAM_KEY, CONSUMER_GROUP, msgId);
      } catch (err: unknown) {
        console.warn('[CCPR] Failed to process stream message:', (err as Error).message);
      }
    }
  }
}

// ─── CCPR runtime startup ─────────────────────────────────────────────────────

export function startCCPRLoop(): void {
  if (process.env.DISABLE_BACKGROUND_JOBS === 'true') {
    console.log('[CCPR] Disabled via DISABLE_BACKGROUND_JOBS');
    return;
  }

  // Subscribe to in-process bus (always active, zero Redis dependency).
  // In-process events are always from the same tenant context so no cross-tenant guard needed here.
  _localBus.on('event', (event: CCPREvent) => {
    void handleEvent(event).catch((err: unknown) => {
      console.warn('[CCPR] Local bus handler error:', (err as Error).message);
    });
  });

  // Redis consumer group loop (activates when Redis is available)
  const redis = getRedis();
  if (redis) {
    void ensureConsumerGroup().catch((err: unknown) => {
      console.warn('[CCPR] Consumer group init warning:', (err as Error).message);
    });

    const redisLoop = async () => {
      if (_loopRunning) return;
      _loopRunning = true;
      try {
        await runWithDistributedLock('locks:ccpr:consumer-loop', async () => {
          await drainRedisMessages();
        });
      } catch {
        // lock not acquired, another instance is consuming, that's fine
      } finally {
        _loopRunning = false;
      }
    };

    _loopTimer = setInterval(() => { void redisLoop(); }, LOOP_INTERVAL_MS);
    void redisLoop();
    console.log('[CCPR] Redis Stream consumer loop started');
  } else {
    console.log('[CCPR] Running without Redis, in-process event bus active');
  }
}

export function stopCCPRLoop(): void {
  if (_loopTimer) {
    clearInterval(_loopTimer);
    _loopTimer = null;
  }
  _localBus.removeAllListeners('event');
}

// ─── Query helpers (used by routes) ──────────────────────────────────────────

export async function getRecentCCPREvents(
  domainId: string,
  userId: string,
  limit = 50,
): Promise<CCPREvent[]> {
  try {
    await ensureTablesReady();
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT id, domain_id, user_id, tenant_id, event_type, payload, created_at
       FROM ccpr_events
       WHERE domain_id = $1 AND user_id = $2
       ORDER BY created_at DESC
       LIMIT $3`,
      [domainId, userId, limit],
    );
    return rows.map(r => ({
      id: r.id,
      type: r.event_type as CCPREventType,
      domainId: r.domain_id,
      userId: r.user_id,
      tenantId: (r.tenant_id as string | undefined) || r.user_id,
      ts: r.created_at?.toISOString?.() ?? r.created_at,
      payload: typeof r.payload === 'object' ? r.payload : {},
    }));
  } catch (err: unknown) {
    console.error('[CCPR] getRecentCCPREvents failed', { domainId, userId, error: (err as Error).message });
    return [];
  }
}

export async function getAllDomainStatesForUser(
  userId: string,
): Promise<DomainStateRecord[]> {
  try {
    await ensureTablesReady();
    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT domain_id, user_id, state, continuous_mode_enabled,
              last_citation_score, last_event_type, last_event_at,
              score_before_repair, score_after_repair, current_job_id, updated_at
       FROM ccpr_domain_states
       WHERE user_id = $1
       ORDER BY updated_at DESC`,
      [userId],
    );
    return rows.map(r => ({
      domainId: r.domain_id,
      userId: r.user_id,
      state: r.state as DomainCitationState,
      continuousModeEnabled: Boolean(r.continuous_mode_enabled),
      lastCitationScore: r.last_citation_score != null ? Number(r.last_citation_score) : null,
      lastEventType: r.last_event_type ?? null,
      lastEventAt: r.last_event_at?.toISOString?.() ?? null,
      scoreBeforeRepair: r.score_before_repair != null ? Number(r.score_before_repair) : null,
      scoreAfterRepair: r.score_after_repair != null ? Number(r.score_after_repair) : null,
      currentJobId: r.current_job_id ?? null,
      updatedAt: r.updated_at?.toISOString?.() ?? r.updated_at,
    }));
  } catch (err: unknown) {
    console.error('[CCPR] getAllDomainStatesForUser failed', { userId, error: (err as Error).message });
    return [];
  }
}

// ─── GitHub webhook HMAC verification ────────────────────────────────────────

/**
 * Verify GitHub webhook signature (X-Hub-Signature-256).
 * Returns true when CCPR_GITHUB_WEBHOOK_SECRET is not set (loose mode for dev).
 */
export function verifyGitHubWebhookSignature(
  body: Buffer | string,
  signatureHeader: string | undefined,
): boolean {
  const secret = process.env.CCPR_GITHUB_WEBHOOK_SECRET;
  if (!secret) return true; // dev mode, no secret configured

  if (!signatureHeader || !signatureHeader.startsWith('sha256=')) return false;

  const expected = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
  // Constant-time comparison
  try {
    const a = Buffer.from(expected);
    const b = Buffer.from(signatureHeader);
    if (a.length !== b.length) return false;
    return Buffer.compare(a, b) === 0;
  } catch {
    return false;
  }
}
