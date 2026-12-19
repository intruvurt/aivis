/**
 * Scheduled Rescan Service
 * Manages scheduled automatic rescans for Signal-tier users.
 * Runs a check loop every 5 minutes, executing due rescans against /api/analyze.
 */
import { ensureMonitoringPauseSchema, notPausedSql } from './monitoringPause.js';
import { workspaceManageCondition, workspaceMemberCondition } from './workspaceSharedAccess.js';
import { getPool } from './postgresql.js';
import { randomInt } from 'node:crypto';
import { hasFeatureAccess } from '../middleware/featureGate.js';
import { getUserById } from '../models/User.js';
import { buildScoreChangeReason, detectSubstantialChange, type ChangeSnapshot } from './changeDetectionService.js';
import { buildChangeEvents, claimsStateFrom, recordAndAlertCompetitorChanges } from './competitorChangeEvents.js';
import { normalizePublicHttpUrl } from '../lib/urlSafety.js';
import { createUserNotification } from './notificationService.js';
import { queueFullMonitorAudit } from './monitorFullAudit.js';
import {
  autoAddAllowedSql,
  canAutoAddMonitors,
  ensureMonitorSettingsSchema,
  normalizeCheckDepth,
  notifyMonitorEvent,
} from './monitorSettings.js';
import { TIER_LIMITS, uiTierFromCanonical } from '@aivis/shared-types/server';
import type { CanonicalTier, LegacyTier } from '@aivis/shared-types';
import { computeFrontierPriority, getFrontierQueue } from '../infra/queues/frontierQueue.js';
import { runWithDistributedLock } from './distributedLock.js';
import { processDueInterpretationDriftSnapshots } from './interpretationDriftService.js';
import { workerRetryBackoff } from './workerRetryBackoff.js';

// ── Types ────────────────────────────────────────────────────────────────────

