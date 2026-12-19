/**
 * Monitor settings: one place for a user's monitor preferences.
 *
 *  - auto_add_monitors: whether audits and competitor discovery may create
 *    monitors on their own. Off by default (owner decision, 18 Dec 2026).
 *  - channels: per monitor type, which channels an alert goes to.
 *    Email and in-app are on by default; Slack and webhook are opt-in.
 *  - slack_webhook_url / webhook_url: where the optional channels deliver.
 *
 * notifyMonitorEvent() is the single sender every monitor uses, so the
 * user's channel choices apply to all of them the same way.
 */
import { createHmac, randomBytes } from 'crypto';
import { getPool } from './postgresql.js';
import { createUserNotification } from './notificationService.js';
import { normalizePublicHttpUrl } from '../lib/urlSafety.js';

export const MONITOR_TYPES = ['scheduled_rescan', 'competitor', 'citation_job', 'brand_check', 'project_scan'] as const;
export type MonitorType = (typeof MONITOR_TYPES)[number];

export const MONITOR_CHANNELS = ['email', 'in_app', 'slack', 'webhook'] as const;
export type MonitorChannel = (typeof MONITOR_CHANNELS)[number];

export type ChannelPrefs = Record<MonitorChannel, boolean>;

export const DEFAULT_CHANNELS: ChannelPrefs = { email: true, in_app: true, slack: false, webhook: false };

export type MonitorSettings = {
  autoAddMonitors: boolean;
  slackWebhookUrl: string | null;
  webhookUrl: string | null;
  webhookSecret: string | null;
  channels: Record<MonitorType, ChannelPrefs>;
};

let schemaReady: Promise<void> | null = null;

export function ensureMonitorSettingsSchema(): Promise<void> {
  if (!schemaReady) {
    const pool = getPool();
    schemaReady = (async () => {
      await pool.query(
        `CREATE TABLE IF NOT EXISTS user_monitor_settings (
           user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
           auto_add_monitors BOOLEAN NOT NULL DEFAULT FALSE,
           slack_webhook_url TEXT,
           webhook_url TEXT,
           webhook_secret TEXT,
           channels JSONB NOT NULL DEFAULT '{}'::jsonb,
           updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
         )`,
      );
      // Per-monitor depth: 'quick' (fresh crawl + rule score, no AI) or
      // 'full' (the normal audit pipeline, uses one monthly scan).
      await pool.query(
        `ALTER TABLE scheduled_rescans ADD COLUMN IF NOT EXISTS check_depth TEXT NOT NULL DEFAULT 'quick'`,
      );
      await pool.query(
        `ALTER TABLE competitor_tracking ADD COLUMN IF NOT EXISTS check_depth TEXT NOT NULL DEFAULT 'quick'`,
      );
      // Brand Check monitoring searches for this brand on each run.
      await pool.query(`ALTER TABLE brand_integrity_configs ADD COLUMN IF NOT EXISTS brand_name TEXT`);
      await pool.query(`ALTER TABLE brand_integrity_configs ADD COLUMN IF NOT EXISTS brand_domain TEXT`);
      // Project auto-scans: user-chosen frequency and when the last one was queued.
      await pool.query(
        `ALTER TABLE v1_projects ADD COLUMN IF NOT EXISTS auto_scan_frequency TEXT NOT NULL DEFAULT 'weekly'`,
      );
      await pool.query(`ALTER TABLE v1_projects ADD COLUMN IF NOT EXISTS auto_scan_last_run_at TIMESTAMPTZ`);
    })().catch((err) => {
      schemaReady = null;
      throw err;
    });
  }
  return schemaReady;
}

export function normalizeCheckDepth(value: unknown): 'quick' | 'full' | null {
  const v = String(value ?? '').trim().toLowerCase();
  return v === 'quick' || v === 'full' ? v : null;
}

