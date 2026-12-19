import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { API_URL } from '../config.js';
import { useAuthStore } from '../stores/authStore.js';
import { apiFetch } from '../utils/api.js';
import MonitoringPausePanel from '../components/MonitoringPausePanel.js';

type MonitorType = 'scheduled_rescan' | 'competitor' | 'citation_job' | 'brand_check' | 'project_scan';
type Channel = 'email' | 'in_app' | 'slack' | 'webhook';
type ChannelPrefs = Record<Channel, boolean>;

type Monitor = {
  id: string;
  target: string | null;
  label?: string | null;
  enabled: boolean;
  frequency?: string;
  depth?: 'quick' | 'full';
  intervalHours?: number;
  intervalMinutes?: number;
  nextRunAt: string | null;
  lastRunAt?: string | null;
  autoAdded?: boolean;
};

type MonitorsData = {
  tier: string;
  paused: boolean;
  settings: {
    autoAddMonitors: boolean;
    slackWebhookUrl: string | null;
    webhookUrl: string | null;
    webhookSecret: string | null;
    channels: Record<MonitorType, ChannelPrefs>;
  };
  costs: { quickCheck: string; fullAudit: string; citationJob: string; brandCheck: string; projectScan: string };
  options: {
    rescanFrequencies: string[];
    competitorFrequencies: string[];
    citationIntervalHours: number[];
    brandIntervalMinutes: number[];
    canUseCitationJobs: boolean;
    projectFrequencies: string[];
    canUseProjectScans: boolean;
  };
  monitors: Record<MonitorType, Monitor[]>;
};

const SECTIONS: Array<{
  type: MonitorType;
  title: string;
  description: string;
  addHint: { text: string; to?: string };
}> = [
  {
    type: 'scheduled_rescan',
    title: 'Scheduled rescans',
    description: 'Re-check your own pages on a schedule and alert you when the score moves.',
    addHint: { text: 'Add a page below.' },
  },
  {
    type: 'competitor',
    title: 'Competitor monitors',
    description: 'Watch competitor pages for changes and re-score them when they change.',
    addHint: { text: 'Add competitors on', to: '/app/competitors' },
  },
  {
    type: 'citation_job',
    title: 'Scheduled citation checks',
    description: 'Re-run AI citation ranking for a page on a schedule and alert you when mentions drop.',
    addHint: { text: 'Create one under Citation Testing, Automation & Agency tab:', to: '/app/citations' },
  },
  {
    type: 'brand_check',
    title: 'Brand Check',
    description: 'Search public sources for new mentions of your brand and check facts AI gets wrong.',
    addHint: { text: 'Set your brand name and facts on', to: '/app/brand-integrity' },
  },
  {
    type: 'project_scan',
    title: 'Site auto-scans',
    description: 'Run a full audit of each of your sites on a schedule. Every site you have audited is listed here, off until you turn it on.',
    addHint: { text: 'Sites appear here after their first audit.' },
  },
];

const CHANNEL_LABELS: Array<[Channel, string]> = [
  ['email', 'Email'],
  ['in_app', 'In-app'],
  ['slack', 'Slack'],
  ['webhook', 'Webhook'],
];

const FREQ_LABEL: Record<string, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  biweekly: 'Every 2 weeks',
  monthly: 'Monthly',
};

function hoursLabel(h: number): string {
  if (h === 24) return 'Daily';
  if (h === 168) return 'Weekly';
  if (h === 180) return '4 times a month';
  if (h === 360) return 'Twice a month';
  if (h === 720) return 'Monthly';
  return `Every ${h} hours`;
}

function minutesLabel(m: number): string {
  if (m < 60) return `Every ${m} minutes`;
  if (m === 60) return 'Every hour';
  return `Every ${m / 60} hours`;
}

function when(iso: string | null | undefined): string {
  if (!iso) return 'Not scheduled';
  return new Date(iso).toLocaleString();
}

const inputClass =
  'w-full rounded-lg border border-white/10 bg-charcoal-light px-3 py-2 text-sm text-white placeholder:text-white/30';
const selectClass = 'rounded-lg border border-white/10 bg-charcoal-light px-2 py-1.5 text-xs text-white';