export interface ScheduledRescan {
  id: string;
  user_id: string;
  url: string;
  frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'once';
  next_run_at: string;
  last_run_at: string | null;
  last_checked_at: string | null;
  last_audit_id: string | null;
  last_change_fingerprint: string | null;
  last_change_snapshot: Record<string, unknown> | null;
  last_change_evidence: Record<string, unknown> | null;
  last_score_change_reason: Record<string, unknown> | null;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export interface ScheduledRescanSummary {
  id: string;
  user_id: string;
  url: string;
  frequency: 'daily' | 'weekly' | 'biweekly' | 'monthly' | 'once';
  next_run_at: string;
  last_run_at: string | null;
  enabled: boolean;
  created_at: string;
  updated_at: string;
}

export type RescanLifecycleHooks = {
  onCompleted?: (payload: {
    userId: string;
    workspaceId: string;
    url: string;
    scheduleId: string;
    auditId: string | null;
  }) => Promise<void> | void;
  onFailed?: (payload: {
    userId: string;
    workspaceId: string;
    url: string;
    scheduleId: string;
    reason: string;
  }) => Promise<void> | void;
  onSkipped?: (payload: {
    userId: string;
    workspaceId: string;
    url: string;
    scheduleId: string;
    reason: string;
  }) => Promise<void> | void;
  /** Full-depth monitor: a full audit was queued (it reports its own result). */
  onFullAuditQueued?: (payload: {
    userId: string;
    workspaceId: string;
    url: string;
    scheduleId: string;
    jobId: string;
    via: 'monthly' | 'pack_credit';
  }) => Promise<void> | void;
};

const FREQUENCY_MS: Record<string, number> = {
  daily: 24 * 60 * 60 * 1000,
  weekly: 7 * 24 * 60 * 60 * 1000,
  biweekly: 14 * 24 * 60 * 60 * 1000,
  monthly: 30 * 24 * 60 * 60 * 1000,
};

const DEFAULT_DISCOVERY_SEED_DOMAINS = [
  'aivis.biz',
  'babypenguin.ai',
  'perplexity.ai',
  'openai.com',
];

function parseDiscoverySeedDomains(): string[] {
  const raw = String(process.env.COMPETITOR_DISCOVERY_SEED_DOMAINS || '').trim();
  if (!raw) return DEFAULT_DISCOVERY_SEED_DOMAINS;

  const parsed = raw
    .split(',')
    .map((d) => d.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 50);

  return parsed.length > 0 ? parsed : DEFAULT_DISCOVERY_SEED_DOMAINS;
}

function toCanonicalDomain(value: string): string {
  const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  return new URL(candidate).hostname.replace(/^www\./i, '').toLowerCase();
}

async function enqueueFrontierCandidate(
  url: string,
  source: 'seed' | 'competitor',
  topic?: string,
  context?: { userId?: string | null; workspaceId?: string | null },
): Promise<void> {
  const frontier = getFrontierQueue();
  const priority = computeFrontierPriority({
    source,
    intent: source === 'competitor' ? 0.82 : 0.65,
    freshness: 0.7,
    authority: source === 'competitor' ? 0.78 : 0.68,
    depth: source === 'competitor' ? 0.2 : 0.35,
  });

  await frontier.enqueue({
    url,
    source,
    priority,
    topic: topic || undefined,
    confidence: source === 'competitor' ? 0.85 : 0.7,
    metadata: {
      producer: 'scheduledRescanService',
      source,
      user_id: context?.userId || null,
      workspace_id: context?.workspaceId || null,
    },
  });
}

async function fetchDueCompetitorCandidates(pool: ReturnType<typeof getPool>): Promise<any[]> {
  await ensureMonitoringPauseSchema();
  await ensureMonitorSettingsSchema();
  const { rows } = await pool.query(
    `SELECT ct.*, u.tier
     FROM competitor_tracking ct
     JOIN users u ON u.id = ct.user_id
     WHERE ct.monitoring_enabled = TRUE
       AND ct.workspace_id IS NOT NULL
       AND ${notPausedSql('ct.user_id')}
       AND (ct.next_monitor_at IS NULL OR ct.next_monitor_at <= NOW())
     ORDER BY COALESCE(ct.next_monitor_at, ct.created_at) ASC
     LIMIT 10`
  );
  return rows;
}

async function bootstrapCompetitorSeeds(pool: ReturnType<typeof getPool>): Promise<number> {
  await ensureMonitoringPauseSchema();
  await ensureMonitorSettingsSchema();
  let inserted = 0;
  const seedDomains = parseDiscoverySeedDomains();

  const { rows: users } = await pool.query(`
    SELECT DISTINCT
      u.id AS user_id,
      u.tier,
      u.website,
      w.id AS workspace_id
    FROM users u
    LEFT JOIN workspaces w ON w.created_by_user_id = u.id AND w.is_default = TRUE
    WHERE u.website IS NOT NULL
      AND u.website != ''
      AND u.tier IN ('alignment','signal','agency','scorefix')
      AND w.id IS NOT NULL
      AND ${notPausedSql('u.id')}
      AND ${autoAddAllowedSql('u.id')}
    LIMIT 50
  `);

  for (const user of users) {
    try {
      const tier = uiTierFromCanonical((user.tier || 'observer') as CanonicalTier | LegacyTier);
      const maxCompetitors = Number(TIER_LIMITS[tier]?.competitors ?? 0);
      if (maxCompetitors <= 0) continue;

      const userDomain = toCanonicalDomain(String(user.website || ''));
      if (!userDomain) continue;

      const { rows: countRows } = await pool.query(
        `SELECT COUNT(*) AS cnt FROM competitor_tracking WHERE user_id = $1`,
        [user.user_id],
      );
      const currentCount = parseInt(countRows[0]?.cnt || '0', 10);
      let slotsAvailable = maxCompetitors - currentCount;
      if (slotsAvailable <= 0) continue;

      const { rows: trackedRows } = await pool.query(
        `SELECT canonical_domain, competitor_url FROM competitor_tracking WHERE user_id = $1`,
        [user.user_id],
      );
      const trackedDomains = new Set<string>();
      for (const t of trackedRows) {
        if (typeof t.canonical_domain === 'string' && t.canonical_domain.trim()) {
          trackedDomains.add(String(t.canonical_domain).toLowerCase());
          continue;
        }
        try {
          trackedDomains.add(toCanonicalDomain(String(t.competitor_url || '')));
        } catch {
          // skip malformed existing row
        }
      }
      trackedDomains.add(userDomain);

      for (const seedDomain of seedDomains) {
        if (slotsAvailable <= 0) break;
        const canonical = toCanonicalDomain(seedDomain);
        if (!canonical || trackedDomains.has(canonical)) continue;

        const competitorUrl = `https://${canonical}`;
        const nickname = canonical.split('.')[0] || canonical;

        const result = await pool.query(
          `INSERT INTO competitor_tracking
             (user_id, competitor_url, nickname, monitoring_enabled, next_monitor_at,
              canonical_domain, auto_discovered, workspace_id)
           VALUES ($1, $2, $3, TRUE, NOW(), $4, TRUE, $5)
           ON CONFLICT (user_id, competitor_url) DO NOTHING`,
          [user.user_id, competitorUrl, nickname, canonical, user.workspace_id],
        );

        if ((result.rowCount ?? 0) > 0) {
          trackedDomains.add(canonical);
          slotsAvailable--;
          inserted++;
          await enqueueFrontierCandidate(
            competitorUrl,
            'seed',
            'competitor-bootstrap',
            { userId: String(user.user_id), workspaceId: String(user.workspace_id || '') },
          ).catch(() => {
            // frontier queue is best-effort and must not block bootstrap
          });
        }
      }
    } catch {
      // non-fatal per-user bootstrap
    }
  }

  return inserted;
}

// ── CRUD operations ──────────────────────────────────────────────────────────

export async function createScheduledRescan(
  userId: string,
  workspaceId: string,
  url: string,
  frequency: string = 'weekly'
): Promise<ScheduledRescan> {
  const pool = getPool();
  const normalized = normalizePublicHttpUrl(url);
  if (!normalized.ok) {
    throw new Error(normalized.error);
  }
  const nextRun = new Date(new Date().getTime() + (FREQUENCY_MS[frequency] || FREQUENCY_MS.weekly));

  const { rows } = await pool.query(
    `INSERT INTO scheduled_rescans (user_id, workspace_id, url, frequency, next_run_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id, COALESCE(workspace_id, '00000000-0000-0000-0000-000000000000'::uuid), url) DO UPDATE SET frequency = $4, next_run_at = $5, enabled = TRUE, updated_at = NOW()
     RETURNING *`,
    [userId, workspaceId, normalized.url, frequency, nextRun.toISOString()]
  );
  return rows[0];
}

export async function getScheduledRescans(userId: string, workspaceId: string): Promise<ScheduledRescan[]> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT * FROM scheduled_rescans WHERE workspace_id = $2 AND ${workspaceMemberCondition(1, 2)} ORDER BY created_at DESC`,
    [userId, workspaceId]
  );
  return rows;
}

export async function listScheduledRescanSummaries(userId: string, workspaceId: string): Promise<ScheduledRescanSummary[]> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT id, user_id, url, frequency, next_run_at, last_run_at, enabled, created_at, updated_at
       FROM scheduled_rescans
      WHERE workspace_id = $2 AND ${workspaceMemberCondition(1, 2)}
      ORDER BY created_at DESC`,
    [userId, workspaceId]
  );
  return rows;
}

