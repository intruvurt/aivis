// server/src/services/agentTaskService.ts
// Agent task queue - processes GuideBot-initiated actions sequentially
import { getPool } from './postgresql.js';
import { createUserNotification } from './notificationService.js';
import { trackBrandMentions, persistMentionScan } from './mentionTracker.js';
import { pushToUser } from './sseHub.js';
import type { CanonicalTier } from '@aivis/shared-types';
import { TIER_LIMITS, meetsMinimumTier } from '@aivis/shared-types/server';
import { normalizePublicHttpUrl } from '../lib/urlSafety.js';
import { ensureDefaultWorkspaceForUser } from './tenantService.js';
import { createScheduledRescan } from './scheduledRescanService.js';
import { checkCitationTrialQuota } from './citationTrialLimit.js';

/* ────────────────────────────────────────────────────────────────────────────
 * Types
 * ──────────────────────────────────────────────────────────────────────────── */
export type AgentTaskType =
  | 'schedule_audits'
  | 'run_citation_test'
  | 'add_competitor'
  | 'scan_mentions'
  | 'schedule_rescan';

export interface AgentTask {
  id: string;
  user_id: string;
  task_type: AgentTaskType;
  payload: Record<string, unknown>;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  result: Record<string, unknown> | null;
  error: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

/* ────────────────────────────────────────────────────────────────────────────
 * Tier-based task limits per day (prevent abuse)
 * ──────────────────────────────────────────────────────────────────────────── */
export const DAILY_TASK_LIMITS: Record<CanonicalTier, number> = {
  observer: 0,
  starter: 10,
  alignment: 30,
  signal: 70,
  scorefix: 50,
  agency: 100,
};

/* ────────────────────────────────────────────────────────────────────────────
 * CRUD
 * ──────────────────────────────────────────────────────────────────────────── */
export async function createTask(
  userId: string,
  taskType: AgentTaskType,
  payload: Record<string, unknown>,
  tier: CanonicalTier,
): Promise<AgentTask> {
  const pool = getPool();

  // Enforce daily limit
  const countRes = await pool.query(
    `SELECT COUNT(*) AS cnt FROM agent_tasks
     WHERE user_id = $1 AND created_at >= CURRENT_DATE`,
    [userId],
  );
  const todayCount = Number(countRes.rows[0]?.cnt ?? 0);
  const limit = DAILY_TASK_LIMITS[tier] ?? DAILY_TASK_LIMITS.observer;
  if (todayCount >= limit) {
    throw new Error(`Daily task limit reached (${todayCount}/${limit}). Please upgrade your plan to use BIX agent. BIX allows you to execute tasks with your prompts!`);
  }

  const res = await pool.query(
    `INSERT INTO agent_tasks (user_id, task_type, payload)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [userId, taskType, JSON.stringify(payload)],
  );
  return res.rows[0] as AgentTask;
}

export async function getUserTasks(userId: string, limit = 20): Promise<AgentTask[]> {
  const pool = getPool();
  const res = await pool.query(
    `SELECT * FROM agent_tasks
     WHERE user_id = $1
     ORDER BY created_at DESC
     LIMIT $2`,
    [userId, limit],
  );
  return res.rows as AgentTask[];
}

export async function cancelTask(userId: string, taskId: string): Promise<boolean> {
  const pool = getPool();
  const res = await pool.query(
    `UPDATE agent_tasks SET status = 'cancelled', completed_at = NOW()
     WHERE id = $1 AND user_id = $2 AND status = 'pending'
     RETURNING id`,
    [taskId, userId],
  );
  return (res.rowCount ?? 0) > 0;
}

/* ────────────────────────────────────────────────────────────────────────────
 * Task Executor - runs the actual work for each task type
 * ──────────────────────────────────────────────────────────────────────────── */
const TASK_TIMEOUT_MS = 60_000; // 60s per task

async function executeTask(task: AgentTask): Promise<Record<string, unknown>> {
  switch (task.task_type) {
    case 'schedule_audits':
      return await executeScheduleAudits(task);
    case 'schedule_rescan':
      return await executeScheduleRescan(task);
    case 'add_competitor':
      return await executeAddCompetitor(task);
    case 'scan_mentions':
      return await executeScanMentions(task);
    case 'run_citation_test':
      return await executeRunCitationTest(task);
    default:
      throw new Error(`Unknown task type: ${task.task_type}`);
  }
}

// ── Helpers shared by the BIX task executors ────────────────────────────────

function taskTier(task: AgentTask): CanonicalTier {
  const raw = String(task.payload.tier || 'observer') as CanonicalTier;
  return (raw in TIER_LIMITS ? raw : 'observer') as CanonicalTier;
}

/**
 * BIX runs outside workspaceRequired, so the request has no workspace. Rows
 * written with workspace_id NULL never show up in the workspace-scoped UI
 * lists, so resolve the user's default workspace like the competitor route.
 */
async function taskWorkspaceId(task: AgentTask): Promise<string | null> {
  const fromPayload = typeof task.payload.workspace_id === 'string' ? task.payload.workspace_id : '';
  if (fromPayload) return fromPayload;
  const ctx = await ensureDefaultWorkspaceForUser(task.user_id).catch(() => null);
  return ctx?.workspaceId || null;
}

function normalizeTaskUrl(raw: string): string {
  const candidate = /^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`;
  const normalized = normalizePublicHttpUrl(candidate);
  if (!normalized.ok) throw new Error(normalized.error || `Invalid URL: ${raw}`);
  return normalized.url;
}

async function assertRescanCapacity(task: AgentTask, workspaceId: string | null, adding: number): Promise<void> {
  const limits = TIER_LIMITS[taskTier(task)] as any;
  const max = Number(limits.maxScheduledRescans ?? 0);
  if (max === -1) return;
  const { rows } = await getPool().query<{ count: string }>(
    `SELECT COUNT(*)::text AS count FROM scheduled_rescans
      WHERE user_id = $1 AND workspace_id IS NOT DISTINCT FROM $2 AND enabled = TRUE AND frequency <> 'once'`,
    [task.user_id, workspaceId],
  );
  const current = Number(rows[0]?.count || 0);
  if (current + adding > max) {
    throw new Error(`Your plan allows ${max} scheduled rescan${max === 1 ? '' : 's'} (${current} in use). Upgrade to schedule more.`);
  }
}

async function executeScheduleAudits(task: AgentTask): Promise<Record<string, unknown>> {
  const urls = (task.payload.urls as string[]) || [];
  if (!urls.length) throw new Error('No URLs provided');
  if (urls.length > 25) throw new Error('Maximum 25 URLs per batch');

  const pool = getPool();
  const scheduled: string[] = [];
  const scheduleIds: string[] = [];
  const workspaceId = await taskWorkspaceId(task);

  for (const url of urls) {
    if (!url.trim()) continue;
    // Previously lower-cased the whole URL, which broke case-sensitive paths.
    const normalized = normalizeTaskUrl(url);

    // One-off audit: the scheduler disables 'once' rows after the first run.
    // Never overwrite an existing recurring schedule for the same URL.
    // The user asked for an audit now, so clear the change fingerprint: with
    // it kept, an unchanged page was "skipped" and no audit was ever saved,
    // while BIX had already told the user the task was complete.
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO scheduled_rescans (user_id, workspace_id, url, frequency, next_run_at)
       VALUES ($1, $2, $3, 'once', NOW())
       ON CONFLICT (user_id, COALESCE(workspace_id, '00000000-0000-0000-0000-000000000000'::uuid), url)
       DO UPDATE SET next_run_at = NOW(), enabled = TRUE, updated_at = NOW(),
                     last_change_fingerprint = NULL, last_change_snapshot = NULL
       RETURNING id`,
      [task.user_id, workspaceId, normalized],
    );
    scheduled.push(normalized);
    if (rows[0]?.id) scheduleIds.push(String(rows[0].id));
  }

  return {
    scheduled_count: scheduled.length,
    urls: scheduled,
    // Settled one by one by settleScheduledAuditTasks as the audits finish.
    pending_schedule_ids: scheduleIds,
    pending_urls: scheduled,
    audits: [],
    failures: [],
  };
}

async function executeScheduleRescan(task: AgentTask): Promise<Record<string, unknown>> {
  const rawUrl = (task.payload.url as string) || '';
  const frequency = (task.payload.frequency as string) || 'weekly';
  if (!rawUrl) throw new Error('No URL provided');

  const allowed = ((TIER_LIMITS[taskTier(task)] as any).allowedRescanFrequencies || []) as readonly string[];
  if (!allowed.includes(frequency)) {
    throw new Error(
      allowed.length
        ? `Your plan supports ${allowed.join(', ')} rescans, not ${frequency}.`
        : 'Scheduled rescans are not included in your plan.',
    );
  }

  const url = normalizeTaskUrl(rawUrl);
  const workspaceId = await taskWorkspaceId(task);
  const { rows: existing } = await getPool().query(
    `SELECT 1 FROM scheduled_rescans
      WHERE user_id = $1 AND workspace_id IS NOT DISTINCT FROM $2 AND url = $3 AND enabled = TRUE AND frequency <> 'once'`,
    [task.user_id, workspaceId, url],
  );
  if (!existing.length) await assertRescanCapacity(task, workspaceId, 1);

  if (!workspaceId) throw new Error('No workspace found for this account');
  await createScheduledRescan(task.user_id, workspaceId, url, frequency);

  return { url, frequency, status: 'scheduled' };
}

async function executeAddCompetitor(task: AgentTask): Promise<Record<string, unknown>> {
  // BIX sends { url }; older payloads used competitor_url.
  const rawUrl = String(task.payload.url || task.payload.competitor_url || '');
  if (!rawUrl) throw new Error('Competitor URL is required');

  const competitorUrl = normalizeTaskUrl(rawUrl);
  const canonicalDomain = new URL(competitorUrl).hostname.replace(/^www\./, '').toLowerCase();

  const pool = getPool();
  const maxCompetitors = Number(TIER_LIMITS[taskTier(task)]?.competitors || 0);
  const { rows: countRows } = await pool.query<{ count: string }>(
    'SELECT COUNT(*)::text AS count FROM competitor_tracking WHERE user_id = $1',
    [task.user_id],
  );
  const current = Number(countRows[0]?.count || 0);
  const { rows: dup } = await pool.query(
    'SELECT 1 FROM competitor_tracking WHERE user_id = $1 AND competitor_url = $2',
    [task.user_id, competitorUrl],
  );
  if (!dup.length && current >= maxCompetitors) {
    throw new Error(`Your plan allows ${maxCompetitors} competitor${maxCompetitors === 1 ? '' : 's'}. Upgrade to track more.`);
  }

  const workspaceId = await taskWorkspaceId(task);
  // The old insert used a non-existent target_url column and omitted the
  // NOT NULL nickname, so every BIX "add competitor" task failed.
  const res = await pool.query(
    `INSERT INTO competitor_tracking
       (user_id, competitor_url, nickname, monitoring_enabled, next_monitor_at, canonical_domain, workspace_id)
     VALUES ($1, $2, $3, TRUE, NOW(), $4, $5)
     ON CONFLICT (user_id, competitor_url) DO UPDATE SET
       monitoring_enabled = TRUE,
       workspace_id = COALESCE(competitor_tracking.workspace_id, $5),
       updated_at = NOW()
     RETURNING id, (xmax = 0) AS inserted`,
    [task.user_id, competitorUrl, canonicalDomain.slice(0, 80), canonicalDomain, workspaceId],
  );

  return {
    competitor_url: competitorUrl,
    competitor_id: res.rows[0]?.id,
    added: Boolean(res.rows[0]?.inserted),
  };
}

async function executeScanMentions(task: AgentTask): Promise<Record<string, unknown>> {
  const brand = (task.payload.brand as string) || '';
  const domain = (task.payload.domain as string) || '';
  if (!brand) throw new Error('Brand name is required for mention scanning');

  const results = await trackBrandMentions(brand, domain || brand);
  const totalMentions = results.mentions.length;

  // Persist the scan
  await persistMentionScan(task.user_id, brand, domain || brand, results.mentions);

  return {
    brand,
    domain: domain || brand,
    total_mentions: totalMentions,
    sources_checked: results.sources_checked,
    top_mentions: results.mentions.slice(0, 5).map((m) => ({
      source: m.source,
      title: m.title,
      url: m.url,
    })),
  };
}

async function executeRunCitationTest(task: AgentTask): Promise<Record<string, unknown>> {
  const query = String(task.payload.query || '').trim();
  const brandName = String(task.payload.brand_name || '').trim();
  if (!query) throw new Error('Query/keyword is required for citation testing');

  const pool = getPool();
  const workspaceId = await taskWorkspaceId(task);

  // citation_tests.url is NOT NULL and the old insert never set it (nor the
  // NOT NULL queries column), so every BIX citation test failed. Use the URL
  // from the message, else the user's most recent audited URL.
  let url = String(task.payload.url || '').trim();
  if (!url) {
    const { rows } = await pool.query<{ url: string }>(
      `SELECT url FROM audits WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [task.user_id],
    );
    url = rows[0]?.url || '';
  }
  if (!url) throw new Error('Run an audit first (or include your site URL) so the citation test knows which site to check.');
  url = normalizeTaskUrl(url);

  // Citation testing starts at Alignment (owner rule, 17 Dec 2026).
  if (!meetsMinimumTier(taskTier(task), 'alignment')) {
    throw new Error('Citation testing is included from the Alignment plan up.');
  }

  // Monthly allowance check mirrors the Citations page gate.
  const monthlyCap = Number((TIER_LIMITS[taskTier(task)] as any).maxCitationTestsPerMonth ?? 0);
  if (monthlyCap >= 0) {
    const { rows: used } = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM citation_tests
        WHERE user_id = $1 AND created_at >= date_trunc('month', NOW())`,
      [task.user_id],
    );
    if (Number(used[0]?.count || 0) >= monthlyCap) {
      throw new Error(`Monthly citation test allowance reached (${monthlyCap}).`);
    }
  }

  // Alignment free trial: 2 citation tests per week, 4 in total.
  const trialQuota = await checkCitationTrialQuota(task.user_id);
  if (!trialQuota.allowed) throw new Error(trialQuota.error);

  const testRes = await pool.query(
    `INSERT INTO citation_tests (user_id, workspace_id, url, queries, brand_name, status, query_source)
     VALUES ($1, $2, $3, $4::jsonb, $5, 'pending', 'user_authored')
     RETURNING id`,
    [task.user_id, workspaceId, url, JSON.stringify([query]), brandName || null],
  );

  return {
    citation_test_id: testRes.rows[0]?.id,
    query,
    url,
    brand_name: brandName,
    status: 'created',
    message: 'Citation test created. Run it from the Citations page to see full results.',
  };
}

/* ────────────────────────────────────────────────────────────────────────────
 * Background Worker - sequential task processor
 * ──────────────────────────────────────────────────────────────────────────── */
let workerInterval: ReturnType<typeof setInterval> | null = null;
let isProcessing = false;

// Exponential backoff for repeated errors (recovers automatically)
const MAX_CONSECUTIVE_ERRORS = 5;
let consecutiveErrors = 0;
let backoffUntil = 0;

function isSchemaError(msg: string): boolean {
  return /does not exist|undefined column|relation .* does not exist/i.test(msg);
}

// PgBouncer / pg-pool transient network drops, the pool creates a fresh
// connection automatically on the next tick; these should not count toward
// the schema-error backoff counter and are not actionable in logs.
function isConnectionError(msg: string): boolean {
  return /connection terminated|connection timeout|connection refused|ECONNRESET|ETIMEDOUT|ENOTFOUND/i.test(msg);
}

export async function processNextTask(): Promise<boolean> {
  // Guard against concurrent execution
  if (isProcessing) return false;
  isProcessing = true;

  try {
    const pool = getPool();

    // Claim the oldest pending task atomically.
    // Use .catch() so a PgBouncer idle-connection drop returns null instead of
    // propagating, the pool creates a fresh connection on the next poll tick.
    const res = await pool.query(
      `UPDATE agent_tasks
       SET status = 'running', started_at = NOW()
       WHERE id = (
         SELECT id FROM agent_tasks
         WHERE status = 'pending'
         ORDER BY created_at ASC
         LIMIT 1
         FOR UPDATE SKIP LOCKED
       )
       RETURNING *`,
    ).catch((connErr: Error) => {
      if (isConnectionError(connErr?.message || '')) return null;
      throw connErr;
    });

    if (!res || !res.rows.length) return false;

    const task = res.rows[0] as AgentTask;

    // Stream real execution state to the user's connected BIX clients.
    pushToUser(task.user_id, 'job.queued', {
      invocationId: task.id,
      state: 'running',
      message: `Task started: ${friendlyTaskName(task.task_type)}`,
      taskType: task.task_type,
      timestamp: new Date().toISOString(),
    });

    try {
      // Execute with timeout
      const result = await Promise.race([
        executeTask(task),
        new Promise<never>((_, reject) =>
          setTimeout(() => reject(new Error('Task timed out')), TASK_TIMEOUT_MS),
        ),
      ]);

      // Queued audits are not done until each audit is saved. Keep the task
      // running; settleScheduledAuditTasks completes or fails it later.
      if (task.task_type === 'schedule_audits') {
        await pool.query(`UPDATE agent_tasks SET result = $1 WHERE id = $2`, [JSON.stringify(result), task.id]);
        pushToUser(task.user_id, 'job.queued', {
          invocationId: task.id,
          state: 'running',
          message: `Audit queued for ${(result.urls as string[]).join(', ')}`,
          taskType: task.task_type,
          timestamp: new Date().toISOString(),
        });
        return true;
      }

      // Mark completed
      await pool.query(
        `UPDATE agent_tasks SET status = 'completed', result = $1, completed_at = NOW()
         WHERE id = $2`,
        [JSON.stringify(result), task.id],
      );

      // Stream completion to the user's connected BIX clients.
      pushToUser(task.user_id, 'result.available', {
        invocationId: task.id,
        state: 'completed',
        message: `Task completed: ${friendlyTaskName(task.task_type)}`,
        taskType: task.task_type,
        timestamp: new Date().toISOString(),
      });

      // Notify user
      await createUserNotification({
        userId: task.user_id,
        eventType: 'agent_task_completed',
        title: friendlyTaskDoneTitle(task.task_type),
        message: friendlyTaskResult(task.task_type, result),
        metadata: { task_id: task.id, task_type: task.task_type },
      });

      return true;
    } catch (err: any) {
      const errorMsg = err?.message || 'Unknown error';
      await pool.query(
        `UPDATE agent_tasks SET status = 'failed', error = $1, completed_at = NOW()
         WHERE id = $2`,
        [errorMsg.slice(0, 500), task.id],
      );

      // Stream failure to the user's connected BIX clients.
      pushToUser(task.user_id, 'failed', {
        invocationId: task.id,
        state: 'failed',
        message: `Task failed: ${friendlyTaskName(task.task_type)}`,
        taskType: task.task_type,
        timestamp: new Date().toISOString(),
      });

      await createUserNotification({
        userId: task.user_id,
        eventType: 'agent_task_failed',
        title: `Task failed: ${friendlyTaskName(task.task_type)}`,
        message: errorMsg.slice(0, 200),
        metadata: { task_id: task.id, task_type: task.task_type },
      });

      return true;
    }
  } finally {
    isProcessing = false;
  }
}

function friendlyTaskName(type: AgentTaskType): string {
  const names: Record<AgentTaskType, string> = {
    schedule_audits: 'Schedule Audits',
    run_citation_test: 'Citation Test',
    add_competitor: 'Add Competitor',
    scan_mentions: 'Mention Scan',
    schedule_rescan: 'Schedule Rescan',
  };
  return names[type] || type;
}

function friendlyTaskDoneTitle(type: AgentTaskType): string {
  // A citation test task only creates the test; it does not run it.
  if (type === 'run_citation_test') return 'Citation test ready to run';
  return `Task completed: ${friendlyTaskName(type)}`;
}

function friendlyTaskResult(type: AgentTaskType, result: Record<string, unknown>): string {
  switch (type) {
    case 'schedule_audits': {
      const audits = Array.isArray(result.audits) ? result.audits.length : 0;
      return `${audits} of ${result.scheduled_count ?? 0} audit${result.scheduled_count === 1 ? '' : 's'} saved. Open Reports to see ${audits === 1 ? 'it' : 'them'}.`;
    }
    case 'scan_mentions':
      return `Found ${result.total_mentions ?? 0} mentions for "${result.brand ?? ''}" across ${result.sources_checked ?? 0} sources.`;
    case 'add_competitor':
      return `Competitor ${result.competitor_url ?? ''} ${result.added ? 'added and queued for monitoring' : 'was already tracked'}.`;
    case 'schedule_rescan':
      return `Rescan scheduled for ${result.url ?? ''} (${result.frequency ?? 'weekly'}).`;
    case 'run_citation_test':
      return `Citation test created for "${result.query ?? ''}". It has not run yet: open the Citations page to run it and see results.`;
    default:
      return 'Task completed successfully.';
  }
}

/* ────────────────────────────────────────────────────────────────────────────
 * Queued audits: settle BIX tasks from the scheduled audit loop
 * ──────────────────────────────────────────────────────────────────────────── */

export type ScheduledAuditOutcome =
  | { kind: 'completed'; auditId: string; score?: number | null }
  | { kind: 'failed'; reason: string }
  | { kind: 'skipped'; reason: string };

/** Plain wording for why a queued audit produced no report. */
export function queuedAuditFailureText(outcome: Exclude<ScheduledAuditOutcome, { kind: 'completed' }>): string {
  const reason = outcome.reason.toLowerCase();
  if (reason.includes('scrape_unavailable') || reason.includes('scrape')) return 'The page could not be loaded, so no audit was saved.';
  if (reason.includes('plan')) return 'Your plan does not include background audits, so no audit was saved.';
  if (reason.includes('invalid')) return 'The address is not a public web page, so no audit was saved.';
  if (outcome.kind === 'skipped') return 'The page had not changed since its last audit, so no new audit was saved.';
  return 'The audit could not finish, so no audit was saved.';
}

/**
 * Called by the scheduled audit loop for every finished, failed or skipped
 * row. Moves the matching BIX "schedule audits" tasks forward and finishes
 * them only when every URL has a saved audit or a stated failure.
 */
export async function settleScheduledAuditTasks(params: {
  userId: string;
  scheduleId: string;
  url: string;
  outcome: ScheduledAuditOutcome;
}): Promise<number> {
  const pool = getPool();
  const { rows } = await pool.query<AgentTask>(
    `SELECT * FROM agent_tasks
      WHERE user_id = $1 AND task_type = 'schedule_audits' AND status = 'running'
        AND result -> 'pending_schedule_ids' ? $2`,
    [params.userId, params.scheduleId],
  );

  let settled = 0;
  for (const task of rows) {
    const result = { ...(task.result || {}) } as Record<string, any>;
    const pendingIds: string[] = Array.isArray(result.pending_schedule_ids) ? result.pending_schedule_ids : [];
    const ids = pendingIds.filter((id) => id !== params.scheduleId);
    if (ids.length === pendingIds.length) continue;
    result.pending_schedule_ids = ids;
    result.pending_urls = (Array.isArray(result.pending_urls) ? result.pending_urls : []).filter((u: string) => u !== params.url);
    result.audits = Array.isArray(result.audits) ? result.audits : [];
    result.failures = Array.isArray(result.failures) ? result.failures : [];

    if (params.outcome.kind === 'completed') {
      result.audits.push({ url: params.url, audit_id: params.outcome.auditId, score: params.outcome.score ?? null });
    } else {
      result.failures.push({ url: params.url, reason: queuedAuditFailureText(params.outcome) });
    }

    const done = ids.length === 0;
    const succeeded = result.audits.length > 0;
    const status = done ? (succeeded ? 'completed' : 'failed') : 'running';
    const error = done && !succeeded ? result.failures.map((f: any) => `${f.url}: ${f.reason}`).join(' ').slice(0, 500) : null;

    const upd = await pool.query(
      `UPDATE agent_tasks
          SET result = $1, status = $2::varchar, error = $3,
              completed_at = CASE WHEN $2::varchar = 'running' THEN NULL ELSE NOW() END
        WHERE id = $4 AND status = 'running'`,
      [JSON.stringify(result), status, error, task.id],
    );
    if (!upd.rowCount) continue;
    settled++;

    if (params.outcome.kind === 'completed') {
      const score = params.outcome.score;
      await createUserNotification({
        userId: task.user_id,
        eventType: 'agent_task_completed',
        title: `Audit saved: ${params.url}`,
        message: `${Number.isFinite(Number(score)) && score !== null ? `Score ${score}. ` : ''}The report is in Reports.`,
        metadata: { task_id: task.id, task_type: task.task_type, audit_id: params.outcome.auditId, url: params.url },
      }).catch(() => undefined);
    } else {
      await createUserNotification({
        userId: task.user_id,
        eventType: 'agent_task_failed',
        title: `Audit not saved: ${params.url}`,
        message: queuedAuditFailureText(params.outcome),
        metadata: { task_id: task.id, task_type: task.task_type, url: params.url },
      }).catch(() => undefined);
    }

    if (done) {
      pushToUser(task.user_id, succeeded ? 'result.available' : 'failed', {
        invocationId: task.id,
        state: succeeded ? 'completed' : 'failed',
        message: succeeded
          ? friendlyTaskResult('schedule_audits', result)
          : 'No audit was saved. Open the task list for the reason.',
        taskType: task.task_type,
        timestamp: new Date().toISOString(),
      });
    }
  }
  return settled;
}

/** How long a queued audit may wait before BIX reports it as not run. */
export const QUEUED_AUDIT_DEADLINE_MS = 30 * 60 * 1000;

/**
 * Fail queued-audit tasks whose audits never ran (for example when the
 * background audit loop is not running), so BIX never shows them as pending
 * forever or implies a result exists.
 */
export async function failStaleQueuedAuditTasks(now = Date.now()): Promise<number> {
  const pool = getPool();
  const cutoff = new Date(now - QUEUED_AUDIT_DEADLINE_MS).toISOString();
  const { rows } = await pool.query<AgentTask>(
    `UPDATE agent_tasks
        SET status = 'failed', completed_at = NOW(),
            error = 'The audit did not run within 30 minutes, so no report was saved. Start it from the audit page instead.'
      WHERE task_type = 'schedule_audits' AND status = 'running' AND started_at < $1
      RETURNING *`,
    [cutoff],
  );
  for (const task of rows) {
    await createUserNotification({
      userId: task.user_id,
      eventType: 'agent_task_failed',
      title: 'Queued audit did not run',
      message: 'No report was saved. Start the audit from the audit page instead.',
      metadata: { task_id: task.id, task_type: task.task_type },
    }).catch(() => undefined);
  }
  return rows.length;
}

/* ────────────────────────────────────────────────────────────────────────────
 * Worker lifecycle
 * ──────────────────────────────────────────────────────────────────────────── */
const WORKER_POLL_MS = 10_000; // Poll every 10 seconds

export function startTaskWorker(): void {
  if (workerInterval) return; // Already running
  console.log('[AgentTaskService] Starting background task worker');
  consecutiveErrors = 0;
  backoffUntil = 0;
  let lastStaleSweep = 0;
  workerInterval = setInterval(() => {
    // Skip processing during backoff cooldown
    if (new Date().getTime() < backoffUntil) return;

    if (Date.now() - lastStaleSweep > 5 * 60 * 1000) {
      lastStaleSweep = Date.now();
      void failStaleQueuedAuditTasks().catch((err) =>
        console.warn('[AgentTaskService] Stale queued-audit sweep failed:', err?.message || err),
      );
    }

    void processNextTask()
      .then(() => { consecutiveErrors = 0; backoffUntil = 0; })
      .catch((err) => {
        const msg = err?.message || '';
        // Transient connection drops: pool self-heals, no backoff needed.
        if (isConnectionError(msg)) {
          console.warn('[AgentTaskService] Transient connection drop (pool will reconnect):', msg);
          return;
        }
        consecutiveErrors++;
        if (isSchemaError(msg) && consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
          // Backoff exponentially: 30s, 60s, 120s, 240s... capped at 10 min
          const backoffMs = Math.min(30_000 * Math.pow(2, consecutiveErrors - MAX_CONSECUTIVE_ERRORS), 600_000);
          backoffUntil = new Date().getTime() + backoffMs;
          console.warn(`[AgentTaskService] Backing off for ${backoffMs / 1000}s after ${consecutiveErrors} errors: ${msg}`);
        } else {
          console.error('[AgentTaskService] Worker error:', msg);
        }
      });
  }, WORKER_POLL_MS);
}

export function stopTaskWorker(): void {
  if (workerInterval) {
    clearInterval(workerInterval);
    workerInterval = null;
    console.log('[AgentTaskService] Stopped background task worker');
  }
}