export default function MonitorsPage() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const base = (API_URL || '').replace(/\/+$/, '');
  const [data, setData] = useState<MonitorsData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [slackUrl, setSlackUrl] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [newFreq, setNewFreq] = useState('weekly');

  const call = useCallback(
    async (path: string, init: RequestInit = {}) => {
      const res = await apiFetch(`${base}/api/features/monitors${path}`, {
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        ...init,
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Request failed');
      return body;
    },
    [base],
  );

  const load = useCallback(async () => {
    if (!isAuthenticated) return;
    try {
      const body = await call('');
      const d = body.data as MonitorsData;
      setData(d);
      setSlackUrl(d.settings.slackWebhookUrl || '');
      setWebhookUrl(d.settings.webhookUrl || '');
      if (d.options.rescanFrequencies.length && !d.options.rescanFrequencies.includes(newFreq)) {
        setNewFreq(d.options.rescanFrequencies[0]);
      }
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Could not load monitors');
    } finally {
      setLoading(false);
    }
  }, [isAuthenticated, call]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    void load();
  }, [load]);

  const update = async (type: MonitorType, id: string, patch: Record<string, unknown>, ok: string) => {
    setBusy(`${type}:${id}`);
    try {
      await call(`/${type}/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(patch) });
      toast.success(ok);
      await load();
    } catch (err: any) {
      toast.error(err?.message || 'Could not save');
    } finally {
      setBusy(null);
    }
  };

  const remove = async (type: MonitorType, id: string, target: string | null) => {
    const what =
      type === 'brand_check'
        ? 'Turn off automatic Brand Check'
        : type === 'project_scan'
          ? `Turn off auto-scans for ${target}`
          : `Remove the monitor for ${target}`;
    if (!window.confirm(`${what}? Past results are kept.`)) return;
    setBusy(`${type}:${id}`);
    try {
      await call(`/${type}/${encodeURIComponent(id)}`, { method: 'DELETE' });
      toast.success(
        type === 'brand_check'
          ? 'Automatic Brand Check turned off'
          : type === 'project_scan'
            ? 'Auto-scans turned off'
            : 'Monitor removed',
      );
      await load();
    } catch (err: any) {
      toast.error(err?.message || 'Could not remove');
    } finally {
      setBusy(null);
    }
  };

  const saveSettings = async (patch: Record<string, unknown>, ok: string) => {
    setBusy('settings');
    try {
      await call('/settings', { method: 'PUT', body: JSON.stringify(patch) });
      toast.success(ok);
      await load();
    } catch (err: any) {
      toast.error(err?.message || 'Could not save');
    } finally {
      setBusy(null);
    }
  };

  const addRescan = async () => {
    const url = newUrl.trim();
    if (!url) return;
    setBusy('add');
    try {
      const res = await apiFetch(`${base}/api/features/scheduled-rescans`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url, frequency: newFreq }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body?.error || 'Could not add');
      setNewUrl('');
      toast.success('Scheduled rescan added');
      await load();
    } catch (err: any) {
      toast.error(err?.message || 'Could not add');
    } finally {
      setBusy(null);
    }
  };

  const toggleChannel = (type: MonitorType, ch: Channel, value: boolean) => {
    if (!data) return;
    if (value && ch === 'slack' && !data.settings.slackWebhookUrl) {
      toast.error('Add a Slack webhook URL under "Where alerts go" first');
      return;
    }
    if (value && ch === 'webhook' && !data.settings.webhookUrl) {
      toast.error('Add a webhook URL under "Where alerts go" first');
      return;
    }
    void saveSettings({ channels: { [type]: { [ch]: value } } }, 'Alert channels saved');
  };

  const total = useMemo(
    () => (data ? Object.values(data.monitors).reduce((n, list) => n + list.length, 0) : 0),
    [data],
  );

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <header>
        <h1 className="text-2xl font-semibold text-white">Monitors</h1>
        <p className="mt-1 max-w-2xl text-sm text-white/60">
          Every monitor on your account in one place. Turn each one on or off, choose how often it runs and how
          deep it checks, and pick where its alerts go.
        </p>
      </header>

      <MonitoringPausePanel />

      {loading ? (
        <div className="flex items-center gap-2 py-10 text-sm text-white/60">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading monitors…
        </div>
      ) : error || !data ? (
        <div className="rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-100">
          {error || 'Could not load monitors.'}{' '}
          <button type="button" className="underline" onClick={() => void load()}>
            Retry
          </button>
        </div>
      ) : (
        <>
          {data.paused && (
            <p className="rounded-xl border border-amber-400/30 bg-amber-400/[0.06] p-3 text-xs text-amber-100">
              All monitoring is paused, so none of the monitors below run until you resume. Your settings are kept.
            </p>
          )}

          <section className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="max-w-xl">
                <h2 className="text-sm font-semibold text-white">Auto-add monitors from my audits</h2>
                <p className="mt-1 text-xs text-white/60">
                  When on, audits can add weekly rescans for important pages they find, and competitor discovery
                  can add competitors to watch, up to your plan limits. Off means only monitors you add yourself.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={data.settings.autoAddMonitors}
                disabled={busy === 'settings'}
                onClick={() =>
                  void saveSettings(
                    { autoAddMonitors: !data.settings.autoAddMonitors },
                    data.settings.autoAddMonitors ? 'Auto-add turned off' : 'Auto-add turned on',
                  )
                }
                className={`rounded-full border px-4 py-2 text-sm ${
                  data.settings.autoAddMonitors
                    ? 'border-cyan-300/40 bg-cyan-500/15 text-cyan-100'
                    : 'border-white/15 bg-white/5 text-white/70'
                }`}
              >
                {data.settings.autoAddMonitors ? 'On' : 'Off'}
              </button>
            </div>
          </section>

          <section className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
            <h2 className="text-sm font-semibold text-white">Where alerts go</h2>
            <p className="mt-1 text-xs text-white/60">
              Email goes to your account email and in-app alerts appear under the bell. Add Slack or a webhook here,
              then switch them on per monitor below. Email is only sent for alerts that need you (drops, failures,
              new findings), not for routine "finished" runs.
            </p>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <label className="block text-xs text-white/70">
                Slack incoming webhook URL
                <input
                  className={`mt-1 ${inputClass}`}
                  value={slackUrl}
                  onChange={(e) => setSlackUrl(e.target.value)}
                  placeholder="https://hooks.slack.com/services/…"
                />
              </label>
              <label className="block text-xs text-white/70">
                Webhook URL (https)
                <input
                  className={`mt-1 ${inputClass}`}
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  placeholder="https://example.com/aivis-alerts"
                />
              </label>
            </div>
            {data.settings.webhookSecret && data.settings.webhookUrl && (
              <p className="mt-2 break-all text-[11px] text-white/50">
                Webhook requests carry an <code>X-AiVIS-Signature: t=…,v1=…</code> header, an HMAC-SHA256 of{' '}
                <code>timestamp.body</code> with this secret: <code>{data.settings.webhookSecret}</code>
              </p>
            )}
            <button
              type="button"
              disabled={busy === 'settings'}
              onClick={() =>
                void saveSettings({ slackWebhookUrl: slackUrl, webhookUrl }, 'Alert destinations saved')
              }
              className="mt-3 rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-sm text-white hover:bg-white/15 disabled:opacity-50"
            >
              Save destinations
            </button>
          </section>

          {total === 0 && (
            <p className="text-sm text-white/60">You have no monitors yet. Add one in any section below.</p>
          )}

          {SECTIONS.map((section) => {
            const list = data.monitors[section.type] || [];
            const prefs = data.settings.channels[section.type];
            return (
              <section
                key={section.type}
                aria-labelledby={`mon-${section.type}`}
                className="rounded-xl border border-white/10 bg-white/[0.03] p-5"
              >
                <h2 id={`mon-${section.type}`} className="text-sm font-semibold text-white">
                  {section.title} <span className="text-white/40">({list.length})</span>
                </h2>
                <p className="mt-1 text-xs text-white/60">{section.description}</p>
                <p className="mt-1 text-xs text-white/50">
                  {section.type === 'citation_job'
                    ? data.costs.citationJob
                    : section.type === 'brand_check'
                      ? data.costs.brandCheck
                      : section.type === 'project_scan'
                        ? data.costs.projectScan
                        : `Quick check: ${data.costs.quickCheck} Full audit: ${data.costs.fullAudit}`}
                </p>

                <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-white/70">
                  <span>Alerts by:</span>
                  {CHANNEL_LABELS.map(([ch, label]) => (
                    <label key={ch} className="inline-flex items-center gap-1.5">
                      <input
                        type="checkbox"
                        checked={Boolean(prefs?.[ch])}
                        disabled={busy === 'settings'}
                        onChange={(e) => toggleChannel(section.type, ch, e.target.checked)}
                      />
                      {label}
                    </label>
                  ))}
                </div>

                <ul className="mt-4 space-y-2">
                  {list.map((m) => {
                    const key = `${section.type}:${m.id}`;
                    const rowBusy = busy === key;
                    return (
                      <li
                        key={m.id}
                        className="flex flex-wrap items-center gap-3 rounded-lg border border-white/8 bg-charcoal-deep p-3"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-white">
                            {m.target || 'No brand name saved'}
                            {m.autoAdded && <span className="ml-2 text-[11px] text-white/40">added automatically</span>}
                          </p>
                          <p className="text-[11px] text-white/50">
                            {m.enabled && !data.paused ? `Next run: ${when(m.nextRunAt)}` : m.enabled ? 'Paused' : 'Off'}
                            {m.lastRunAt ? ` · Last run: ${when(m.lastRunAt)}` : ''}
                          </p>
                        </div>

                        {section.type === 'scheduled_rescan' && (
                          <select
                            aria-label="How often"
                            className={selectClass}
                            value={m.frequency}
                            disabled={rowBusy}
                            onChange={(e) => void update(section.type, m.id, { frequency: e.target.value }, 'Frequency saved')}
                          >
                            {data.options.rescanFrequencies.map((f) => (
                              <option key={f} value={f}>
                                {FREQ_LABEL[f] || f}
                              </option>
                            ))}
                          </select>
                        )}
                        {section.type === 'project_scan' && (
                          <select
                            aria-label="How often"
                            className={selectClass}
                            value={m.frequency}
                            disabled={rowBusy || !data.options.canUseProjectScans}
                            onChange={(e) => void update(section.type, m.id, { frequency: e.target.value }, 'Frequency saved')}
                          >
                            {(data.options.projectFrequencies || []).map((f) => (
                              <option key={f} value={f}>
                                {FREQ_LABEL[f] || f}
                              </option>
                            ))}
                          </select>
                        )}
                        {section.type === 'competitor' && (
                          <select
                            aria-label="How often"
                            className={selectClass}
                            value={m.frequency}
                            disabled={rowBusy}
                            onChange={(e) => void update(section.type, m.id, { frequency: e.target.value }, 'Frequency saved')}
                          >
                            {data.options.competitorFrequencies.map((f) => (
                              <option key={f} value={f}>
                                {FREQ_LABEL[f] || f}
                              </option>
                            ))}
                          </select>
                        )}
                        {section.type === 'citation_job' && (
                          <select
                            aria-label="How often"
                            className={selectClass}
                            value={m.intervalHours}
                            disabled={rowBusy || !data.options.canUseCitationJobs}
                            onChange={(e) =>
                              void update(section.type, m.id, { intervalHours: Number(e.target.value) }, 'Frequency saved')
                            }
                          >
                            {[...new Set([...(data.options.citationIntervalHours || []), m.intervalHours || 168])].map((h) => (
                              <option key={h} value={h}>
                                {hoursLabel(h)}
                              </option>
                            ))}
                          </select>
                        )}
                        {section.type === 'brand_check' && (
                          <select
                            aria-label="How often"
                            className={selectClass}
                            value={m.intervalMinutes}
                            disabled={rowBusy}
                            onChange={(e) =>
                              void update(section.type, m.id, { intervalMinutes: Number(e.target.value) }, 'Frequency saved')
                            }
                          >
                            {data.options.brandIntervalMinutes.map((mins) => (
                              <option key={mins} value={mins}>
                                {minutesLabel(mins)}
                              </option>
                            ))}
                          </select>
                        )}

                        {(section.type === 'scheduled_rescan' || section.type === 'competitor') && (
                          <select
                            aria-label="Check depth"
                            title={m.depth === 'full' ? data.costs.fullAudit : data.costs.quickCheck}
                            className={selectClass}
                            value={m.depth || 'quick'}
                            disabled={rowBusy}
                            onChange={(e) => {
                              const depth = e.target.value;
                              if (depth === 'full' && !window.confirm(`${data.costs.fullAudit}\n\nSwitch to full audit?`)) return;
                              void update(section.type, m.id, { depth }, depth === 'full' ? 'Full audit selected' : 'Quick check selected');
                            }}
                          >
                            <option value="quick">Quick check (no AI)</option>
                            <option value="full">Full audit (uses 1 audit)</option>
                          </select>
                        )}

                        <button
                          type="button"
                          role="switch"
                          aria-checked={m.enabled}
                          aria-label={`${m.enabled ? 'Turn off' : 'Turn on'} ${m.target || section.title}`}
                          disabled={rowBusy || (section.type === 'project_scan' && !m.enabled && !data.options.canUseProjectScans)}
                          title={
                            section.type === 'project_scan' && !data.options.canUseProjectScans
                              ? 'Site auto-scans start on the Alignment plan'
                              : undefined
                          }
                          onClick={() => {
                            if (
                              section.type === 'project_scan' &&
                              !m.enabled &&
                              !window.confirm(`${data.costs.projectScan}\n\nTurn on auto-scans for ${m.target}?`)
                            )
                              return;
                            void update(section.type, m.id, { enabled: !m.enabled }, m.enabled ? 'Monitor turned off' : 'Monitor turned on');
                          }}
                          className={`rounded-full border px-3 py-1.5 text-xs ${
                            m.enabled
                              ? 'border-emerald-300/40 bg-emerald-500/15 text-emerald-100'
                              : 'border-white/15 bg-white/5 text-white/60'
                          }`}
                        >
                          {rowBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : m.enabled ? 'On' : 'Off'}
                        </button>
                        <button
                          type="button"
                          aria-label={`Remove ${m.target || section.title}`}
                          disabled={rowBusy}
                          onClick={() => void remove(section.type, m.id, m.target)}
                          className="rounded p-1.5 text-white/40 hover:text-red-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </li>
                    );
                  })}
                </ul>

                {section.type === 'scheduled_rescan' ? (
                  data.options.rescanFrequencies.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <input
                        aria-label="Page to rescan"
                        className={`flex-1 ${inputClass}`}
                        placeholder="https://your-site.com/page"
                        value={newUrl}
                        onChange={(e) => setNewUrl(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && void addRescan()}
                      />
                      <select
                        aria-label="How often"
                        className={selectClass}
                        value={newFreq}
                        onChange={(e) => setNewFreq(e.target.value)}
                      >
                        {data.options.rescanFrequencies.map((f) => (
                          <option key={f} value={f}>
                            {FREQ_LABEL[f] || f}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => void addRescan()}
                        disabled={busy === 'add' || !newUrl.trim()}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-3 py-2 text-sm text-white hover:bg-white/15 disabled:opacity-50"
                      >
                        <Plus className="h-4 w-4" /> Add
                      </button>
                    </div>
                  ) : (
                    <p className="mt-3 text-xs text-white/50">Scheduled rescans start on the Alignment plan.</p>
                  )
                ) : (
                  <p className="mt-3 text-xs text-white/50">
                    {section.addHint.text}{' '}
                    {section.addHint.to && (
                      <Link to={section.addHint.to} className="text-cyan-200 underline">
                        {section.addHint.to === '/app/competitors'
                          ? 'Competitor Comparison'
                          : section.addHint.to === '/app/citations'
                            ? 'Citation Testing'
                            : 'Brand Check'}
                      </Link>
                    )}
                  </p>
                )}
              </section>
            );
          })}
        </>
      )}
    </div>
  );
}