function mergeChannels(raw: unknown): Record<MonitorType, ChannelPrefs> {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, any>) : {};
  const out = {} as Record<MonitorType, ChannelPrefs>;
  for (const type of MONITOR_TYPES) {
    const given = src[type] && typeof src[type] === 'object' ? src[type] : {};
    const prefs = { ...DEFAULT_CHANNELS };
    for (const ch of MONITOR_CHANNELS) {
      if (typeof given[ch] === 'boolean') prefs[ch] = given[ch];
    }
    out[type] = prefs;
  }
  return out;
}

export async function getMonitorSettings(userId: string): Promise<MonitorSettings> {
  await ensureMonitorSettingsSchema();
  const { rows } = await getPool().query(
    `SELECT auto_add_monitors, slack_webhook_url, webhook_url, webhook_secret, channels
       FROM user_monitor_settings WHERE user_id = $1 LIMIT 1`,
    [userId],
  );
  const r = rows[0];
  return {
    autoAddMonitors: r?.auto_add_monitors === true,
    slackWebhookUrl: r?.slack_webhook_url || null,
    webhookUrl: r?.webhook_url || null,
    webhookSecret: r?.webhook_secret || null,
    channels: mergeChannels(r?.channels),
  };
}

/** Slack incoming webhooks only: https://hooks.slack.com/... */
export function validateSlackWebhookUrl(raw: string): string | null {
  const v = String(raw || '').trim();
  if (!v) return '';
  try {
    const u = new URL(v);
    if (u.protocol !== 'https:' || u.hostname !== 'hooks.slack.com') return null;
    return u.toString();
  } catch {
    return null;
  }
}

