import { beforeEach, describe, expect, it, vi } from 'vitest';

const db = vi.hoisted(() => ({
  row: null as null | Record<string, any>,
  queries: [] as string[],
}));

vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({
    query: vi.fn(async (sql: string, params: unknown[] = []) => {
      db.queries.push(sql);
      if (/SELECT auto_add_monitors/.test(sql)) return { rows: db.row ? [db.row] : [] };
      if (/INSERT INTO user_monitor_settings/.test(sql)) {
        db.row = {
          auto_add_monitors: params[1],
          slack_webhook_url: params[2],
          webhook_url: params[3],
          webhook_secret: params[4],
          channels: JSON.parse(String(params[5])),
        };
        return { rows: [] };
      }
      return { rows: [] };
    }),
  }),
}));

const notifications = vi.hoisted(() => ({ created: [] as any[] }));
vi.mock('../services/notificationService.js', () => ({
  createUserNotification: vi.fn(async (args: any) => {
    notifications.created.push(args);
  }),
}));

import {
  canAutoAddMonitors,
  getMonitorSettings,
  notifyMonitorEvent,
  updateMonitorSettings,
  validateSlackWebhookUrl,
  validateWebhookUrl,
  MonitorSettingsError,
} from '../services/monitorSettings.js';

const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({}) }));

describe('monitor settings', () => {
  beforeEach(() => {
    db.row = null;
    db.queries = [];
    notifications.created = [];
    fetchMock.mockClear();
    vi.stubGlobal('fetch', fetchMock);
    process.env.RESEND_API_KEY = 're_test';
  });

  it('defaults: auto-add off, email and in-app on, Slack and webhook off', async () => {
    const s = await getMonitorSettings('u1');
    expect(s.autoAddMonitors).toBe(false);
    expect(s.channels.scheduled_rescan).toEqual({ email: true, in_app: true, slack: false, webhook: false });
    expect(s.channels.brand_check.email).toBe(true);
    expect(await canAutoAddMonitors('u1')).toBe(false);
  });

  it('saves a partial channel change without touching other monitors', async () => {
    await updateMonitorSettings('u1', { channels: { competitor: { slack: true, email: false } } });
    const s = await getMonitorSettings('u1');
    expect(s.channels.competitor).toEqual({ email: false, in_app: true, slack: true, webhook: false });
    expect(s.channels.scheduled_rescan).toEqual({ email: true, in_app: true, slack: false, webhook: false });
    expect(s.webhookSecret).toMatch(/^whsec_/);
  });

  it('only accepts Slack incoming-webhook URLs and public https webhooks', () => {
    expect(validateSlackWebhookUrl('https://hooks.slack.com/services/T/B/x')).toContain('hooks.slack.com');
    expect(validateSlackWebhookUrl('https://evil.example.com/hooks.slack.com')).toBeNull();
    expect(validateSlackWebhookUrl('')).toBe('');
    expect(validateWebhookUrl('http://example.com/hook')).toBeNull();
    expect(validateWebhookUrl('https://127.0.0.1/hook')).toBeNull();
    expect(validateWebhookUrl('https://localhost/hook')).toBeNull();
  });

  it('rejects a bad Slack URL with a readable error', async () => {
    await expect(updateMonitorSettings('u1', { slackWebhookUrl: 'https://example.com/x' })).rejects.toBeInstanceOf(
      MonitorSettingsError,
    );
  });

  it('sends an important alert to in-app and email by default, not Slack or webhook', async () => {
    const d = await notifyMonitorEvent(
      { userId: 'u1', monitorType: 'scheduled_rescan', eventType: 'scheduled_rescan_failed', title: 't', message: 'm', important: true },
      { getEmail: async () => 'a@example.com' },
    );
    expect(d).toEqual({ in_app: 'sent', email: 'sent', slack: 'skipped', webhook: 'skipped' });
    expect(notifications.created).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String((fetchMock.mock.calls[0] as any[])[0])).toContain('api.resend.com');
  });

  it('does not email routine "completed" events', async () => {
    const d = await notifyMonitorEvent(
      { userId: 'u1', monitorType: 'scheduled_rescan', eventType: 'scheduled_rescan_completed', title: 't', message: 'm' },
      { getEmail: async () => 'a@example.com' },
    );
    expect(d.email).toBe('skipped');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('follows the user choice: Slack and signed webhook on, email off', async () => {
    await updateMonitorSettings('u1', {
      slackWebhookUrl: 'https://hooks.slack.com/services/T/B/x',
      webhookUrl: 'https://hooks.example.com/aivis',
      channels: { brand_check: { email: false, slack: true, webhook: true } },
    });
    const d = await notifyMonitorEvent(
      { userId: 'u1', monitorType: 'brand_check', eventType: 'brand_check_threat', title: 't', message: 'm', important: true },
      { getEmail: async () => 'a@example.com' },
    );
    expect(d).toEqual({ in_app: 'sent', email: 'skipped', slack: 'sent', webhook: 'sent' });
    const urls = fetchMock.mock.calls.map((c: any[]) => String(c[0]));
    expect(urls).toEqual(['https://hooks.slack.com/services/T/B/x', 'https://hooks.example.com/aivis']);
    const webhookHeaders = (fetchMock.mock.calls[1] as any[])[1].headers;
    expect(webhookHeaders['X-AiVIS-Signature']).toMatch(/^t=\d+,v1=[0-9a-f]{64}$/);
  });

  it('onlyChannels limits delivery (quiet hours: in-app only)', async () => {
    const d = await notifyMonitorEvent(
      {
        userId: 'u1',
        monitorType: 'competitor',
        eventType: 'competitor_monitoring_change',
        title: 't',
        message: 'm',
        important: true,
        onlyChannels: ['in_app'],
      },
      { getEmail: async () => 'a@example.com' },
    );
    expect(d.in_app).toBe('sent');
    expect(d.email).toBe('skipped');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a failing channel is reported and does not throw', async () => {
    fetchMock.mockImplementationOnce(async () => ({ ok: false, status: 500, json: async () => ({}) }));
    const d = await notifyMonitorEvent(
      { userId: 'u1', monitorType: 'competitor', eventType: 'competitor_monitoring_change', title: 't', message: 'm', important: true },
      { getEmail: async () => 'a@example.com' },
    );
    expect(d.email).toBe('failed');
    expect(d.in_app).toBe('sent');
  });
});
