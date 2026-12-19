/**
 * Monitors API: one place to see and manage every monitor a user has.
 *
 *   GET    /api/features/monitors                 list all monitors + settings + pause
 *   PUT    /api/features/monitors/settings        auto-add, channels, Slack/webhook URLs
 *   PATCH  /api/features/monitors/:type/:id       enabled, frequency, depth
 *   DELETE /api/features/monitors/:type/:id       remove (Brand Check: switch off)
 *
 * Types: scheduled_rescan | competitor | citation_job | brand_check | project_scan.
 * Every query is scoped to the signed-in user (and workspace for rescans).
 * "Pause all monitoring" (PR 450) stays separate and still wins over all of this.
 */
import { Router, Request, Response } from 'express';
import { TIER_LIMITS, uiTierFromCanonical } from '@aivis/shared-types';
import { meetsMinimumTier } from '@aivis/shared-types/server';
import { getPool } from '../services/postgresql.js';
import {
  ensureMonitorSettingsSchema,
  getMonitorSettings,
  MonitorSettingsError,
  normalizeCheckDepth,
  updateMonitorSettings,
} from '../services/monitorSettings.js';
import { getMonitoringPause } from '../services/monitoringPause.js';
import {
  deleteScheduledRescan,
  updateScheduledRescan,
} from '../services/scheduledRescanService.js';
import {
  deleteScheduledJob,
  toggleScheduledJob,
  updateScheduledJobInterval,
} from '../services/citationScheduler.js';

const router = Router();

const COMPETITOR_FREQUENCIES = ['daily', 'weekly', 'biweekly', 'monthly'];
const CITATION_INTERVAL_HOURS = [24, 168, 180, 360, 720];
const BRAND_INTERVAL_MINUTES = [15, 30, 60, 180, 360, 720, 1440];
const TYPES = ['scheduled_rescan', 'competitor', 'citation_job', 'brand_check', 'project_scan'] as const;
const PROJECT_FREQUENCIES = ['daily', 'weekly', 'biweekly', 'monthly'];
type Type = (typeof TYPES)[number];

function uiTier(req: Request): string {
  return uiTierFromCanonical(((req.user as any)?.tier || 'observer') as any) as string;
}