/** Any public https URL (no private or local hosts). */
export function validateWebhookUrl(raw: string): string | null {
  const v = String(raw || '').trim();
  if (!v) return '';
  if (!/^https:\/\//i.test(v)) return null;
  const normalized = normalizePublicHttpUrl(v);
  return normalized.ok ? normalized.url : null;
}

export async function updateMonitorSettings(
  userId: string,
  updates: {
    autoAddMonitors?: unknown;
    slackWebhookUrl?: unknown;
    webhookUrl?: unknown;
    channels?: unknown;
  },
): Promise<MonitorSettings> {
  const current = await getMonitorSettings(userId);

  const autoAdd =
    typeof updates.autoAddMonitors === 'boolean' ? updates.autoAddMonitors : current.autoAddMonitors;

  let slack = current.slackWebhookUrl;
  if (updates.slackWebhookUrl !== undefined) {
    const v = validateSlackWebhookUrl(String(updates.slackWebhookUrl ?? ''));
    if (v === null) throw new MonitorSettingsError('Slack URL must start with https://hooks.slack.com/');
    slack = v || null;
  }

  let webhook = current.webhookUrl;
  if (updates.webhookUrl !== undefined) {
    const v = validateWebhookUrl(String(updates.webhookUrl ?? ''));
    if (v === null) throw new MonitorSettingsError('Webhook URL must be a public https:// address');
    webhook = v || null;
  }

  const secret = current.webhookSecret || `whsec_${randomBytes(24).toString('hex')}`;

  const channels = updates.channels !== undefined ? mergeChannels({ ...current.channels, ...mergeOverride(updates.channels, current.channels) }) : current.channels;

  await getPool().query(
    `INSERT INTO user_monitor_settings
       (user_id, auto_add_monitors, slack_webhook_url, webhook_url, webhook_secret, channels, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, NOW())
     ON CONFLICT (user_id) DO UPDATE SET
       auto_add_monitors = EXCLUDED.auto_add_monitors,
       slack_webhook_url = EXCLUDED.slack_webhook_url,
       webhook_url = EXCLUDED.webhook_url,
       webhook_secret = EXCLUDED.webhook_secret,
       channels = EXCLUDED.channels,
       updated_at = NOW()`,
    [userId, autoAdd, slack, webhook, secret, JSON.stringify(channels)],
  );
  return getMonitorSettings(userId);
}

/** Apply a partial { type: { channel: bool } } patch on top of the current prefs. */
function mergeOverride(
  patch: unknown,
  current: Record<MonitorType, ChannelPrefs>,
): Record<string, ChannelPrefs> {
  const out: Record<string, ChannelPrefs> = {};
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return out;
  for (const [type, prefs] of Object.entries(patch as Record<string, any>)) {
    if (!(MONITOR_TYPES as readonly string[]).includes(type)) continue;
    const next = { ...current[type as MonitorType] };
    if (prefs && typeof prefs === 'object') {
      for (const ch of MONITOR_CHANNELS) {
        if (typeof prefs[ch] === 'boolean') next[ch] = prefs[ch];
      }
    }
    out[type] = next;
  }
  return out;
}

export class MonitorSettingsError extends Error {}

/** True when this user allowed audits/discovery to add monitors on their own. */
export async function canAutoAddMonitors(userId: string): Promise<boolean> {
  try {
    return (await getMonitorSettings(userId)).autoAddMonitors;
  } catch {
    // If the setting can't be read, do not create monitors the user didn't ask for.
    return false;
  }
}

/** SQL fragment true when the user in `userIdExpr` opted in to auto-added monitors. */
export function autoAddAllowedSql(userIdExpr: string): string {
  return `EXISTS (SELECT 1 FROM user_monitor_settings ums_auto WHERE ums_auto.user_id = ${userIdExpr} AND ums_auto.auto_add_monitors = TRUE)`;
}

// ── Sending ────────────────────────────────────────────────────────────────

export type MonitorEvent = {
  userId: string;
  monitorType: MonitorType;
  /** In-app event_type, e.g. scheduled_rescan_completed. */
  eventType: string;
  title: string;
  message: string;
  url?: string | null;
  /** Link the user should open, absolute. */
  link?: string | null;
  metadata?: Record<string, unknown>;
  referenceId?: string | null;
  /** Set for alerts that need attention (drops, threats). Plain "completed" events skip email. */
  important?: boolean;
  /** Optional richer email for this event (e.g. the branded score-drop email). */
  emailOverride?: (to: string) => Promise<void>;
  /** Restrict delivery to these channels (still only those the user has on), e.g. in-app only during quiet hours. */
  onlyChannels?: MonitorChannel[];
};

export type MonitorDelivery = Partial<Record<MonitorChannel, 'sent' | 'skipped' | 'failed'>>;

const FRONTEND_URL = (process.env.FRONTEND_URL || process.env.VITE_FRONTEND_URL || 'https://aivis.biz')
  .split(',')[0]
  .trim()
  .replace(/\/+$/, '');

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

async function sendEmail(to: string, ev: MonitorEvent): Promise<boolean> {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  if (!apiKey) {
    console.log(`[MonitorAlert] No RESEND_API_KEY - email not sent: ${ev.title}`);
    return false;
  }
  const from = process.env.FROM_EMAIL || 'AiVIS Cite Ledger <noreply@mailer.aivis.biz>';
  const link = ev.link || `${FRONTEND_URL}/app/monitors`;
  const text = `${ev.title}\n\n${ev.message}${ev.url ? `\n\nURL: ${ev.url}` : ''}\n\nOpen: ${link}\n\nChange or stop these alerts: ${FRONTEND_URL}/app/monitors`;
  const html = `<div style="font-family:system-ui,sans-serif;line-height:1.6;color:#111">
<h2 style="margin:0 0 12px">${escapeHtml(ev.title)}</h2>
<p>${escapeHtml(ev.message)}</p>
${ev.url ? `<p>URL: ${escapeHtml(ev.url)}</p>` : ''}
<p><a href="${escapeHtml(link)}">Open in AiVIS</a></p>
<p style="font-size:12px;color:#666">Change or stop these alerts on your <a href="${FRONTEND_URL}/app/monitors">Monitors page</a>.</p>
</div>`;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to, subject: ev.title, text, html }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`email ${res.status}`);
  return true;
}

async function postJson(url: string, body: unknown, headers: Record<string, string> = {}): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/**
 * Send one monitor event to the channels the user picked for that monitor.
 * Never throws: a failing channel must not stop a monitor loop.
 */