export async function countScheduledRescans(userId: string, workspaceId: string): Promise<number> {
  const pool = getPool();
  const { rows } = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
       FROM scheduled_rescans
      WHERE user_id = $1 AND workspace_id = $2`,
    [userId, workspaceId]
  );
  return Math.max(0, Number(rows[0]?.count || 0));
}

export async function autoSeedScheduledRescans(params: {
  userId: string;
  workspaceId: string;
  tier: CanonicalTier | LegacyTier | string;
  urls: string[];
  preferredFrequency?: string;
}): Promise<{
  attempted: number;
  inserted: number;
  skipped: number;
  reason?: string;
  scheduledUrls: string[];
}> {
  const userId = String(params.userId || '').trim();
  const workspaceId = String(params.workspaceId || '').trim();
  const uiTier = uiTierFromCanonical((params.tier || 'observer') as CanonicalTier | LegacyTier);
  const limits = TIER_LIMITS[uiTier];

  if (!userId || !workspaceId) {
    return {
      attempted: 0,
      inserted: 0,
      skipped: 0,
      reason: 'missing_user_or_workspace',
      scheduledUrls: [],
    };
  }

  // Owner decision (18 Dec 2026): audits only add monitors when the user opted in.
  if (!(await canAutoAddMonitors(userId))) {
    return {
      attempted: 0,
      inserted: 0,
      skipped: 0,
      reason: 'auto_add_monitors_off',
      scheduledUrls: [],
    };
  }

  if (!limits.hasScheduledRescans) {
    return {
      attempted: 0,
      inserted: 0,
      skipped: 0,
      reason: 'feature_not_available_for_tier',
      scheduledUrls: [],
    };
  }

  const allowedFreqs = limits.allowedRescanFrequencies || ['weekly'];
  const effectiveFrequency = allowedFreqs.includes(String(params.preferredFrequency || '').toLowerCase())
    ? String(params.preferredFrequency || '').toLowerCase()
    : (allowedFreqs[0] || 'weekly');

  const maxAllowed = Math.max(0, Number(limits.maxScheduledRescans || 0));
  if (maxAllowed <= 0) {
    return {
      attempted: 0,
      inserted: 0,
      skipped: 0,
      reason: 'tier_max_schedules_is_zero',
      scheduledUrls: [],
    };
  }

  const dedupedCandidates = Array.from(
    new Set(
      (Array.isArray(params.urls) ? params.urls : [])
        .map((u) => String(u || '').trim())
        .filter(Boolean)
        .slice(0, 100),
    ),
  );

  const validCandidates: string[] = [];
  for (const raw of dedupedCandidates) {
    const normalized = normalizePublicHttpUrl(raw);
    if (normalized.ok && normalized.url) {
      validCandidates.push(normalized.url);
    }
  }

  if (validCandidates.length === 0) {
    return {
      attempted: dedupedCandidates.length,
      inserted: 0,
      skipped: dedupedCandidates.length,
      reason: 'no_valid_urls',
      scheduledUrls: [],
    };
  }

  let currentCount = await countScheduledRescans(userId, workspaceId);
  let inserted = 0;
  let skipped = 0;
  const scheduledUrls: string[] = [];

  for (const candidate of validCandidates) {
    if (currentCount >= maxAllowed) {
      skipped += 1;
      continue;
    }

    try {
      const beforeCount = currentCount;
      await createScheduledRescan(userId, workspaceId, candidate, effectiveFrequency);
      currentCount = await countScheduledRescans(userId, workspaceId);
      // Only count as inserted if tenant schedule count actually increased.
      if (currentCount > beforeCount) {
        inserted += 1;
      } else {
        skipped += 1;
      }
      scheduledUrls.push(candidate);
    } catch {
      skipped += 1;
    }
  }

  return {
    attempted: validCandidates.length,
    inserted,
    skipped,
    scheduledUrls,
  };
}

export async function getScheduledRescanById(id: string, userId: string, workspaceId: string): Promise<ScheduledRescan | null> {
  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT * FROM scheduled_rescans WHERE id = $1 AND workspace_id = $3 AND ${workspaceMemberCondition(2, 3)}`,
    [id, userId, workspaceId]
  );
  return rows[0] || null;
}

export async function updateScheduledRescan(
  id: string,
  userId: string,
  workspaceId: string,
  updates: { frequency?: string; enabled?: boolean }
): Promise<ScheduledRescan | null> {
  const pool = getPool();
  const sets: string[] = ['updated_at = NOW()'];
  const vals: any[] = [];
  let paramIndex = 1;

  if (updates.frequency) {
    sets.push(`frequency = $${paramIndex}`);
    vals.push(updates.frequency);
    paramIndex++;
    // Recalculate next_run_at based on new frequency
    const nextRun = new Date(new Date().getTime() + (FREQUENCY_MS[updates.frequency] || FREQUENCY_MS.weekly));
    sets.push(`next_run_at = $${paramIndex}`);
    vals.push(nextRun.toISOString());
    paramIndex++;
  }
  if (typeof updates.enabled === 'boolean') {
    sets.push(`enabled = $${paramIndex}`);
    vals.push(updates.enabled);
    paramIndex++;
  }

  vals.push(id, userId, workspaceId);
  const { rows } = await pool.query(
    `UPDATE scheduled_rescans SET ${sets.join(', ')} WHERE id = $${paramIndex} AND workspace_id = $${paramIndex + 2} AND ${workspaceManageCondition(paramIndex + 1, paramIndex + 2)} RETURNING *`,
    vals
  );
  return rows[0] || null;
}

export async function deleteScheduledRescan(id: string, userId: string, workspaceId: string): Promise<boolean> {
  const pool = getPool();
  const { rowCount } = await pool.query(
    `DELETE FROM scheduled_rescans WHERE id = $1 AND workspace_id = $3 AND ${workspaceManageCondition(2, 3)}`,
    [id, userId, workspaceId]
  );
  return (rowCount ?? 0) > 0;
}

// ── Rescan execution loop ────────────────────────────────────────────────────

let rescanIntervalId: ReturnType<typeof setInterval> | null = null;

/**
 * Fetch up to 10 due rescans and execute them.
 * Called by the interval loop. Each rescan triggers an internal analyze call.
 */