function iso(v: unknown): string | null {
  if (!v) return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** What each choice costs, shown next to the control before anything runs. */
function costInfo(tier: string) {
  const limits = (TIER_LIMITS as any)[tier] || TIER_LIMITS.observer;
  return {
    quickCheck: 'Fresh crawl scored by the rule engine. No AI models, no monthly audit used.',
    fullAudit: `Full AI audit. Uses 1 of your ${limits.scansPerMonth} monthly audits each run (or 1 pack credit when they run out). Skipped when the page has not changed.`,
    citationJob: 'Runs AI citation ranking queries on every run. Not charged to your audits or credits.',
    brandCheck: 'Searches public sources for new mentions on each run. Uses your free monthly mention scans only and never spends credits.',
    projectScan: `Full AI audit of the whole site. Uses 1 of your ${limits.scansPerMonth} monthly audits each run (or 1 pack credit when they run out).`,
  };
}

router.get('/', async (req: Request, res: Response) => {
  try {
    const userId = req.user!.id;
    const workspaceId = req.workspace!.id;
    const tier = uiTier(req);
    await ensureMonitorSettingsSchema();
    const pool = getPool();

    const [settings, pause, rescans, competitors, citationJobs, brand, projects] = await Promise.all([
      getMonitorSettings(userId),
      getMonitoringPause(userId),
      pool.query(
        `SELECT id, url, frequency, enabled, check_depth, next_run_at, last_run_at, last_audit_id
           FROM scheduled_rescans WHERE user_id = $1 AND workspace_id = $2 ORDER BY created_at ASC`,
        [userId, workspaceId],
      ),
      pool.query(
        `SELECT id, competitor_url, nickname, monitoring_enabled, monitor_frequency, check_depth,
                next_monitor_at, last_checked_at, COALESCE(auto_discovered, FALSE) AS auto_discovered
           FROM competitor_tracking WHERE user_id = $1 ORDER BY created_at ASC`,
        [userId],
      ),
      pool
        .query(
          `SELECT id, target_url, interval_hours, is_active, next_run_at, last_run_at
             FROM citation_scheduled_jobs WHERE user_id = $1 ORDER BY created_at ASC`,
          [userId],
        )
        .catch(() => ({ rows: [] as any[] })),
      pool
        .query(
          `SELECT monitoring_enabled, check_interval_minutes, next_check_at, brand_name
             FROM brand_integrity_configs WHERE user_id = $1 LIMIT 1`,
          [userId],
        )
        .catch(() => ({ rows: [] as any[] })),
      // Projects are the sites your audits created, in organizations you own.
      pool
        .query(
          `SELECT p.id, p.domain, COALESCE(p.auto_scan_enabled, FALSE) AS auto_scan_enabled,
                  p.auto_scan_frequency, p.auto_scan_last_run_at
             FROM v1_projects p
             JOIN organizations o ON o.id = p.org_id
            WHERE o.owner_user_id = $1
            ORDER BY p.created_at ASC`,
          [userId],
        )
        .catch(() => ({ rows: [] as any[] })),
    ]);

    const limits = (TIER_LIMITS as any)[tier] || TIER_LIMITS.observer;
    const b = brand.rows[0];

    return res.json({
      success: true,
      data: {
        tier,
        paused: pause.paused,
        pausedAt: pause.pausedAt,
        settings: {
          autoAddMonitors: settings.autoAddMonitors,
          slackWebhookUrl: settings.slackWebhookUrl,
          webhookUrl: settings.webhookUrl,
          webhookSecret: settings.webhookSecret,
          channels: settings.channels,
        },
        costs: costInfo(tier),
        options: {
          rescanFrequencies: limits.allowedRescanFrequencies || [],
          competitorFrequencies: COMPETITOR_FREQUENCIES,
          citationIntervalHours: CITATION_INTERVAL_HOURS,
          brandIntervalMinutes: BRAND_INTERVAL_MINUTES,
          canUseCitationJobs: meetsMinimumTier(((req.user as any)?.tier || 'observer') as any, 'signal'),
          projectFrequencies: PROJECT_FREQUENCIES,
          canUseProjectScans: meetsMinimumTier(((req.user as any)?.tier || 'observer') as any, 'alignment'),
        },
        monitors: {
          scheduled_rescan: rescans.rows.map((r: any) => ({
            id: r.id,
            target: r.url,
            enabled: r.enabled === true,
            frequency: r.frequency,
            depth: normalizeCheckDepth(r.check_depth) || 'quick',
            nextRunAt: iso(r.next_run_at),
            lastRunAt: iso(r.last_run_at),
            lastAuditId: r.last_audit_id || null,
          })),
          competitor: competitors.rows.map((r: any) => ({
            id: r.id,
            target: r.competitor_url,
            label: r.nickname || null,
            enabled: r.monitoring_enabled === true,
            frequency: r.monitor_frequency || 'daily',
            depth: normalizeCheckDepth(r.check_depth) || 'quick',
            nextRunAt: iso(r.next_monitor_at),
            lastRunAt: iso(r.last_checked_at),
            autoAdded: r.auto_discovered === true,
          })),
          citation_job: citationJobs.rows.map((r: any) => ({
            id: r.id,
            target: r.target_url,
            enabled: r.is_active === true,
            intervalHours: Number(r.interval_hours) || 168,
            nextRunAt: iso(r.next_run_at),
            lastRunAt: iso(r.last_run_at),
          })),
          brand_check: b
            ? [
                {
                  id: 'brand',
                  target: b.brand_name || null,
                  enabled: b.monitoring_enabled === true,
                  intervalMinutes: Number(b.check_interval_minutes) || 60,
                  nextRunAt: iso(b.next_check_at),
                },
              ]
            : [],
          project_scan: projects.rows.map((r: any) => {
            const freq = PROJECT_FREQUENCIES.includes(r.auto_scan_frequency) ? r.auto_scan_frequency : 'weekly';
            const days = freq === 'daily' ? 1 : freq === 'biweekly' ? 14 : freq === 'monthly' ? 30 : 7;
            const last = r.auto_scan_last_run_at ? new Date(r.auto_scan_last_run_at) : null;
            return {
              id: r.id,
              target: r.domain,
              enabled: r.auto_scan_enabled === true,
              frequency: freq,
              depth: 'full',
              lastRunAt: iso(last),
              // The scheduler checks every 6 hours, so this is the earliest time it can run.
              nextRunAt: last ? new Date(last.getTime() + days * 86400000).toISOString() : null,
            };
          }),
        },
      },
    });
  } catch (err: any) {
    console.error('[monitors] list failed:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to load monitors' });
  }
});

