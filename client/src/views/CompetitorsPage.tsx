import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronDown,
  Clock,
  ExternalLink,
  Eye,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  Settings,
  Sparkles,
  TrendingUp,
  X,
  Zap,
  Building2,
  FileText,
  Users,
  Megaphone,
  DollarSign,
  Code2,
  MessageSquare,
  Filter,
} from 'lucide-react';
import { useAuthStore } from '../stores/authStore.js';
import { useAnalysisStore } from '../stores/analysisStore.js';
import { uiTierFromCanonical } from '@aivis/shared-types';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { API_URL } from '../config.js';
import apiFetch from '../utils/api.js';
import { buildWebPageSchema } from '../lib/seoSchema.js';
import CompetitorManager from '../components/CompetitorManager.js';
import CompetitorComparison from '../components/CompetitorComparison.js';
import LiveCompetitorComparison from '../components/LiveCompetitorComparison.js';
import UpgradeWall from '../components/UpgradeWall.js';
import { CompetitorRadarIcon } from '../components/icons/index.js';
import { hasPlanAccess } from '../utils/planAccess.js';

// ─── Types ────────────────────────────────────────────────────────────────────

interface ChangeEvent {
  id: string;
  competitor_id: string;
  nickname: string;
  competitor_url: string;
  signal_type: string;
  materiality: 'high' | 'medium' | 'low';
  summary: string;
  source_url: string | null;
  before_snapshot: string | null;
  after_snapshot: string | null;
  confidence: number;
  reviewer_status: 'pending' | 'reviewed' | 'snoozed' | 'dismissed';
  evidence: unknown;
  detected_at: string;
}

interface MonitorStats {
  tracked_count: number;
  monitoring_active: number;
  next_scan_at: string | null;
  pending_count: number;
  high_priority_count: number;
  today_count: number;
  last_detected_at: string | null;
}

interface AlertRules {
  signal_types: string[];
  materiality_threshold: string;
  email_enabled: boolean;
  slack_enabled: boolean;
  slack_webhook_url: string | null;
  quiet_hours_start: number | null;
  quiet_hours_end: number | null;
}

// ─── Signal config ────────────────────────────────────────────────────────────

const SIGNAL_META: Record<string, { label: string; icon: React.ReactNode; color: string }> = {
  pricing: {
    label: 'Pricing',
    icon: <DollarSign className="h-3 w-3" />,
    color: 'text-amber-400 bg-amber-400/10 border-amber-400/20',
  },
  feature: {
    label: 'Feature',
    icon: <Code2 className="h-3 w-3" />,
    color: 'text-blue-400 bg-blue-400/10 border-blue-400/20',
  },
  messaging: {
    label: 'Messaging',
    icon: <MessageSquare className="h-3 w-3" />,
    color: 'text-purple-400 bg-purple-400/10 border-purple-400/20',
  },
  company: {
    label: 'Company Event',
    icon: <Building2 className="h-3 w-3" />,
    color: 'text-rose-400 bg-rose-400/10 border-rose-400/20',
  },
  content: {
    label: 'Content',
    icon: <FileText className="h-3 w-3" />,
    color: 'text-slate-400 bg-slate-400/10 border-slate-400/20',
  },
  hiring: {
    label: 'Hiring',
    icon: <Users className="h-3 w-3" />,
    color: 'text-green-400 bg-green-400/10 border-green-400/20',
  },
  social: {
    label: 'Social',
    icon: <Megaphone className="h-3 w-3" />,
    color: 'text-cyan-400 bg-cyan-400/10 border-cyan-400/20',
  },
};