export async function processDueRescans(
  analyzeInternally: (userId: string, workspaceId: string, url: string) => Promise<string | null>,
  hooks?: RescanLifecycleHooks,
): Promise<number> {
  const pool = getPool();
  let processed = 0;

  try {
    await ensureMonitoringPauseSchema();
    await ensureMonitorSettingsSchema();
    const { rows: dueRows } = await pool.query(
      `SELECT sr.*, u.tier
       FROM scheduled_rescans sr
       JOIN users u ON u.id = sr.user_id
       WHERE sr.enabled = TRUE AND sr.next_run_at <= NOW()
         AND ${notPausedSql('sr.user_id')}
       ORDER BY sr.next_run_at ASC
       LIMIT 10
       FOR UPDATE OF sr SKIP LOCKED`
    );

    for (const row of dueRows) {
      // Verify user still has scheduled rescan access
      if (!hasFeatureAccess(row.tier, 'scheduledRescans')) {
        await pool.query(
          `UPDATE scheduled_rescans SET enabled = FALSE, updated_at = NOW() WHERE id = $1`,
          [row.id]
        );
        // Report it: this used to switch the row off silently, so anything
        // waiting on the audit (a BIX task) never heard that it would not run.
        if (hooks?.onFailed) {
          try {
            await hooks.onFailed({
              userId: row.user_id,
              workspaceId: row.workspace_id,
              url: row.url,
              scheduleId: row.id,
              reason: 'plan does not include scheduled audits',
            });
          } catch {
            /* reporting must not stop the loop */
          }
        }
        continue;
      }

      try {
        const normalizedTarget = normalizePublicHttpUrl(String(row.url || ''));
        if (!normalizedTarget.ok) {
          await pool.query(
            `UPDATE scheduled_rescans SET enabled = FALSE, updated_at = NOW() WHERE id = $1`,
            [row.id]
          );

          if (hooks?.onFailed) {
            await hooks.onFailed({
              userId: row.user_id,
              workspaceId: row.workspace_id,
              url: row.url,
              scheduleId: row.id,
              reason: `Invalid scheduled URL: ${normalizedTarget.error}`,
            });
          }
          continue;
        }

        const effectiveUrl = normalizedTarget.url;
        const changeCheck = await detectSubstantialChange(
          effectiveUrl,
          row.last_change_fingerprint || null,
          row.last_change_snapshot || null,
        );

        if (!changeCheck.shouldAnalyze) {
          // For 'once' frequency, disable after first check even if skipped
          if (row.frequency === 'once') {
            await pool.query(
              `UPDATE scheduled_rescans
               SET
                 enabled = FALSE,
                 last_checked_at = NOW(),
                 last_change_fingerprint = $1,
                 last_change_snapshot = $2,
                 last_change_evidence = $3,
                 updated_at = NOW()
               WHERE id = $4`,
              [
                changeCheck.fingerprint,
                JSON.stringify(changeCheck.snapshot),
                JSON.stringify(changeCheck.evidence),
                row.id,
              ]
            );
          } else {
            const skippedNextRun = new Date(new Date().getTime() + (FREQUENCY_MS[row.frequency] || FREQUENCY_MS.weekly));
            await pool.query(
              `UPDATE scheduled_rescans
             SET
               next_run_at = $1,
               last_checked_at = NOW(),
               last_change_fingerprint = $2,
               last_change_snapshot = $3,
               last_change_evidence = $4,
               updated_at = NOW()
             WHERE id = $5`,
              [
                skippedNextRun.toISOString(),
                changeCheck.fingerprint,
                JSON.stringify(changeCheck.snapshot),
                JSON.stringify(changeCheck.evidence),
                row.id,
              ]
            );
          }

          if (hooks?.onSkipped) {
            await hooks.onSkipped({
              userId: row.user_id,
              workspaceId: row.workspace_id,
              url: effectiveUrl,
              scheduleId: row.id,
              reason: String(changeCheck.evidence.reason || 'no_material_change'),
            });
          }
          continue;
        }

        // Full depth: run the normal audit pipeline (uses one monthly audit).
        if (normalizeCheckDepth(row.check_depth) === 'full') {
          const isOnceFull = row.frequency === 'once';
          const nextRunFull = isOnceFull
            ? new Date().toISOString()
            : new Date(Date.now() + (FREQUENCY_MS[row.frequency] || FREQUENCY_MS.weekly)).toISOString();
          const queued = await queueFullMonitorAudit({
            userId: String(row.user_id),
            workspaceId: String(row.workspace_id),
            url: effectiveUrl,
            tier: String(row.tier || 'observer'),
            runKey: `rescan:${row.id}:${String(row.next_run_at instanceof Date ? row.next_run_at.toISOString() : row.next_run_at)}`,
          });
          if (!queued.queued) throw new Error(queued.reason);
          await pool.query(
            `UPDATE scheduled_rescans
             SET last_run_at = NOW(),
                 last_checked_at = NOW(),
                 next_run_at = $1,
                 enabled = $2,
                 last_change_fingerprint = $3,
                 last_change_snapshot = $4,
                 last_change_evidence = $5,
                 updated_at = NOW()
             WHERE id = $6`,
            [
              nextRunFull,
              !isOnceFull,
              changeCheck.fingerprint,
              JSON.stringify(changeCheck.snapshot),
              JSON.stringify(changeCheck.evidence),
              row.id,
            ]
          );
          if (hooks?.onFullAuditQueued) {
            await hooks.onFullAuditQueued({
              userId: row.user_id,
              workspaceId: row.workspace_id,
              url: effectiveUrl,
              scheduleId: row.id,
              jobId: queued.jobId,
              via: queued.via,
            });
          }
          processed++;
          continue;
        }

        let previousAuditScore: number | null = null;
        if (row.last_audit_id) {
          const { rows: previousRows } = await pool.query(
            `SELECT visibility_score FROM audits WHERE id = $1 LIMIT 1`,
            [row.last_audit_id]
          );
          const parsed = Number(previousRows[0]?.visibility_score);
          if (Number.isFinite(parsed)) {
            previousAuditScore = parsed;
          }
        }
        const auditId = await analyzeInternally(row.user_id, row.workspace_id, effectiveUrl);
        if (!auditId) {
          throw new Error('Internal scheduled rescan did not produce an audit record');
        }
        const isOnce = row.frequency === 'once';
        const nextRunAt = isOnce
          ? new Date().toISOString()
          : new Date(new Date().getTime() + (FREQUENCY_MS[row.frequency] || FREQUENCY_MS.weekly)).toISOString();

        let nextScore: number | null = null;
        const { rows: scoreRows } = await pool.query(
          `SELECT visibility_score FROM audits WHERE id = $1 LIMIT 1`,
          [auditId]
        );
        const parsed = Number(scoreRows[0]?.visibility_score);
        if (Number.isFinite(parsed)) {
          nextScore = parsed;
        }

        const scoreReason = buildScoreChangeReason(
          previousAuditScore,
          nextScore,
          changeCheck.evidence.changed_signals || [],
          'scheduled_rescan',
        );

        await pool.query(
          `UPDATE scheduled_rescans
           SET
             last_run_at = NOW(),
             last_checked_at = NOW(),
             last_audit_id = $1,
             next_run_at = $2,
             enabled = $8,
             last_change_fingerprint = $3,
             last_change_snapshot = $4,
             last_change_evidence = $5,
             last_score_change_reason = $6,
             updated_at = NOW()
           WHERE id = $7`,
          [
            auditId,
            nextRunAt,
            changeCheck.fingerprint,
            JSON.stringify(changeCheck.snapshot),
            JSON.stringify(changeCheck.evidence),
            scoreReason ? JSON.stringify(scoreReason) : null,
            row.id,
            !isOnce,
          ]
        );

        if (hooks?.onCompleted) {
          await hooks.onCompleted({
            userId: row.user_id,
            workspaceId: row.workspace_id,
            url: effectiveUrl,
            scheduleId: row.id,
            auditId,
          });
        }

        processed++;
        console.log(`[rescan] Completed scheduled rescan for ${effectiveUrl} (user ${row.user_id})`);
      } catch (err: any) {
        console.error(`[rescan] Failed rescan for ${row.url}: ${err.message}`);
        // Push next_run_at forward so we don't retry immediately
        const retryDelay = Math.min(FREQUENCY_MS[row.frequency] || FREQUENCY_MS.weekly, 60 * 60 * 1000); // retry in 1 hour max
        const nextRetry = new Date(new Date().getTime() + retryDelay);
        await pool.query(
          `UPDATE scheduled_rescans SET next_run_at = $1, updated_at = NOW() WHERE id = $2`,
          [nextRetry.toISOString(), row.id]
        );

        if (hooks?.onFailed) {
          await hooks.onFailed({
            userId: row.user_id,
            workspaceId: row.workspace_id,
            url: row.url,
            scheduleId: row.id,
            reason: String(err?.message || 'Rescan execution failed'),
          });
        }
      }
    }
  } catch (err: any) {
    console.error(`[rescan] processDueRescans error: ${err.message}`);
  }

  return processed;
}