router.put('/settings', async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const settings = await updateMonitorSettings(req.user!.id, {
      autoAddMonitors: body.autoAddMonitors,
      slackWebhookUrl: body.slackWebhookUrl,
      webhookUrl: body.webhookUrl,
      channels: body.channels,
    });
    return res.json({ success: true, data: settings });
  } catch (err: any) {
    if (err instanceof MonitorSettingsError) {
      return res.status(400).json({ success: false, error: err.message });
    }
    console.error('[monitors] settings update failed:', err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to save monitor settings' });
  }
});

function parseType(raw: unknown): Type | null {
  const v = String(raw || '');
  return (TYPES as readonly string[]).includes(v) ? (v as Type) : null;
}

router.patch('/:type/:id', async (req: Request, res: Response) => {
  const type = parseType(req.params.type);
  if (!type) return res.status(400).json({ success: false, error: 'Unknown monitor type' });
  const userId = req.user!.id;
  const workspaceId = req.workspace!.id;
  const id = String(req.params.id);
  const body = req.body || {};
  const enabled = typeof body.enabled === 'boolean' ? body.enabled : undefined;
  const depth = body.depth === undefined ? undefined : normalizeCheckDepth(body.depth);
  if (body.depth !== undefined && !depth) {
    return res.status(400).json({ success: false, error: 'depth must be quick or full' });
  }

  try {
    await ensureMonitorSettingsSchema();
    const pool = getPool();

    if (type === 'scheduled_rescan') {
      let frequency: string | undefined;
      if (body.frequency !== undefined) {
        const allowed = ((TIER_LIMITS as any)[uiTier(req)]?.allowedRescanFrequencies || []) as string[];
        if (!allowed.includes(String(body.frequency))) {
          return res.status(400).json({ success: false, error: `Your plan allows: ${allowed.join(', ')}` });
        }
        frequency = String(body.frequency);
      }
      const updated = await updateScheduledRescan(id, userId, workspaceId, { frequency, enabled });
      if (!updated) return res.status(404).json({ success: false, error: 'Monitor not found' });
      if (depth) {
        await pool.query(
          `UPDATE scheduled_rescans SET check_depth = $1, updated_at = NOW()
            WHERE id = $2 AND user_id = $3 AND workspace_id = $4`,
          [depth, id, userId, workspaceId],
        );
      }
      return res.json({ success: true });
    }

    if (type === 'competitor') {
      const frequency =
        body.frequency === undefined
          ? null
          : COMPETITOR_FREQUENCIES.includes(String(body.frequency))
            ? String(body.frequency)
            : undefined;
      if (frequency === undefined) {
        return res.status(400).json({ success: false, error: 'Unknown frequency' });
      }
      const { rows } = await pool.query(
        `UPDATE competitor_tracking
            SET monitoring_enabled = COALESCE($1, monitoring_enabled),
                monitor_frequency = COALESCE($2, monitor_frequency),
                check_depth = COALESCE($3, check_depth),
                next_monitor_at = CASE WHEN $1 = TRUE THEN NOW() ELSE next_monitor_at END,
                updated_at = NOW()
          WHERE id = $4 AND user_id = $5
          RETURNING id`,
        [enabled ?? null, frequency, depth ?? null, id, userId],
      );
      if (!rows[0]) return res.status(404).json({ success: false, error: 'Monitor not found' });
      return res.json({ success: true });
    }

    if (type === 'citation_job') {
      if (!meetsMinimumTier(((req.user as any)?.tier || 'observer') as any, 'signal')) {
        return res.status(403).json({ success: false, error: 'Scheduled citation checks need the Signal plan' });
      }
      if (body.intervalHours !== undefined) {
        const hours = Number(body.intervalHours);
        if (!CITATION_INTERVAL_HOURS.includes(hours)) {
          return res.status(400).json({ success: false, error: 'Unknown interval' });
        }
        const job = await updateScheduledJobInterval(id, userId, hours);
        if (!job) return res.status(404).json({ success: false, error: 'Monitor not found' });
      }
      if (enabled !== undefined) {
        const job = await toggleScheduledJob(id, userId, enabled);
        if (!job) return res.status(404).json({ success: false, error: 'Monitor not found' });
      }
      return res.json({ success: true });
    }

    if (type === 'project_scan') {
      if (!meetsMinimumTier(((req.user as any)?.tier || 'observer') as any, 'alignment')) {
        return res.status(403).json({ success: false, error: 'Project auto-scans start on the Alignment plan' });
      }
      let frequency: string | null = null;
      if (body.frequency !== undefined) {
        if (!PROJECT_FREQUENCIES.includes(String(body.frequency))) {
          return res.status(400).json({ success: false, error: 'Unknown frequency' });
        }
        frequency = String(body.frequency);
      }
      const { rows } = await pool.query(
        `UPDATE v1_projects p
            SET auto_scan_enabled = COALESCE($1, p.auto_scan_enabled),
                auto_scan_frequency = COALESCE($2, p.auto_scan_frequency)
           FROM organizations o
          WHERE p.id = $3 AND o.id = p.org_id AND o.owner_user_id = $4
          RETURNING p.id`,
        [enabled ?? null, frequency, id, userId],
      );
      if (!rows[0]) return res.status(404).json({ success: false, error: 'Monitor not found' });
      return res.json({ success: true });
    }

    // brand_check: one per user
    if (body.intervalMinutes !== undefined && !BRAND_INTERVAL_MINUTES.includes(Number(body.intervalMinutes))) {
      return res.status(400).json({ success: false, error: 'Unknown interval' });
    }
    if (enabled === true) {
      const { rows } = await pool.query(
        `SELECT brand_name FROM brand_integrity_configs WHERE user_id = $1 LIMIT 1`,
        [userId],
      );
      if (!String(rows[0]?.brand_name || '').trim()) {
        return res.status(400).json({
          success: false,
          error: 'Set your brand name on the Brand Check page before turning on automatic checks',
        });
      }
    }
    const { rows } = await pool.query(
      `UPDATE brand_integrity_configs
          SET monitoring_enabled = COALESCE($1, monitoring_enabled),
              check_interval_minutes = COALESCE($2, check_interval_minutes),
              next_check_at = CASE WHEN $1 = TRUE THEN NOW() ELSE next_check_at END,
              updated_at = NOW()
        WHERE user_id = $3
        RETURNING user_id`,
      [enabled ?? null, body.intervalMinutes !== undefined ? Number(body.intervalMinutes) : null, userId],
    );
    if (!rows[0]) return res.status(404).json({ success: false, error: 'Set up Brand Check first' });
    return res.json({ success: true });
  } catch (err: any) {
    console.error(`[monitors] update ${type} failed:`, err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to update monitor' });
  }
});

router.delete('/:type/:id', async (req: Request, res: Response) => {
  const type = parseType(req.params.type);
  if (!type) return res.status(400).json({ success: false, error: 'Unknown monitor type' });
  const userId = req.user!.id;
  const id = String(req.params.id);
  try {
    let removed = false;
    if (type === 'scheduled_rescan') {
      removed = await deleteScheduledRescan(id, userId, req.workspace!.id);
    } else if (type === 'competitor') {
      const r = await getPool().query(`DELETE FROM competitor_tracking WHERE id = $1 AND user_id = $2`, [id, userId]);
      removed = (r.rowCount ?? 0) > 0;
    } else if (type === 'citation_job') {
      removed = await deleteScheduledJob(id, userId);
    } else if (type === 'project_scan') {
      // The project is your site's history, so removing the monitor only stops auto-scans.
      const r = await getPool().query(
        `UPDATE v1_projects p SET auto_scan_enabled = FALSE
           FROM organizations o
          WHERE p.id = $1 AND o.id = p.org_id AND o.owner_user_id = $2`,
        [id, userId],
      );
      removed = (r.rowCount ?? 0) > 0;
    } else {
      // Brand Check keeps the user's facts; removing the monitor only stops automatic checks.
      const r = await getPool().query(
        `UPDATE brand_integrity_configs SET monitoring_enabled = FALSE, updated_at = NOW() WHERE user_id = $1`,
        [userId],
      );
      removed = (r.rowCount ?? 0) > 0;
    }
    if (!removed) return res.status(404).json({ success: false, error: 'Monitor not found' });
    return res.json({ success: true });
  } catch (err: any) {
    console.error(`[monitors] delete ${type} failed:`, err?.message || err);
    return res.status(500).json({ success: false, error: 'Failed to remove monitor' });
  }
});

export default router;