export async function notifyMonitorEvent(
  ev: MonitorEvent,
  deps: { getEmail?: (userId: string) => Promise<string | null> } = {},
): Promise<MonitorDelivery> {
  const delivery: MonitorDelivery = {};
  let settings: MonitorSettings;
  try {
    settings = await getMonitorSettings(ev.userId);
  } catch (err: any) {
    console.warn(`[MonitorAlert] settings read failed, using defaults: ${err?.message || err}`);
    settings = {
      autoAddMonitors: false,
      slackWebhookUrl: null,
      webhookUrl: null,
      webhookSecret: null,
      channels: mergeChannels({}),
    };
  }
  const basePrefs = settings.channels[ev.monitorType] || DEFAULT_CHANNELS;
  const prefs = ev.onlyChannels
    ? (Object.fromEntries(
        (Object.keys(basePrefs) as MonitorChannel[]).map((c) => [c, basePrefs[c] && ev.onlyChannels!.includes(c)]),
      ) as typeof basePrefs)
    : basePrefs;

  if (prefs.in_app) {
    try {
      await createUserNotification({
        userId: ev.userId,
        eventType: ev.eventType,
        title: ev.title,
        message: ev.message,
        metadata: { ...(ev.metadata || {}), monitor_type: ev.monitorType, url: ev.url ?? null },
        referenceId: ev.referenceId ?? null,
      });
      delivery.in_app = 'sent';
    } catch (err: any) {
      delivery.in_app = 'failed';
      console.warn(`[MonitorAlert] in-app failed: ${err?.message || err}`);
    }
  } else delivery.in_app = 'skipped';

  if (prefs.email && ev.important) {
    try {
      const getEmail =
        deps.getEmail ||
        (async (id: string) => {
          const { rows } = await getPool().query(`SELECT email FROM users WHERE id = $1 LIMIT 1`, [id]);
          return rows[0]?.email || null;
        });
      const to = await getEmail(ev.userId);
      if (!to) delivery.email = 'skipped';
      else if (ev.emailOverride) {
        await ev.emailOverride(to);
        delivery.email = 'sent';
      } else delivery.email = (await sendEmail(to, ev)) ? 'sent' : 'skipped';
    } catch (err: any) {
      delivery.email = 'failed';
      console.warn(`[MonitorAlert] email failed: ${err?.message || err}`);
    }
  } else delivery.email = 'skipped';

  if (prefs.slack && settings.slackWebhookUrl) {
    try {
      const link = ev.link || `${FRONTEND_URL}/app/monitors`;
      await postJson(settings.slackWebhookUrl, {
        text: `*${ev.title}*\n${ev.message}${ev.url ? `\n${ev.url}` : ''}\n<${link}|Open in AiVIS>`,
      });
      delivery.slack = 'sent';
    } catch (err: any) {
      delivery.slack = 'failed';
      console.warn(`[MonitorAlert] slack failed: ${err?.message || err}`);
    }
  } else delivery.slack = 'skipped';

  if (prefs.webhook && settings.webhookUrl) {
    try {
      const payload = {
        event: 'monitor.alert',
        monitor_type: ev.monitorType,
        event_type: ev.eventType,
        title: ev.title,
        message: ev.message,
        url: ev.url ?? null,
        metadata: ev.metadata || {},
        ts: new Date().toISOString(),
      };
      const body = JSON.stringify(payload);
      const ts = Math.floor(Date.now() / 1000);
      const sig = createHmac('sha256', settings.webhookSecret || '')
        .update(`${ts}.${body}`)
        .digest('hex');
      await postJson(settings.webhookUrl, payload, { 'X-AiVIS-Signature': `t=${ts},v1=${sig}` });
      delivery.webhook = 'sent';
    } catch (err: any) {
      delivery.webhook = 'failed';
      console.warn(`[MonitorAlert] webhook failed: ${err?.message || err}`);
    }
  } else delivery.webhook = 'skipped';

  return delivery;
}