export async function processDueCompetitorAutopilot(
  analyzeInternally: (userId: string, workspaceId: string, url: string) => Promise<string | null>,
): Promise<number> {
  const pool = getPool();
  let processed = 0;

  try {
    let dueRows = await fetchDueCompetitorCandidates(pool);

    if (dueRows.length === 0) {
      const discovered = await processCompetitorAutoDiscovery();
      if (discovered > 0) {
        console.log(`[competitor-autopilot] Bootstrap via auto-discovery added=${discovered}`);
      }

      dueRows = await fetchDueCompetitorCandidates(pool);
      if (dueRows.length === 0) {
        const seeded = await bootstrapCompetitorSeeds(pool);
        if (seeded > 0) {
          console.log(`[competitor-autopilot] Bootstrap via seed domains added=${seeded}`);
        }
        dueRows = await fetchDueCompetitorCandidates(pool);
      }
    }

    console.log(`[competitor-autopilot] Cycle candidates=${dueRows.length}`);

    for (const row of dueRows) {
      try {
        const user = await getUserById(String(row.user_id));
        const tier = String(user?.tier || row.tier || 'observer');
        if (!hasFeatureAccess(tier, 'competitorDiff')) {
          await pool.query(
            `UPDATE competitor_tracking SET monitoring_enabled = FALSE, updated_at = NOW() WHERE id = $1`,
            [row.id]
          );
          continue;
        }

        const previousEvidence =
          typeof row.last_change_evidence === 'string'
            ? (() => { try { return JSON.parse(row.last_change_evidence); } catch { return null; } })()
            : row.last_change_evidence || null;
        const previousClaims = claimsStateFrom(previousEvidence?.claims);
        const check = await detectSubstantialChange(
          row.competitor_url,
          row.last_change_fingerprint || null,
          row.last_change_snapshot || null,
          previousClaims?.digest ?? null,
        );
        // Keep the pricing/plan/feature claims with the evidence so the next
        // run can say exactly what changed. Carry the old ones forward when
        // this crawl could not read the page.
        const nextClaims = check.drift.claims
          ? {
              pricing_digest: check.drift.claims.pricing_digest,
              pricing_terms_found: check.drift.claims.pricing_terms_found,
              tier_names_found: check.drift.claims.tier_names_found,
            }
          : previousEvidence?.claims ?? null;
        const evidenceToStore = { ...check.evidence, claims: nextClaims };

        const nextMonitor = new Date(new Date().getTime() + (FREQUENCY_MS[row.monitor_frequency] || FREQUENCY_MS.daily));

        if (!check.shouldAnalyze) {
          await pool.query(
            `UPDATE competitor_tracking
             SET
               last_checked_at = NOW(),
               next_monitor_at = $1,
               last_change_fingerprint = $2,
               last_change_snapshot = $3,
               last_change_evidence = $4,
               updated_at = NOW()
             WHERE id = $5`,
            [
              nextMonitor.toISOString(),
              check.fingerprint,
              JSON.stringify(check.snapshot),
              JSON.stringify(evidenceToStore),
              row.id,
            ]
          );
          continue;
        }

        const previousScore = Number(row.latest_score);
        // Depth is the user's choice per competitor: quick (no AI) or full audit.
        let fullAuditJobId: string | null = null;
        let auditId: string | null = null;
        if (normalizeCheckDepth(row.check_depth) === 'full') {
          const queued = await queueFullMonitorAudit({
            userId: String(row.user_id),
            workspaceId: String(row.workspace_id),
            url: String(row.competitor_url),
            tier,
            runKey: `competitor:${row.id}:${String(row.next_monitor_at instanceof Date ? row.next_monitor_at.toISOString() : row.next_monitor_at)}`,
          });
          if (!queued.queued) throw new Error(queued.reason);
          fullAuditJobId = queued.jobId;
        } else {
          auditId = await analyzeInternally(row.user_id, row.workspace_id, row.competitor_url);
        }

        let newScore: number | null = null;
        if (auditId) {
          const { rows: scoreRows } = await pool.query(
            `SELECT visibility_score FROM audits WHERE id = $1 LIMIT 1`,
            [auditId]
          );
          const parsed = Number(scoreRows[0]?.visibility_score);
          if (Number.isFinite(parsed)) {
            newScore = parsed;
          }
        }

        const scoreReason = buildScoreChangeReason(
          Number.isFinite(previousScore) ? previousScore : null,
          newScore,
          check.evidence.changed_signals || [],
          'competitor_autopilot',
        );

        await pool.query(
          `UPDATE competitor_tracking
           SET
             last_checked_at = NOW(),
             last_change_detected_at = NOW(),
             next_monitor_at = $1,
             last_change_fingerprint = $2,
             last_change_snapshot = $3,
             last_change_evidence = $4,
             last_score_change_reason = $5,
             updated_at = NOW()
           WHERE id = $6`,
          [
            nextMonitor.toISOString(),
            check.fingerprint,
            JSON.stringify(check.snapshot),
            JSON.stringify(evidenceToStore),
            scoreReason ? JSON.stringify(scoreReason) : null,
            row.id,
          ]
        );

        // Record what really changed in the Change feed, then alert by the
        // user's competitor alert rules on their Monitors page channels.
        const changeEvents = buildChangeEvents({
          previous: (row.last_change_snapshot as ChangeSnapshot | null) || null,
          next: check.snapshot,
          changedSignals: check.evidence.changed_signals || [],
          previousClaims,
          nextClaims: claimsStateFrom(nextClaims),
        });
        await recordAndAlertCompetitorChanges(pool, {
          userId: String(row.user_id),
          workspaceId: row.workspace_id ? String(row.workspace_id) : null,
          competitorId: String(row.id),
          competitorUrl: String(row.competitor_url),
          competitorName: row.nickname || null,
          events: changeEvents,
          extraMessage: fullAuditJobId
            ? 'A full audit was queued (uses one monthly audit).'
            : auditId
              ? `A quick check scored the new version${newScore !== null ? `: ${newScore}` : ''}.`
              : undefined,
          metadata: {
            competitor_url: row.competitor_url,
            workspace_id: row.workspace_id,
            audit_id: auditId,
            full_audit_job_id: fullAuditJobId,
            changed_signals: check.evidence.changed_signals || [],
            score_change_reason: scoreReason || null,
          },
        });

        processed++;
      } catch (err: any) {
        const retry = new Date(new Date().getTime() + 60 * 60 * 1000);
        await pool.query(
          `UPDATE competitor_tracking SET next_monitor_at = $1, updated_at = NOW() WHERE id = $2`,
          [retry.toISOString(), row.id]
        );
        console.error(`[competitor-autopilot] Failed monitor for ${row.competitor_url}: ${err?.message || err}`);
      }
    }
  } catch (err: any) {
    console.error(`[competitor-autopilot] process error: ${err?.message || err}`);
  }

  return processed;
}