const MATERIALITY_BADGE: Record<string, string> = {
  high: 'text-red-400 bg-red-400/10 border border-red-400/20',
  medium: 'text-amber-400 bg-amber-400/10 border border-amber-400/20',
  low: 'text-slate-400 bg-slate-400/10 border border-slate-400/20',
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60_000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function SignalBadge({ type }: { type: string }) {
  const meta = SIGNAL_META[type] ?? {
    label: type,
    icon: <Activity className="h-3 w-3" />,
    color: 'text-white/60 bg-white/5 border-white/10',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide ${meta.color}`}
    >
      {meta.icon}
      {meta.label}
    </span>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function OverviewHeader({ stats, loading }: { stats: MonitorStats | null; loading: boolean }) {
  const statItems = [
    {
      label: 'Tracked',
      value: stats?.tracked_count ?? 0,
      icon: <Globe className="h-4 w-4" />,
      sub: `${stats?.monitoring_active ?? 0} on autopilot`,
    },
    {
      label: 'Pending',
      value: stats?.pending_count ?? 0,
      icon: <Bell className="h-4 w-4" />,
      sub: 'unreviewed changes',
      highlight: (stats?.pending_count ?? 0) > 0,
    },
    {
      label: 'High priority',
      value: stats?.high_priority_count ?? 0,
      icon: <AlertTriangle className="h-4 w-4" />,
      sub: 'need attention',
      highlight: (stats?.high_priority_count ?? 0) > 0,
    },
    {
      label: 'Today',
      value: stats?.today_count ?? 0,
      icon: <Activity className="h-4 w-4" />,
      sub: 'new signals',
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {statItems.map((item) => (
        <div
          key={item.label}
          className={`rounded-xl border p-4 ${item.highlight ? 'border-amber-400/20 bg-amber-400/5' : 'border-white/8 bg-white/4'}`}
        >
          <div
            className={`flex items-center gap-2 text-xs uppercase tracking-wide ${item.highlight ? 'text-amber-400' : 'text-white/50'}`}
          >
            {item.icon}
            {item.label}
          </div>
          <div className="mt-2 text-2xl font-semibold text-white">
            {loading ? <Loader2 className="h-5 w-5 animate-spin text-white/30" /> : item.value}
          </div>
          <div className="mt-0.5 text-[11px] text-white/40">{item.sub}</div>
        </div>
      ))}
    </div>
  );
}

function ChangeFeedEmpty() {
  return (
    <div className="rounded-xl border border-white/8 bg-white/3 p-10 text-center">
      <CheckCircle2 className="mx-auto h-10 w-10 text-white/20" />
      <p className="mt-3 text-sm font-medium text-white/60">No pending changes</p>
      <p className="mt-1 text-xs text-white/35">
        Detected changes appear here as competitors update their pricing, features, and messaging.
      </p>
    </div>
  );
}

function ChangeFeed({
  events,
  loading,
  onReview,
  filterSignal,
  onFilterSignal,
}: {
  events: ChangeEvent[];
  loading: boolean;
  onReview: (id: string, status: string) => void;
  filterSignal: string;
  onFilterSignal: (s: string) => void;
}) {
  const [expanded, setExpanded] = useState<string | null>(null);

  return (
    <div className="space-y-3">
      {/* Filter row */}
      <div className="flex flex-wrap items-center gap-2">
        <Filter className="h-3.5 w-3.5 text-white/40" />
        {['all', ...Object.keys(SIGNAL_META)].map((type) => (
          <button
            key={type}
            onClick={() => onFilterSignal(type)}
            className={`rounded-full border px-2.5 py-0.5 text-[11px] transition-colors ${
              filterSignal === type
                ? 'border-white/30 bg-white/10 text-white'
                : 'border-white/8 text-white/40 hover:text-white/70'
            }`}
          >
            {type === 'all' ? 'All signals' : (SIGNAL_META[type]?.label ?? type)}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 className="h-6 w-6 animate-spin text-white/30" />
        </div>
      ) : events.length === 0 ? (
        <ChangeFeedEmpty />
      ) : (
        <div className="space-y-2">
          {events.map((ev) => (
            <div
              key={ev.id}
              className={`rounded-xl border bg-white/3 transition-colors ${
                ev.materiality === 'high' ? 'border-red-400/20' : 'border-white/8'
              }`}
            >
              <div className="flex items-start gap-3 p-4">
                {/* Materiality dot */}
                <div
                  className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
                    ev.materiality === 'high'
                      ? 'bg-red-400'
                      : ev.materiality === 'medium'
                        ? 'bg-amber-400'
                        : 'bg-slate-500'
                  }`}
                />

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium text-white">{ev.nickname}</span>
                    <SignalBadge type={ev.signal_type} />
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${MATERIALITY_BADGE[ev.materiality]}`}
                    >
                      {ev.materiality}
                    </span>
                    <span className="ml-auto text-[11px] text-white/35">
                      {timeAgo(ev.detected_at)}
                    </span>
                  </div>

                  <p className="mt-1.5 text-sm text-white/75">{ev.summary}</p>

                  {ev.source_url && (
                    <a
                      href={ev.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-[11px] text-white/40 hover:text-white/70"
                    >
                      <ExternalLink className="h-3 w-3" />
                      {ev.source_url.slice(0, 60)}
                      {ev.source_url.length > 60 ? '…' : ''}
                    </a>
                  )}

                  {/* Diff / evidence drawer */}
                  {(ev.before_snapshot || ev.after_snapshot) && (
                    <button
                      onClick={() => setExpanded(expanded === ev.id ? null : ev.id)}
                      className="mt-2 inline-flex items-center gap-1 text-[11px] text-white/45 hover:text-white/70"
                    >
                      <Eye className="h-3 w-3" />
                      {expanded === ev.id ? 'Hide diff' : 'Show diff'}
                      <ChevronDown
                        className={`h-3 w-3 transition-transform ${expanded === ev.id ? 'rotate-180' : ''}`}
                      />
                    </button>
                  )}

                  {expanded === ev.id && (ev.before_snapshot || ev.after_snapshot) && (
                    <div className="mt-3 grid gap-2 rounded-lg border border-white/8 bg-black/30 p-3 text-[11px] sm:grid-cols-2">
                      {ev.before_snapshot && (
                        <div>
                          <div className="mb-1 font-medium text-red-400/70">Before</div>
                          <pre className="whitespace-pre-wrap text-white/50">
                            {ev.before_snapshot.slice(0, 400)}
                          </pre>
                        </div>
                      )}
                      {ev.after_snapshot && (
                        <div>
                          <div className="mb-1 font-medium text-green-400/70">After</div>
                          <pre className="whitespace-pre-wrap text-white/60">
                            {ev.after_snapshot.slice(0, 400)}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Confidence */}
                  <div className="mt-2 flex items-center gap-2">
                    <div className="h-1 flex-1 rounded-full bg-white/8">
                      <div
                        className="h-1 rounded-full bg-white/30"
                        style={{ width: `${Math.round(ev.confidence * 100)}%` }}
                      />
                    </div>
                    <span className="text-[10px] text-white/35">
                      {Math.round(ev.confidence * 100)}% confidence
                    </span>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex shrink-0 flex-col gap-1.5">
                  <button
                    onClick={() => onReview(ev.id, 'reviewed')}
                    title="Mark reviewed"
                    className="rounded-lg border border-white/8 p-1.5 text-white/40 transition-colors hover:border-green-400/30 hover:text-green-400"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => onReview(ev.id, 'snoozed')}
                    title="Snooze"
                    className="rounded-lg border border-white/8 p-1.5 text-white/40 transition-colors hover:border-amber-400/30 hover:text-amber-400"
                  >
                    <Clock className="h-3.5 w-3.5" />
                  </button>
                  <button
                    onClick={() => onReview(ev.id, 'dismissed')}
                    title="Dismiss"
                    className="rounded-lg border border-white/8 p-1.5 text-white/40 transition-colors hover:border-red-400/30 hover:text-red-400"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AlertSettingsPanel({
  rules,
  saving,
  onChange,
  onSave,
}: {
  rules: AlertRules;
  saving: boolean;
  onChange: (patch: Partial<AlertRules>) => void;
  onSave: () => void;
}) {
  const ALL_SIGNALS = Object.keys(SIGNAL_META);
  const validMats = [
    { value: 'high', label: 'High only', desc: 'Pricing changes, funding rounds, major launches' },
    { value: 'medium', label: 'Medium and above', desc: 'Most meaningful competitive moves' },
    { value: 'all', label: 'All signals', desc: 'Every detected change including minor edits' },
  ];

  return (
    <div className="space-y-6">
      {/* Signal toggles */}
      <div>
        <h3 className="text-sm font-medium text-white">Signal types to watch</h3>
        <p className="mt-0.5 text-xs text-white/45">
          Only these signal types will create alert events.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          {ALL_SIGNALS.map((type) => {
            const active = rules.signal_types.includes(type);
            const meta = SIGNAL_META[type]!;
            return (
              <button
                key={type}
                onClick={() => {
                  const next = active
                    ? rules.signal_types.filter((s) => s !== type)
                    : [...rules.signal_types, type];
                  onChange({ signal_types: next });
                }}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs transition-colors ${
                  active ? meta.color : 'border-white/10 text-white/35 hover:text-white/60'
                }`}
              >
                {meta.icon}
                {meta.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Materiality threshold */}
      <div>
        <h3 className="text-sm font-medium text-white">Alert threshold</h3>
        <p className="mt-0.5 text-xs text-white/45">
          Minimum materiality level to generate an alert.
        </p>
        <div className="mt-3 space-y-2">
          {validMats.map((m) => (
            <label
              key={m.value}
              className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors ${
                rules.materiality_threshold === m.value
                  ? 'border-white/20 bg-white/6'
                  : 'border-white/8 hover:border-white/15'
              }`}
            >
              <input
                type="radio"
                name="materiality"
                value={m.value}
                checked={rules.materiality_threshold === m.value}
                onChange={() => onChange({ materiality_threshold: m.value })}
                className="mt-0.5 accent-white"
              />
              <div>
                <div className="text-sm text-white">{m.label}</div>
                <div className="text-xs text-white/45">{m.desc}</div>
              </div>
            </label>
          ))}
        </div>
      </div>

      {/* Delivery */}
      <div>
        <h3 className="text-sm font-medium text-white">Delivery channels</h3>
        <div className="mt-3 space-y-3">
          <label className="flex cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              checked={rules.email_enabled}
              onChange={(e) => onChange({ email_enabled: e.target.checked })}
              className="accent-white"
            />
            <div>
              <div className="text-sm text-white">Email notifications</div>
              <div className="text-xs text-white/40">
                Sent to your account email for high-priority changes
              </div>
            </div>
          </label>
          <label className="flex cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              checked={rules.slack_enabled}
              onChange={(e) => onChange({ slack_enabled: e.target.checked })}
              className="accent-white"
            />
            <div>
              <div className="text-sm text-white">Slack webhook</div>
              <div className="text-xs text-white/40">Post alerts to a Slack channel</div>
            </div>
          </label>
          {rules.slack_enabled && (
            <input
              type="url"
              placeholder="https://hooks.slack.com/services/..."
              value={rules.slack_webhook_url ?? ''}
              onChange={(e) => onChange({ slack_webhook_url: e.target.value })}
              className="w-full rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none focus:ring-1 focus:ring-white/20"
            />
          )}
        </div>
      </div>

      {/* Quiet hours */}
      <div>
        <h3 className="text-sm font-medium text-white">Quiet hours</h3>
        <p className="mt-0.5 text-xs text-white/45">
          Suppress notifications during these hours (24h clock, UTC).
        </p>
        <div className="mt-3 flex items-center gap-3">
          <input
            type="number"
            min={0}
            max={23}
            placeholder="e.g. 22"
            value={rules.quiet_hours_start ?? ''}
            onChange={(e) =>
              onChange({ quiet_hours_start: e.target.value !== '' ? Number(e.target.value) : null })
            }
            className="w-24 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white focus:outline-none"
          />
          <span className="text-xs text-white/40">to</span>
          <input
            type="number"
            min={0}
            max={23}
            placeholder="e.g. 7"
            value={rules.quiet_hours_end ?? ''}
            onChange={(e) =>
              onChange({ quiet_hours_end: e.target.value !== '' ? Number(e.target.value) : null })
            }
            className="w-24 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white focus:outline-none"
          />
        </div>
      </div>

      <button
        onClick={onSave}
        disabled={saving}
        className="flex items-center gap-2 rounded-lg bg-white/10 px-4 py-2 text-sm text-white transition-colors hover:bg-white/15 disabled:opacity-50"
      >
        {saving ? (
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <CheckCircle2 className="h-3.5 w-3.5" />
        )}
        Save alert rules
      </button>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

const COMPETITOR_TARGET_URL_KEY = 'aivis-competitor-target-url';

type Tab = 'feed' | 'competitors' | 'compare' | 'alerts';

function normalizeUrlInput(raw: string): string {
  const value = raw.trim();
  if (!value) return '';
  const candidate = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  const parsed = new URL(candidate);
  if (['localhost', '127.0.0.1', '0.0.0.0'].includes(parsed.hostname))
    throw new Error('Invalid host');
  return parsed.href;
}

export default function CompetitorsPage() {
  const navigate = useNavigate();
  const { token, isAuthenticated, user } = useAuthStore();
  const userTier = uiTierFromCanonical(user?.tier || 'observer');
  const hasAccess = hasPlanAccess(userTier, 'alignment');
  const latestResult = useAnalysisStore((s) => s.result);

  usePageMeta({
    title: 'Competitor Intelligence & Monitoring',
    description:
      'Track competitor AI visibility, detect pricing and feature changes, and get alerted to moves that affect your market position.',
    path: '/competitors',
    structuredData: [
      buildWebPageSchema({
        path: '/competitors',
        name: 'Competitor Monitoring | AiVIS.biz',
        description:
          'Monitor competitor changes across pricing, features, messaging, and company events. Compare AI citation scores side by side.',
      }),
    ],
  });

  const [activeTab, setActiveTab] = useState<Tab>('feed');
  const [refreshKey, setRefreshKey] = useState(0);
  const [comparisonUrl, setComparisonUrl] = useState('');
  const [comparisonUrlInput, setComparisonUrlInput] = useState('');
  const [comparisonUrlError, setComparisonUrlError] = useState<string | null>(null);

  // Monitoring data
  const [stats, setStats] = useState<MonitorStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [events, setEvents] = useState<ChangeEvent[]>([]);
  const [eventsLoading, setEventsLoading] = useState(false);
  const [eventStatus, setEventStatus] = useState<'pending' | 'all'>('pending');
  const [filterSignal, setFilterSignal] = useState('all');
  const [alertRules, setAlertRules] = useState<AlertRules>({
    signal_types: ['pricing', 'feature', 'company'],
    materiality_threshold: 'medium',
    email_enabled: true,
    slack_enabled: false,
    slack_webhook_url: null,
    quiet_hours_start: null,
    quiet_hours_end: null,
  });
  const [alertSaving, setAlertSaving] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) navigate('/auth?mode=signin');
  }, [isAuthenticated, navigate]);

  useEffect(() => {
    if (!isAuthenticated) return;
    const stored = window.localStorage.getItem(COMPETITOR_TARGET_URL_KEY) || '';
    if (stored) {
      setComparisonUrl(stored);
      setComparisonUrlInput(stored);
      return;
    }
    if (latestResult?.url) {
      setComparisonUrl(latestResult.url);
      setComparisonUrlInput(latestResult.url);
    }
  }, [isAuthenticated, latestResult?.url]);

  const loadStats = useCallback(async () => {
    if (!token || !hasAccess) return;
    setStatsLoading(true);
    try {
      const r = await apiFetch(`${API_URL}/api/competitors/change-events/stats`);
      if (r.ok) setStats(await r.json());
    } catch {
      /* non-fatal */
    } finally {
      setStatsLoading(false);
    }
  }, [token, hasAccess]);

  const loadEvents = useCallback(async () => {
    if (!token || !hasAccess) return;
    setEventsLoading(true);
    try {
      const qs = new URLSearchParams({ status: eventStatus, limit: '50' });
      if (filterSignal !== 'all') qs.set('signal_type', filterSignal);
      const r = await apiFetch(`${API_URL}/api/competitors/change-events?${qs}`);
      if (r.ok) {
        const data = (await r.json()) as { events: ChangeEvent[] };
        setEvents(data.events ?? []);
      }
    } catch {
      /* non-fatal */
    } finally {
      setEventsLoading(false);
    }
  }, [token, hasAccess, eventStatus, filterSignal]);

  const loadAlertRules = useCallback(async () => {
    if (!token || !hasAccess) return;
    try {
      const r = await apiFetch(`${API_URL}/api/competitors/alert-rules`);
      if (r.ok) setAlertRules(await r.json());
    } catch {
      /* non-fatal */
    }
  }, [token, hasAccess]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);
  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);
  useEffect(() => {
    void loadAlertRules();
  }, [loadAlertRules]);

  async function handleReview(id: string, status: string) {
    try {
      await apiFetch(`${API_URL}/api/competitors/change-events/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      setEvents((prev) => prev.filter((e) => e.id !== id));
      setStats((prev) =>
        prev ? { ...prev, pending_count: Math.max(0, prev.pending_count - 1) } : prev
      );
    } catch {
      /* non-fatal */
    }
  }

  async function handleSaveAlerts() {
    setAlertSaving(true);
    try {
      const r = await apiFetch(`${API_URL}/api/competitors/alert-rules`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(alertRules),
      });
      if (r.ok) setAlertRules(await r.json());
    } catch {
      /* non-fatal */
    } finally {
      setAlertSaving(false);
    }
  }

  function applyComparisonUrl() {
    try {
      const normalized = normalizeUrlInput(comparisonUrlInput);
      setComparisonUrl(normalized);
      setComparisonUrlInput(normalized);
      setComparisonUrlError(null);
      window.localStorage.setItem(COMPETITOR_TARGET_URL_KEY, normalized);
      setRefreshKey((k) => k + 1);
    } catch {
      setComparisonUrl('');
      setComparisonUrlError('Enter a valid URL, e.g. https://example.com');
    }
  }

  const tabs: { id: Tab; label: string; icon: React.ReactNode; badge?: number }[] = [
    {
      id: 'feed',
      label: 'Change feed',
      icon: <Activity className="h-3.5 w-3.5" />,
      badge: stats?.pending_count,
    },
    { id: 'competitors', label: 'Competitors', icon: <Globe className="h-3.5 w-3.5" /> },
    { id: 'compare', label: 'Compare', icon: <TrendingUp className="h-3.5 w-3.5" /> },
    { id: 'alerts', label: 'Alert rules', icon: <Bell className="h-3.5 w-3.5" /> },
  ];

  return (
    <div className="space-y-6">
      {/* ── Page header ── */}
      <section className="rounded-2xl border border-white/10 bg-gradient-to-br from-white/10 via-charcoal to-charcoal p-6">
        <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-charcoal-deep px-3 py-1 text-[11px] uppercase tracking-wide text-white/70">
          <Sparkles className="h-3.5 w-3.5" />
          Competitive Intelligence
        </p>
        <h1 className="mt-3 flex items-center gap-2 text-2xl font-semibold text-white">
          <CompetitorRadarIcon className="h-6 w-6 text-slate-300" />
          Competitor Monitoring
        </h1>
        <p className="mt-2 text-sm text-white/70">
          Track pricing changes, feature launches, messaging shifts, and company events across all
          competitors. Every detected change is evidence-backed and reviewable.
        </p>
      </section>

      {!hasAccess ? (
        <UpgradeWall
          feature="Competitor Intelligence"
          description="Monitor competitor moves, detect pricing and feature changes, and compare AI citation scores."
          requiredTier="alignment"
          icon={<CompetitorRadarIcon className="h-12 w-12 text-white/80" />}
          featurePreview={[
            'Pricing, feature, and messaging change alerts',
            'Side-by-side AI citation score comparison',
            'Automated monitoring with evidence snapshots',
          ]}
        />
      ) : (
        <>
          {/* ── Stats header ── */}
          <OverviewHeader stats={stats} loading={statsLoading} />

          {/* ── Tabs ── */}
          <div className="flex gap-1 rounded-xl border border-white/8 bg-white/3 p-1">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                  activeTab === tab.id
                    ? 'bg-white/10 text-white shadow-sm'
                    : 'text-white/45 hover:text-white/70'
                }`}
              >
                {tab.icon}
                <span className="hidden sm:inline">{tab.label}</span>
                {tab.badge != null && tab.badge > 0 && (
                  <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold leading-none text-black">
                    {tab.badge}
                  </span>
                )}
              </button>
            ))}
          </div>

          {/* ── Change Feed tab ── */}
          {activeTab === 'feed' && (
            <section className="rounded-xl border border-white/8 bg-charcoal p-6">
              <div className="mb-4 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <h2 className="text-base font-semibold text-white">Change feed</h2>
                  <div className="flex gap-1 rounded-lg border border-white/8 p-0.5">
                    {(['pending', 'all'] as const).map((s) => (
                      <button
                        key={s}
                        onClick={() => setEventStatus(s)}
                        className={`rounded-md px-2.5 py-1 text-[11px] transition-colors ${
                          eventStatus === s
                            ? 'bg-white/10 text-white'
                            : 'text-white/40 hover:text-white/70'
                        }`}
                      >
                        {s === 'pending' ? 'Needs review' : 'All'}
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  onClick={() => {
                    void loadEvents();
                    void loadStats();
                  }}
                  className="flex items-center gap-1.5 rounded-lg border border-white/8 px-3 py-1.5 text-xs text-white/50 transition-colors hover:text-white/80"
                >
                  <RefreshCw className="h-3 w-3" />
                  Refresh
                </button>
              </div>

              <ChangeFeed
                events={events}
                loading={eventsLoading}
                onReview={handleReview}
                filterSignal={filterSignal}
                onFilterSignal={setFilterSignal}
              />
            </section>
          )}

          {/* ── Competitors tab ── */}
          {activeTab === 'competitors' && (
            <section className="space-y-6">
              {/* Baseline URL picker */}
              <div className="rounded-xl border border-white/8 bg-charcoal p-5">
                <h2 className="mb-3 flex items-center gap-2 text-sm font-medium text-white">
                  <Zap className="h-3.5 w-3.5 text-white/60" />
                  Your comparison baseline
                </h2>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={comparisonUrlInput}
                    onChange={(e) => setComparisonUrlInput(e.target.value)}
                    onKeyDown={(e) =>
                      e.key === 'Enter' && comparisonUrlInput.trim() && applyComparisonUrl()
                    }
                    placeholder="https://your-site.com"
                    className="flex-1 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:outline-none"
                  />
                  <button
                    onClick={applyComparisonUrl}
                    className="rounded-lg border border-white/10 px-3 py-2 text-sm text-white/70 hover:text-white"
                  >
                    Apply
                  </button>
                  {latestResult?.url && (
                    <button
                      onClick={() => {
                        setComparisonUrl(latestResult.url!);
                        setComparisonUrlInput(latestResult.url!);
                        window.localStorage.setItem(COMPETITOR_TARGET_URL_KEY, latestResult.url!);
                        setRefreshKey((k) => k + 1);
                      }}
                      className="rounded-lg border border-white/8 px-3 py-2 text-xs text-white/50 hover:text-white/80"
                    >
                      Use latest audit
                    </button>
                  )}
                </div>
                {comparisonUrlError && (
                  <p className="mt-1.5 text-xs text-red-400">{comparisonUrlError}</p>
                )}
              </div>

              {comparisonUrl ? (
                <CompetitorManager
                  token={token ?? undefined}
                  comparisonUrl={comparisonUrl}
                  onCompetitorsChange={() => {
                    setRefreshKey((k) => k + 1);
                    void loadStats();
                  }}
                  onScanComplete={(url) => {
                    setComparisonUrl(url);
                    setComparisonUrlInput(url);
                    window.localStorage.setItem(COMPETITOR_TARGET_URL_KEY, url);
                    setRefreshKey((k) => k + 1);
                  }}
                />
              ) : (
                <div className="rounded-xl border border-white/8 bg-charcoal p-8 text-center">
                  <Plus className="mx-auto h-8 w-8 text-white/20" />
                  <p className="mt-3 text-sm text-white/50">
                    Set your baseline URL above to start tracking competitors
                  </p>
                  <button
                    onClick={() => navigate('/app/analyze')}
                    className="mt-4 inline-flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-sm text-white/70 hover:text-white"
                  >
                    Run an audit first
                  </button>
                </div>
              )}
            </section>
          )}

          {/* ── Compare tab ── */}
          {activeTab === 'compare' && (
            <section className="space-y-6">
              {/* Live ad-hoc comparison */}
              <LiveCompetitorComparison defaultYourUrl={comparisonUrl} />

              {comparisonUrl && (
                <CompetitorComparison
                  key={`${refreshKey}:${comparisonUrl}`}
                  yourUrl={comparisonUrl}
                  token={token ?? undefined}
                  userTier={userTier}
                />
              )}

              {!comparisonUrl && (
                <div className="rounded-xl border border-white/8 bg-charcoal p-8 text-center">
                  <TrendingUp className="mx-auto h-8 w-8 text-white/20" />
                  <p className="mt-3 text-sm text-white/50">
                    Set a baseline URL in the Competitors tab to unlock side-by-side comparison.
                  </p>
                  <button
                    onClick={() => setActiveTab('competitors')}
                    className="mt-4 inline-flex items-center gap-2 rounded-lg border border-white/10 px-4 py-2 text-sm text-white/70 hover:text-white"
                  >
                    <Globe className="h-3.5 w-3.5" />
                    Go to Competitors
                  </button>
                </div>
              )}
            </section>
          )}

          {/* ── Alert Rules tab ── */}
          {activeTab === 'alerts' && (
            <section className="rounded-xl border border-white/8 bg-charcoal p-6">
              <div className="mb-5 flex items-center gap-2">
                <Settings className="h-4 w-4 text-white/60" />
                <h2 className="text-base font-semibold text-white">Alert rules</h2>
              </div>
              <AlertSettingsPanel
                rules={alertRules}
                saving={alertSaving}
                onChange={(patch) => setAlertRules((prev) => ({ ...prev, ...patch }))}
                onSave={handleSaveAlerts}
              />
            </section>
          )}
        </>
      )}
    </div>
  );
}