let competitorIntervalId: ReturnType<typeof setInterval> | null = null;
let discoveryIntervalId: ReturnType<typeof setInterval> | null = null;
let interpretationDriftIntervalId: ReturnType<typeof setInterval> | null = null;
const LOOP_JITTER_MS = 5_000;

function withLoopJitter(baseMs: number): number {
  return baseMs + randomInt(0, LOOP_JITTER_MS);
}

/**
 * Auto-discover niche competitors for each user by finding keyword-overlapping
 * domains from their audit history and inserting them with auto_discovered=TRUE.
 * Runs every 6 hours. Respects tier competitor limits.
 */
export async function processCompetitorAutoDiscovery(): Promise<number> {
  const pool = getPool();
  let inserted = 0;

  try {
    await ensureMonitoringPauseSchema();
    await ensureMonitorSettingsSchema();
    // Find eligible users: alignment+ tier, have a website, have audits with keywords
    const { rows: users } = await pool.query(`
      SELECT DISTINCT
        u.id AS user_id,
        u.tier,
        u.website,
        w.id AS workspace_id
      FROM users u
      LEFT JOIN workspaces w ON w.created_by_user_id = u.id AND w.is_default = TRUE
      WHERE u.website IS NOT NULL
        AND u.website != ''
        AND u.tier IN ('alignment','signal','agency','scorefix')
        AND ${notPausedSql('u.id')}
        AND ${autoAddAllowedSql('u.id')}
        AND EXISTS (
          SELECT 1 FROM audits a
          WHERE a.user_id = u.id
            AND a.result->'topical_keywords' IS NOT NULL
            AND jsonb_array_length(COALESCE(a.result->'topical_keywords','[]')) > 0
        )
      LIMIT 50
    `);

    for (const user of users) {
      try {
        let addedForUser = 0;
        const tier = uiTierFromCanonical((user.tier || 'observer') as CanonicalTier | LegacyTier);
        const maxCompetitors = Number(TIER_LIMITS[tier]?.competitors ?? 0);
        if (maxCompetitors === 0) continue;

        // Count currently tracked competitors
        const { rows: countRows } = await pool.query(
          `SELECT COUNT(*) AS cnt FROM competitor_tracking WHERE user_id = $1`,
          [user.user_id],
        );
        const currentCount = parseInt(countRows[0]?.cnt || '0', 10);
        const slotsAvailable = maxCompetitors - currentCount;
        if (slotsAvailable <= 0) continue;

        // Normalize user's own domain
        let userDomain = '';
        try {
          const candidate = /^https?:\/\//i.test(user.website) ? user.website : `https://${user.website}`;
          userDomain = new URL(candidate).hostname.replace(/^www\./, '').toLowerCase();
        } catch { continue; }
        if (!userDomain) continue;

        // Get target keywords from user's own domain audit
        const { rows: kwRows } = await pool.query(
          `SELECT result->'topical_keywords' AS keywords
           FROM audits
           WHERE user_id = $1 AND url ILIKE $2
           ORDER BY created_at DESC LIMIT 1`,
          [user.user_id, `%${userDomain}%`],
        );
        const targetKeywords: string[] = Array.isArray(kwRows[0]?.keywords)
          ? kwRows[0].keywords.map((k: unknown) => String(k).toLowerCase())
          : [];
        if (targetKeywords.length === 0) continue;

        // Get already-tracked competitor domains
        const { rows: tracked } = await pool.query(
          `SELECT competitor_url FROM competitor_tracking WHERE user_id = $1`,
          [user.user_id],
        );
        const trackedDomains = new Set<string>(
          tracked.map((r: any) => {
            try { return new URL(r.competitor_url).hostname.replace(/^www\./, '').toLowerCase(); }
            catch { return ''; }
          }).filter(Boolean),
        );
        trackedDomains.add(userDomain);

        // Find other audited URLs with keyword overlap
        const { rows: candidates } = await pool.query(
          `SELECT DISTINCT ON (lower(regexp_replace(regexp_replace(url, '^https?://(www\\.)?', ''), '/+$', '')))
             url, result->'topical_keywords' AS keywords
           FROM audits
           WHERE user_id = $1
             AND url NOT ILIKE $2
             AND result->'topical_keywords' IS NOT NULL
           ORDER BY lower(regexp_replace(regexp_replace(url, '^https?://(www\\.)?', ''), '/+$', '')),
                    created_at DESC
           LIMIT 40`,
          [user.user_id, `%${userDomain}%`],
        );

        let toAdd = Math.min(slotsAvailable, 3); // cap auto-adds per run

        for (const c of candidates) {
          if (toAdd <= 0) break;
          let domain = '';
          try { domain = new URL(c.url).hostname.replace(/^www\./, '').toLowerCase(); }
          catch { continue; }
          if (trackedDomains.has(domain)) continue;

          const cKeywords: string[] = Array.isArray(c.keywords)
            ? c.keywords.map((k: unknown) => String(k).toLowerCase())
            : [];
          const overlap = targetKeywords.filter(k => cKeywords.includes(k)).length;
          const overlapRatio = targetKeywords.length > 0 ? overlap / targetKeywords.length : 0;
          if (overlap < 2 && overlapRatio < 0.2) continue;

          const safeNickname = domain.split('.')[0] || domain;
          try {
            await pool.query(
              `INSERT INTO competitor_tracking
                 (user_id, competitor_url, nickname, monitoring_enabled, next_monitor_at,
                  canonical_domain, auto_discovered, workspace_id)
               VALUES ($1, $2, $3, TRUE, NOW(), $4, TRUE, $5)
               ON CONFLICT (user_id, competitor_url) DO NOTHING`,
              [user.user_id, c.url, safeNickname, domain, user.workspace_id || null],
            );
            trackedDomains.add(domain);
            inserted++;
            addedForUser++;
            toAdd--;
            await enqueueFrontierCandidate(
              String(c.url || ''),
              'competitor',
              'competitor-auto-discovery',
              { userId: String(user.user_id), workspaceId: String(user.workspace_id || '') },
            ).catch(() => {
              // frontier queue is best-effort and must not block auto-discovery
            });
          } catch { /* skip duplicates */ }
        }

        if (addedForUser > 0) {
          await createUserNotification({
            userId: String(user.user_id),
            eventType: 'competitor_auto_discovery',
            title: 'New competitors auto-discovered',
            message: `AiVIS Cite Ledger auto-added ${addedForUser} competitor${addedForUser > 1 ? 's' : ''} for continuous monitoring.`,
            metadata: {
              added_count: addedForUser,
              workspace_id: user.workspace_id || null,
              source: 'competitor_auto_discovery',
            },
          }).catch((notifyErr: any) => {
            console.warn(`[competitor-discovery] notification failed for user ${user.user_id}: ${notifyErr?.message || notifyErr}`);
          });
        }
      } catch (err: any) {
        console.warn(`[competitor-discovery] Failed for user ${user.user_id}: ${err?.message}`);
      }
    }
  } catch (err: any) {
    console.error(`[competitor-discovery] process error: ${err?.message}`);
  }

  return inserted;
}

export function startCompetitorAutopilotLoop(
  analyzeInternally: (userId: string, workspaceId: string, url: string) => Promise<string | null>,
): void {
  if (competitorIntervalId) return;

  const globalDisable = process.env.DISABLE_BACKGROUND_JOBS === 'true';
  const loopDisable = process.env.DISABLE_COMPETITOR_AUTOPILOT === 'true';
  if (globalDisable || loopDisable) {
    console.log('[competitor-autopilot] Loop disabled via env (DISABLE_COMPETITOR_AUTOPILOT or DISABLE_BACKGROUND_JOBS)');
    return;
  }

  // Register workers with exponential backoff config
  workerRetryBackoff.registerWorker('competitor_autopilot_loop', {
    initialDelayMs: 1000,
    maxDelayMs: 60000,
    multiplier: 2,
  });
  workerRetryBackoff.registerWorker('competitor_discovery_loop', {
    initialDelayMs: 1000,
    maxDelayMs: 60000,
    multiplier: 2,
  });

  console.log('[competitor-autopilot] Competitor autopilot loop started (10-min interval, exponential backoff enabled)');
  competitorIntervalId = setInterval(async () => {
    // Check if we're in backoff period; if so, skip this iteration
    if (!workerRetryBackoff.canRetry('competitor_autopilot_loop')) {
      return;
    }

    try {
      await runWithDistributedLock('locks:scheduled:competitor-autopilot', async () => {
        const count = await processDueCompetitorAutopilot(analyzeInternally);
        if (count > 0) {
          console.log(`[competitor-autopilot] Cycle processed=${count}`);
        }
        return count;
      }, { ttlMs: 9 * 60 * 1000 });
      // Success: reset backoff
      workerRetryBackoff.recordSuccess('competitor_autopilot_loop');
    } catch (err: any) {
      const delayMs = workerRetryBackoff.recordFailure('competitor_autopilot_loop');
      console.error(`[competitor-autopilot] Loop iteration failed: ${err?.message || err} (backing off for ${Math.round(delayMs)}ms)`);
    }
  }, withLoopJitter(10 * 60 * 1000));

  setTimeout(async () => {
    await runWithDistributedLock('locks:scheduled:competitor-autopilot', async () => {
      const count = await processDueCompetitorAutopilot(analyzeInternally);
      console.log(`[competitor-autopilot] Initial cycle processed=${count}`);
      return count;
    }, { ttlMs: 9 * 60 * 1000 });
  }, 45_000);

  // Auto-discovery: find and add niche competitors from audit history every 6 hours.
  discoveryIntervalId = setInterval(async () => {
    // Check if we're in backoff period; if so, skip this iteration
    if (!workerRetryBackoff.canRetry('competitor_discovery_loop')) {
      return;
    }

    try {
      await runWithDistributedLock('locks:scheduled:competitor-discovery', async () => {
        const added = await processCompetitorAutoDiscovery();
        if (added > 0) console.log(`[competitor-discovery] Auto-added ${added} niche competitor(s)`);
        return added;
      }, { ttlMs: 5 * 60 * 1000 });
      // Success: reset backoff
      workerRetryBackoff.recordSuccess('competitor_discovery_loop');
    } catch (err: any) {
      const delayMs = workerRetryBackoff.recordFailure('competitor_discovery_loop');
      console.error(`[competitor-discovery] Loop iteration failed: ${err?.message || err} (backing off for ${Math.round(delayMs)}ms)`);
    }
  }, withLoopJitter(6 * 60 * 60 * 1000));

  // Initial discovery run after 3 minutes (let the DB warm up first)
  setTimeout(async () => {
    await runWithDistributedLock('locks:scheduled:competitor-discovery', async () => {
      const added = await processCompetitorAutoDiscovery();
      if (added > 0) console.log(`[competitor-discovery] Initial auto-add: ${added} niche competitor(s)`);
      return added;
    }, { ttlMs: 5 * 60 * 1000 });
  }, 3 * 60 * 1000);
}

/**
 * Start the background rescan loop. Checks every 5 minutes.
 */
export function startRescanLoop(
  analyzeInternally: (userId: string, workspaceId: string, url: string) => Promise<string | null>,
  hooks?: RescanLifecycleHooks,
): void {
  if (rescanIntervalId) return;

  const globalDisable = process.env.DISABLE_BACKGROUND_JOBS === 'true';
  const loopDisable = process.env.DISABLE_SCHEDULED_RESCANS === 'true';
  if (globalDisable || loopDisable) {
    console.log('[rescan] Scheduled rescan loop disabled via env (DISABLE_SCHEDULED_RESCANS or DISABLE_BACKGROUND_JOBS)');
    return;
  }

  // Register workers with exponential backoff config: 1s to 60s with 2x multiplier
  workerRetryBackoff.registerWorker('scheduled_rescan_loop', {
    initialDelayMs: 1000,
    maxDelayMs: 60000,
    multiplier: 2,
  });
  workerRetryBackoff.registerWorker('interpretation_drift_loop', {
    initialDelayMs: 1000,
    maxDelayMs: 60000,
    multiplier: 2,
  });

  console.log('[rescan] Scheduled rescan loop started (5-min interval, exponential backoff enabled)');
  rescanIntervalId = setInterval(async () => {
    // Check if we're in backoff period; if so, skip this iteration
    if (!workerRetryBackoff.canRetry('scheduled_rescan_loop')) {
      return;
    }

    try {
      await runWithDistributedLock('locks:scheduled:rescans', async () => {
        const count = await processDueRescans(analyzeInternally, hooks);
        if (count > 0) console.log(`[rescan] Processed ${count} scheduled rescans`);
        return count;
      }, { ttlMs: 4 * 60 * 1000 });
      // Success: reset backoff
      workerRetryBackoff.recordSuccess('scheduled_rescan_loop');
    } catch (err: any) {
      const delayMs = workerRetryBackoff.recordFailure('scheduled_rescan_loop');
      console.error(`[rescan] Loop iteration failed: ${err?.message || err} (backing off for ${Math.round(delayMs)}ms)`);
    }
  }, withLoopJitter(5 * 60 * 1000));

  // Also run immediately on startup after a short delay
  setTimeout(() => {
    runWithDistributedLock('locks:scheduled:rescans', () => processDueRescans(analyzeInternally, hooks), { ttlMs: 4 * 60 * 1000 })
      .catch(() => undefined);
  }, 30_000);

  // Weekly interpretation drift snapshots: evaluate latest completed audits and
  // persist one snapshot per URL when due, respecting per-tier weekly caps.
  interpretationDriftIntervalId = setInterval(async () => {
    // Check if we're in backoff period; if so, skip this iteration
    if (!workerRetryBackoff.canRetry('interpretation_drift_loop')) {
      return;
    }

    try {
      await runWithDistributedLock(
        'locks:scheduled:interpretation-drift',
        async () => {
          const res = await processDueInterpretationDriftSnapshots();
          if (res.inserted > 0) {
            console.log(
              `[interpretation-drift] Cycle evaluated=${res.evaluated} inserted=${res.inserted} skipped=${res.skipped}`,
            );
          }
          return res.inserted;
        },
        { ttlMs: 4 * 60 * 1000 },
      );
      // Success: reset backoff
      workerRetryBackoff.recordSuccess('interpretation_drift_loop');
    } catch (err: any) {
      const delayMs = workerRetryBackoff.recordFailure('interpretation_drift_loop');
      console.error(`[interpretation-drift] Loop iteration failed: ${err?.message || err} (backing off for ${Math.round(delayMs)}ms)`);
    }
  }, withLoopJitter(6 * 60 * 60 * 1000));

  setTimeout(() => {
    runWithDistributedLock(
      'locks:scheduled:interpretation-drift',
      () => processDueInterpretationDriftSnapshots().then((res) => res.inserted),
      { ttlMs: 4 * 60 * 1000 },
    ).catch(() => undefined);
  }, 90_000);
}

export function stopRescanLoop(): void {
  if (rescanIntervalId) {
    clearInterval(rescanIntervalId);
    rescanIntervalId = null;
  }

  if (competitorIntervalId) {
    clearInterval(competitorIntervalId);
    competitorIntervalId = null;
  }

  if (discoveryIntervalId) {
    clearInterval(discoveryIntervalId);
    discoveryIntervalId = null;
  }

  if (interpretationDriftIntervalId) {
    clearInterval(interpretationDriftIntervalId);
    interpretationDriftIntervalId = null;
  }
}

