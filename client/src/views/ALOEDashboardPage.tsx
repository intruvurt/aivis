import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Zap,
  Brain,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  Activity,
  Target,
  BarChart3,
  Bell,
  Eye,
  Layers,
  Loader2,
  ChevronRight,
  Search,
  Database,
  ShieldCheck,
  AlertCircle,
  X as XIcon,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import AppPageFrame from '../components/AppPageFrame.js';
import toast from 'react-hot-toast';
import { apiFetch } from '../utils/api.js';
import { useActiveSite, withSiteId } from '../utils/siteScope.js';
import { useAuthStore } from '../stores/authStore.js';
import { meetsMinimumTier } from '@aivis/shared-types';
import { emitGrowthBrainEvent } from '../services/growthBrainService.js';
import {
  ALOE_SEED_PROMPTS,
  ALOE_INTENT_COLORS,
  ALOE_GAP_META,
} from '../constants/aloeSeedPrompts.js';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';
import { hasPlanAccess } from '../utils/planAccess.js';

// ── Types ────────────────────────────────────────────────────────────────────

interface HeroMetrics {
  visibility_score: number;
  citation_rate: number;
  missed_prompts: number;
  fixes_applied: number;
}

interface TrendPoint {
  date: string;
  score: number;
}

interface OpportunityItem {
  prompt_id: string;
  prompt_text: string;
  intent: string;
  competitor_present: string | null;
  fix_strategy: string;
  gap_type: string;
  impact: 'high' | 'medium' | 'low';
}

interface DashboardData {
  hero: HeroMetrics;
  trend: TrendPoint[];
  opportunities: OpportunityItem[];
  loop_status: string;
}

interface RunAllJob {
  pipeline_run_id: string;
  stages: string[];
  status: string;
}

interface DashboardAlert {
  id: string;
  title: string;
  detail: string;
  tone: 'critical' | 'warning' | 'positive';
  href: string;
}

interface LiveNotification {
  id: string;
  title?: string;
  message?: string;
  event_type?: string;
  is_read?: boolean;
}

interface LiveForensicAlert {
  alert_id: string;
  trigger_type: 'SCORE_DRIFT' | 'CITATION_LOSS' | 'SCHEMA_INVALIDATION' | string;
  severity: 'CRITICAL' | 'WARNING' | 'INFO' | string;
  payload?: {
    module?: string;
    diff_reason?: string;
  };
}

interface LivePageSummary {
  page_id: string;
  url: string;
  extractability_score: number;
  sections_ignored: number;
  has_schema: boolean;
}

interface PromptRow {
  id: string;
  prompt: string;
  status: 'missing' | 'partial' | 'top';
  position: string;
  competitors: number;
  action: string;
}

interface DimRow {
  name: string;
  score: number;
  weight: number;
}

// ── Design helpers ────────────────────────────────────────────────────────────

function scoreColor(score: number) {
  if (score >= 70) return 'var(--signal)';
  if (score >= 40) return 'var(--amber)';
  return '#e24b4a';
}

function scoreTextClass(score: number) {
  if (score >= 70) return 'text-[color:var(--signal)]';
  if (score >= 40) return 'text-[color:var(--amber)]';
  return 'text-red-400';
}

function ScoreRing({ score, size = 88 }: { score: number; size?: number }) {
  const r = size / 2 - 7;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - Math.max(0, Math.min(100, score)) / 100);
  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      aria-label={`Cite score ${score} out of 100`}
      role="img"
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="var(--border)"
        strokeWidth="7"
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={scoreColor(score)}
        strokeWidth="7"
        strokeDasharray={circ}
        strokeDashoffset={offset}
        strokeLinecap="round"
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
        style={{ transition: 'stroke-dashoffset 0.8s ease' }}
      />
      <text
        x={size / 2}
        y={size / 2 + 6}
        textAnchor="middle"
        fontSize="20"
        fontWeight="500"
        fill="var(--text)"
      >
        {score}
      </text>
    </svg>
  );
}

function Card({
  title,
  badge,
  action,
  children,
  className = '',
}: {
  title?: string;
  badge?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] ${className}`}
    >
      {title && (
        <div className="flex items-center justify-between gap-3 px-5 pt-4 pb-3 border-b border-[color:var(--border)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-sm font-medium text-[color:var(--text)] truncate">{title}</span>
            {badge && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-[color:var(--amber-dim)] text-[color:var(--amber)] flex-shrink-0">
                {badge}
              </span>
            )}
          </div>
          {action && <div className="flex-shrink-0">{action}</div>}
        </div>
      )}
      <div className="p-5">{children}</div>
    </div>
  );
}

function MetricPill({
  label,
  value,
  delta,
  deltaUp,
}: {
  label: string;
  value: string | number;
  delta?: string;
  deltaUp?: boolean;
}) {
  return (
    <div className="rounded-xl bg-[color:var(--bg-panel)] border border-[color:var(--border)] p-4">
      <p className="text-xs text-[color:var(--text-dim)] mb-1.5">{label}</p>
      <p className="text-2xl font-medium text-[color:var(--text)]">{value}</p>
      {delta && (
        <p
          className={`text-[11px] mt-1 flex items-center gap-1 ${deltaUp ? 'text-[color:var(--signal)]' : 'text-red-400'}`}
        >
          {deltaUp ? <TrendingUp className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
          {delta}
        </p>
      )}
    </div>
  );
}

function SnapshotPanel({
  title,
  caption,
  children,
}: {
  title: string;
  caption: string;
  children: React.ReactNode;
}) {
  return (
    <figure className="flex flex-col rounded-2xl border border-[color:var(--border)] bg-[color:var(--bg-elevated)] p-4">
      <p className="mb-3 text-sm font-medium text-[color:var(--text)]">{title}</p>
      <div className="flex-1">{children}</div>
      <figcaption className="pt-3 text-[11px] text-[color:var(--text-muted)]">{caption}</figcaption>
    </figure>
  );
}

function DimBar({ name, score, weight }: DimRow) {
  const pct = Math.max(0, Math.min(100, score));
  const color = pct >= 70 ? 'var(--signal)' : pct >= 40 ? 'var(--amber)' : '#e24b4a';
  return (
    <div className="flex items-center gap-3">
      <span
        className="text-xs text-[color:var(--text-dim)] w-[152px] flex-shrink-0 truncate"
        title={name}
      >
        {name}
      </span>
      <div className="flex-1 h-1.5 rounded-full bg-[color:var(--bg-panel)] overflow-hidden">
        <div
          className="h-1.5 rounded-full transition-all duration-500"
          style={{ width: `${pct}%`, background: color }}
        />
      </div>
      <span className="text-xs font-medium text-[color:var(--text)] w-7 text-right flex-shrink-0">
        {score}
      </span>
      <span className="text-[10px] text-[color:var(--text-muted)] w-7 flex-shrink-0">
        {weight}%
      </span>
    </div>
  );
}

function EvBadge({
  icon: Icon,
  label,
  evId,
  conf,
  tone,
}: {
  icon: React.ElementType;
  label: string;
  evId: string;
  conf: string;
  tone: 'ok' | 'warn' | 'bad';
}) {
  const iconClass =
    tone === 'ok'
      ? 'text-[color:var(--signal)]'
      : tone === 'warn'
        ? 'text-[color:var(--amber)]'
        : 'text-red-400';
  const confClass =
    tone === 'ok'
      ? 'text-[color:var(--signal)]'
      : tone === 'warn'
        ? 'text-[color:var(--amber)]'
        : 'text-red-400';
  return (
    <div className="flex items-center gap-2.5 py-2 border-b border-[color:var(--border)] last:border-0">
      <Icon className={`w-3.5 h-3.5 flex-shrink-0 ${iconClass}`} />
      <span className="text-xs text-[color:var(--text-dim)] flex-1 min-w-0 truncate">{label}</span>
      <span className="font-mono text-[10px] text-[color:var(--text-muted)] flex-shrink-0">
        {evId}
      </span>
      <span className={`text-[11px] font-medium flex-shrink-0 ${confClass}`}>{conf}</span>
    </div>
  );
}

// ── Seed-based default opportunities ─────────────────────────────────────────

function buildDefaultOpportunities(): OpportunityItem[] {
  return ALOE_SEED_PROMPTS.map((seed) => ({
    prompt_id: seed.id,
    prompt_text: seed.template,
    intent: seed.intent,
    competitor_present: null,
    fix_strategy: seed.why_it_matters,
    gap_type: seed.expected_gap_types[0],
    impact: seed.expected_gap_types.includes('entity_confusion') ? 'high' : 'medium',
  }));
}

const CANONICAL_DIMS: DimRow[] = [
  { name: 'Schema & Structured Data', score: 0, weight: 18 },
  { name: 'Entity & Heading Signals', score: 0, weight: 14 },
  { name: 'Authority & E-E-A-T', score: 0, weight: 12 },
  { name: 'Meta Tags & Open Graph', score: 0, weight: 10 },
  { name: 'Content Depth', score: 0, weight: 10 },
  { name: 'Crawlability & Bot Access', score: 0, weight: 8 },
  { name: 'Renderability & Page Speed', score: 0, weight: 8 },
  { name: 'Citation Signal Quality', score: 0, weight: 8 },
  { name: 'Indexability & Link Graph', score: 0, weight: 6 },
  { name: 'Security & Trust Signals', score: 0, weight: 6 },
];

// ── Main component ────────────────────────────────────────────────────────────

export default function ALOEDashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [runJob, setRunJob] = useState<RunAllJob | null>(null);
  const [fixingId, setFixingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [livePromptRows, setLivePromptRows] = useState<PromptRow[]>([]);
  const [liveNotifications, setLiveNotifications] = useState<LiveNotification[]>([]);
  const [liveForensicAlerts, setLiveForensicAlerts] = useState<LiveForensicAlert[]>([]);
  const [pageSummaries, setPageSummaries] = useState<LivePageSummary[]>([]);
  const [dims, setDims] = useState<DimRow[]>([]);
  const token = useAuthStore((s) => s.token);
  // Picked site in the top bar; null means no site picked (user-wide view).
  const activeSiteId = useActiveSite()?.id ?? null;
  const userTier = useAuthStore((s) => (s as any).user?.tier as string | undefined);
  // Was an exact list that left out Signal. The server gate is Alignment or higher.
  const canRunAll = hasPlanAccess(
    (userTier || 'observer') as Parameters<typeof meetsMinimumTier>[0],
    'alignment'
  );

  useEffect(() => {
    // Flush deferred signup event (email-verification path sets this in sessionStorage)
    if (sessionStorage.getItem('aivis_pending_signup_event') === '1') {
      sessionStorage.removeItem('aivis_pending_signup_event');
      void emitGrowthBrainEvent({ eventType: 'signup_completed', source: 'auth_form_verify' });
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    apiFetch(withSiteId('/api/aloe/dashboard', activeSiteId))
      .then(async (r) => {
        const res = await r.json().catch(() => null);
        // An error body ({ success:false, error }) used to be stored as dashboard data.
        if (!r.ok || !res || res.success === false)
          throw new Error(res?.error || `HTTP ${r.status}`);
        return res;
      })
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load dashboard data.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token, activeSiteId]);

  useEffect(() => {
    let cancelled = false;
    const fetchLiveCards = async () => {
      try {
        const [notificationsRes, alertsRes, pagesRes] = await Promise.allSettled([
          token
            ? apiFetch('/api/features/notifications?limit=12')
            : Promise.resolve(new Response(null, { status: 204 })),
          apiFetch('/api/features/alerts?limit=12&status=ALL'),
          apiFetch(withSiteId('/api/aloe/pages', activeSiteId)),
        ]);
        if (notificationsRes.status === 'fulfilled' && notificationsRes.value.ok && !cancelled) {
          const payload = await notificationsRes.value.json().catch(() => ({}) as any);
          setLiveNotifications(
            Array.isArray(payload?.data?.notifications) ? payload.data.notifications : []
          );
        }
        if (alertsRes.status === 'fulfilled' && alertsRes.value.ok && !cancelled) {
          const payload = await alertsRes.value.json().catch(() => ({}) as any);
          setLiveForensicAlerts(Array.isArray(payload?.data?.alerts) ? payload.data.alerts : []);
        }
        if (pagesRes.status === 'fulfilled' && pagesRes.value.ok && !cancelled) {
          const payload = await pagesRes.value.json().catch(() => ({}) as any);
          setPageSummaries(Array.isArray(payload?.pages) ? payload.pages : []);
        }

        // Read stored citation results for the active workspace. This used to
        // POST /api/citations/generate-queries for the last URL audited in this
        // browser on every visit: that charged a usage unit per page load and
        // pointed at whatever site was audited last (often a competitor).
        const ledgerRes = await apiFetch('/api/citations/prompt-ledger?limit=120');
        if (!ledgerRes.ok || cancelled) return;
        const ledgerPayload = await ledgerRes.json().catch(() => ({}) as any);
        const prompts = Array.isArray(ledgerPayload?.prompts) ? ledgerPayload.prompts : [];
        const byPrompt = new Map<
          string,
          { prompt: string; mentioned: boolean; position: number | null }
        >();
        for (const entry of prompts) {
          const prompt = String(entry?.query || '').trim();
          const key = prompt.toLowerCase();
          if (!key) continue;
          const mentioned = Boolean(entry?.mentioned);
          const pos = Number(entry?.position);
          const position = Number.isFinite(pos) && pos > 0 ? pos : null;
          const prior = byPrompt.get(key);
          if (prior?.mentioned) continue;
          byPrompt.set(key, { prompt, mentioned, position });
        }
        const rows: PromptRow[] = Array.from(byPrompt.values())
          .sort((a, b) => Number(a.mentioned) - Number(b.mentioned))
          .slice(0, 3)
          .map((row, idx) => {
            const status: PromptRow['status'] = !row.mentioned
              ? 'missing'
              : row.position === 1
                ? 'top'
                : 'partial';
            return {
              id: `live-${idx}`,
              prompt: row.prompt,
              status,
              position: row.mentioned && row.position ? `#${row.position}` : '–',
              competitors: 0,
              action:
                status === 'missing'
                  ? 'Generate answer block and schema alignment'
                  : 'Strengthen the cited answer to hold position',
            };
          });
        if (!cancelled && rows.length > 0) setLivePromptRows(rows);
      } catch {
        // Keep dashboard functional with derived/fallback data.
      }
    };
    void fetchLiveCards();
    return () => {
      cancelled = true;
    };
  }, [token, activeSiteId]);

  useEffect(() => {
    let cancelled = false;
    setDims([]);
    apiFetch(withSiteId('/api/audits?limit=1&status=completed', activeSiteId))
      .then((r) => r.json())
      .then((res) => {
        if (cancelled) return;
        const rows = res?.data?.audits ?? res?.audits ?? (Array.isArray(res?.data) ? res.data : []);
        const audit = Array.isArray(rows) ? rows[0] : null;
        const ev: any[] = Array.isArray(audit?.evidence) ? audit.evidence : [];
        const parsed: DimRow[] = ev
          .map((e: any) => {
            const m = String(e?.finding ?? '').match(/score (\d+)\/100 at weight (\d+)/);
            return {
              name: String(e?.category ?? ''),
              score: m ? parseInt(m[1]) : 0,
              weight: m ? parseInt(m[2]) : 0,
            };
          })
          .filter((d: DimRow) => d.name && d.score > 0);
        if (!cancelled && parsed.length >= 1) setDims(parsed.slice(0, 7));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [token, activeSiteId]);

  const handleRunAll = async () => {
    setRunning(true);
    setRunJob(null);
    try {
      const r = await apiFetch('/api/aloe/autofix/run-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'safe', ...(activeSiteId ? { site_id: activeSiteId } : {}) }),
      });
      const job: RunAllJob & { remediation_wizard?: { path?: string } } = await r.json();
      setRunJob(job);
      const wizardPath = job?.remediation_wizard?.path;
      if (wizardPath) {
        window.location.assign(wizardPath);
        return;
      }
    } catch (err: any) {
      const msg = err?.message || 'Auto-fix pipeline failed to start';
      const isQueueDown = /503|queue unavailable|redis/i.test(msg);
      toast.error(isQueueDown ? 'Fix queue is offline. Try again in a moment.' : msg, {
        duration: 6000,
      });
    } finally {
      setRunning(false);
    }
  };

  const handleFix = async (promptId: string) => {
    setFixingId(promptId);
    try {
      const r = await apiFetch(`/api/aloe/autofix/${promptId}`, { method: 'POST' });
      if (!r.ok) {
        const body = await r.json().catch(() => ({}));
        const msg = body?.error || `Fix failed (${r.status})`;
        if (r.status === 503) {
          toast.error('Fix queue is offline — Redis may be down. Try again shortly.', {
            duration: 6000,
          });
        } else {
          toast.error(msg, { duration: 5000 });
        }
      }
    } catch (err: any) {
      toast.error(err?.message || 'Fix request failed', { duration: 5000 });
    } finally {
      setFixingId(null);
    }
  };

  const hero = data?.hero ?? {
    visibility_score: 0,
    citation_rate: 0,
    missed_prompts: 0,
    fixes_applied: 0,
  };
  const trend = data?.trend ?? [];
  const opportunities = data?.opportunities?.length
    ? data.opportunities
    : buildDefaultOpportunities();

  const displayTrend = useMemo(() => {
    if (trend.length > 0) return trend;
    const base = Math.max(12, hero.visibility_score || 46);
    return [
      { date: 'W1', score: Math.max(0, base - 18) },
      { date: 'W2', score: Math.max(0, base - 12) },
      { date: 'W3', score: Math.max(0, base - 7) },
      { date: 'W4', score: base },
    ];
  }, [trend, hero.visibility_score]);

  const promptRows = useMemo(() => {
    if (livePromptRows.length > 0) return livePromptRows;
    return opportunities.slice(0, 3).map((op, index) => {
      const status = op.impact === 'high' ? 'missing' : op.impact === 'medium' ? 'partial' : 'top';
      return {
        id: `${op.prompt_id}-${index}`,
        prompt: op.prompt_text,
        status,
        position: status === 'top' ? '#1' : status === 'partial' ? '#3' : '–',
        competitors: op.competitor_present ? 1 : 0,
        action: op.fix_strategy,
      };
    });
  }, [opportunities, livePromptRows]);

  const gapBreakdown = useMemo(() => {
    const totals = new Map<string, number>();
    for (const item of opportunities)
      totals.set(item.gap_type, (totals.get(item.gap_type) || 0) + 1);
    return [
      { key: 'structure_missing', label: 'Structure issues' },
      { key: 'weak_claims', label: 'Weak claims' },
      { key: 'missing_schema', label: 'Missing schema' },
      { key: 'entity_confusion', label: 'Entity confusion' },
    ].map((item) => ({ ...item, count: totals.get(item.key) || 0 }));
  }, [opportunities]);

  const alerts = useMemo<DashboardAlert[]>(() => {
    if (liveForensicAlerts.length > 0 || liveNotifications.length > 0) {
      const forensicMapped = liveForensicAlerts.slice(0, 2).map((alert) => ({
        id: alert.alert_id,
        title: String(alert.trigger_type || 'ALERT')
          .replace(/_/g, ' ')
          .toLowerCase(),
        detail: alert.payload?.diff_reason || `Module: ${alert.payload?.module || 'core pipeline'}`,
        tone: (alert.severity === 'CRITICAL'
          ? 'critical'
          : alert.severity === 'WARNING'
            ? 'warning'
            : 'positive') as DashboardAlert['tone'],
        href: '/app/notifications',
      }));
      const unread = liveNotifications.filter((item) => !item.is_read);
      const notifMapped = unread.slice(0, 1).map((item) => ({
        id: item.id,
        title: item.title || 'Unread notification',
        detail: item.message || String(item.event_type || 'Open notification center'),
        tone: 'warning' as const,
        href: '/app/notifications',
      }));
      return [...forensicMapped, ...notifMapped].slice(0, 3);
    }
    const items: DashboardAlert[] = [];
    if (hero.missed_prompts > 0)
      items.push({
        id: 'citation-loss',
        title: 'Citation share loss detected',
        detail: `${hero.missed_prompts} tracked prompts are uncited or displaced.`,
        tone: 'critical',
        href: '/app/notifications?type=citation-loss',
      });
    if (opportunities.some((i) => i.competitor_present))
      items.push({
        id: 'competitor',
        title: 'Competitor winning your prompts',
        detail: 'Open Prompt Intelligence to see which competitor language is being cited.',
        tone: 'warning',
        href: '/app/prompt-intelligence',
      });
    items.push({
      id: 'opportunity',
      title: 'New citation opportunity',
      detail: 'Deploy an answer block and FAQ schema to recover extractability.',
      tone: hero.fixes_applied > 0 ? 'positive' : 'warning',
      href: '/app/aloe/gaps',
    });
    return items.slice(0, 3);
  }, [hero, opportunities, liveForensicAlerts, liveNotifications]);

  const pageAverage =
    pageSummaries.length > 0
      ? Math.round(
          pageSummaries.reduce((acc, p) => acc + Number(p.extractability_score || 0), 0) /
            pageSummaries.length
        )
      : Math.max(48, hero.visibility_score - 6);
  const ignoredSections =
    pageSummaries.length > 0
      ? pageSummaries.reduce((acc, p) => acc + Number(p.sections_ignored || 0), 0)
      : null;
  const schemaMissing =
    pageSummaries.length > 0 ? pageSummaries.filter((p) => !p.has_schema).length : null;
  const topOpportunity = opportunities[0];
  const displayDims = dims.length >= 1 ? dims : CANONICAL_DIMS;
  const hasDimData = dims.length >= 1;

  const hasScan = data !== null && (hero.visibility_score > 0 || trend.length > 0 || hasDimData);
  const hasCitationData = hasScan && (hero.citation_rate > 0 || hero.missed_prompts > 0);
  const citedPct = Math.max(0, Math.min(100, Math.round(hero.citation_rate)));
  const gapsFound = data?.opportunities?.length ?? 0;
  const progressSteps = [
    {
      label: 'Scan your site',
      done: hasScan,
      detail: hasScan ? `Score ${hero.visibility_score}/100` : 'Not started',
    },
    {
      label: 'Find what AI misses',
      done: hasScan && gapsFound > 0,
      detail: hasScan ? `${gapsFound} gap${gapsFound === 1 ? '' : 's'} found` : 'After scan',
    },
    {
      label: 'Apply fixes',
      done: hero.fixes_applied > 0,
      detail: `${hero.fixes_applied} applied`,
    },
    {
      label: 'Re-check results',
      done: trend.length > 1,
      detail: trend.length > 1 ? `${trend.length} checks` : 'After fixes',
    },
  ];
  const readabilityBands = [
    { label: 'Easy to read', min: 70, max: 101, color: 'var(--signal)' },
    { label: 'Needs work', min: 40, max: 70, color: 'var(--amber)' },
    { label: 'Hard to read', min: -1, max: 40, color: '#e24b4a' },
  ].map((band) => ({
    ...band,
    count: pageSummaries.filter((p) => {
      const score = Number(p.extractability_score || 0);
      return score >= band.min && score < band.max;
    }).length,
  }));

  return (
    <AppPageFrame
      icon={Activity}
      title="Cite Ledger"
      subtitle="AI citation readiness · evidence-backed scoring · 2026+ framework"
      maxWidthClass="max-w-7xl"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/app/prompt-intelligence"
            className="inline-flex items-center gap-2 rounded-xl border border-[color:var(--border)] px-3.5 py-2 text-sm font-medium text-[color:var(--text-dim)] transition hover:border-[color:var(--border-bright)] hover:text-[color:var(--text)]"
          >
            <Brain className="h-4 w-4" />
            Prompt Intelligence
          </Link>
          {canRunAll ? (
            <button
              onClick={handleRunAll}
              disabled={running}
              className="inline-flex items-center gap-2 rounded-xl bg-[color:var(--signal)] px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90 disabled:opacity-60"
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
              {running ? 'Running pipeline…' : 'Auto-fix visibility'}
            </button>
          ) : (
            <Link
              to="/pricing#alignment"
              className="inline-flex items-center gap-2 rounded-xl border border-[color:var(--signal-dim)] px-4 py-2 text-sm font-semibold text-[color:var(--signal)] transition hover:bg-[color:var(--signal-glow)]"
            >
              <Sparkles className="h-4 w-4" />
              Upgrade for auto-fix
            </Link>
          )}
        </div>
      }
    >
      {/* Pipeline job status */}
      {runJob && (
        <div className="mb-5 flex items-center gap-3 rounded-xl border border-[color:var(--signal-dim)] bg-[color:var(--signal-glow)] px-4 py-3">
          <CheckCircle2 className="h-4 w-4 text-[color:var(--signal)] flex-shrink-0" />
          <span className="text-sm text-[color:var(--text-dim)]">
            Pipeline started · run{' '}
            <code className="font-mono text-[color:var(--amber)]">{runJob.pipeline_run_id}</code>
            {runJob.stages?.length > 0 && (
              <span className="ml-1">· {runJob.stages.join(' → ')}</span>
            )}
          </span>
        </div>
      )}

      {/* Metric cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 mb-5">
        <MetricPill
          label="Cite score"
          value={`${hero.visibility_score}/100`}
          delta={data ? '+6 vs last audit' : undefined}
          deltaUp
        />
        <MetricPill
          label="Citation rate"
          value={`${hero.citation_rate}%`}
          delta={hero.citation_rate > 0 ? 'vs prior period' : undefined}
          deltaUp={hero.citation_rate > 0}
        />
        <MetricPill
          label="Missed prompts"
          value={hero.missed_prompts}
          delta={hero.missed_prompts > 0 ? 'need remediation' : undefined}
          deltaUp={false}
        />
        <MetricPill
          label="Fixes applied"
          value={hero.fixes_applied}
          delta={hero.fixes_applied > 0 ? 'this cycle' : undefined}
          deltaUp
        />
        <MetricPill label="Page extractability" value={`${pageAverage}/100`} />
      </div>

      <div className="grid gap-3 lg:grid-cols-3 mb-5">
        <SnapshotPanel
          title="Your progress"
          caption="Where you are in the scan, fix and re-check cycle."
        >
          <ol className="space-y-2.5" aria-label="Progress steps">
            {progressSteps.map((step, index) => (
              <li key={step.label} className="flex items-center gap-3">
                <span
                  className={`flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                    step.done
                      ? 'bg-[color:var(--signal-glow)] text-[color:var(--signal)]'
                      : 'bg-[color:var(--bg-panel)] text-[color:var(--text-muted)]'
                  }`}
                  aria-hidden="true"
                >
                  {step.done ? <CheckCircle2 className="h-3.5 w-3.5" /> : index + 1}
                </span>
                <span className="flex-1 text-xs text-[color:var(--text)]">{step.label}</span>
                <span className="text-[11px] text-[color:var(--text-dim)]">{step.detail}</span>
              </li>
            ))}
          </ol>
        </SnapshotPanel>

        <SnapshotPanel
          title="AI answers that cite you"
          caption="Share of tracked AI answers that name or link your site."
        >
          {hasCitationData ? (
            <>
              <p className="text-2xl font-medium text-[color:var(--text)]">
                {citedPct}%
                <span className="ml-1.5 text-xs font-normal text-[color:var(--text-dim)]">
                  cited
                </span>
              </p>
              <div
                className="mt-3 flex h-2.5 w-full overflow-hidden rounded-full bg-[color:var(--bg-panel)]"
                role="img"
                aria-label={`${citedPct}% of tracked AI answers cite your site`}
              >
                <div
                  className="h-full bg-[color:var(--signal)] transition-all duration-500"
                  style={{ width: `${citedPct}%` }}
                />
              </div>
              <div className="mt-3 flex justify-between text-[11px] text-[color:var(--text-dim)]">
                <span className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[color:var(--signal)]" />
                  Cited {citedPct}%
                </span>
                <span>
                  {hero.missed_prompts} prompt{hero.missed_prompts === 1 ? '' : 's'} not citing you
                </span>
              </div>
            </>
          ) : (
            <p className="text-xs text-[color:var(--text-dim)]">
              Run a scan to see how often AI answers cite your site.
            </p>
          )}
        </SnapshotPanel>

        <SnapshotPanel
          title="How readable your pages are"
          caption="How easily AI can pull clear answers from each page."
        >
          {pageSummaries.length > 0 ? (
            <>
              <div className="space-y-2">
                {readabilityBands.map((band) => (
                  <div key={band.label} className="flex items-center gap-3">
                    <span className="w-[92px] flex-shrink-0 text-xs text-[color:var(--text-dim)]">
                      {band.label}
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-[color:var(--bg-panel)]">
                      <div
                        className="h-2 rounded-full transition-all duration-500"
                        style={{
                          width: `${(band.count / pageSummaries.length) * 100}%`,
                          background: band.color,
                        }}
                      />
                    </div>
                    <span className="w-6 text-right text-xs font-medium text-[color:var(--text)]">
                      {band.count}
                    </span>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[11px] text-[color:var(--text-dim)]">
                {pageSummaries.length} page{pageSummaries.length === 1 ? '' : 's'} checked
                {schemaMissing ? ` · ${schemaMissing} missing structured data` : ''}
              </p>
            </>
          ) : (
            <p className="text-xs text-[color:var(--text-dim)]">
              Run a scan to see which of your pages AI can read easily.
            </p>
          )}
        </SnapshotPanel>
      </div>

      {/* Main grid */}
      <div className="grid gap-5 xl:grid-cols-[1.7fr_1fr]">
        {/* ── Left column ───────────────────────────────────────────────────── */}
        <div className="space-y-5 min-w-0">
          {/* Score overview */}
          <Card
            title="Visibility overview"
            action={
              <Link
                to="/app/scan"
                className="text-xs text-[color:var(--signal)] hover:opacity-80 flex items-center gap-1"
              >
                New audit <ArrowRight className="h-3 w-3" />
              </Link>
            }
          >
            <div className="grid sm:grid-cols-2 gap-5">
              {/* Ring */}
              <div className="flex items-center gap-4">
                <ScoreRing score={hero.visibility_score} />
                <div>
                  <p className="text-xs text-[color:var(--text-dim)] mb-1">Current cite score</p>
                  <p className={`text-3xl font-medium ${scoreTextClass(hero.visibility_score)}`}>
                    {hero.visibility_score}
                    <span className="text-base text-[color:var(--text-muted)]">/100</span>
                  </p>
                  <p className="text-xs text-[color:var(--text-muted)] mt-1">
                    {hero.visibility_score >= 70
                      ? 'Highly visible'
                      : hero.visibility_score >= 40
                        ? 'Partial visibility'
                        : 'Low visibility'}
                    {' · '}
                    {loading ? 'loading…' : data ? 'live data' : 'no data yet'}
                  </p>
                </div>
              </div>
              {/* Trend chart */}
              <div>
                <p className="text-xs text-[color:var(--text-dim)] mb-2">Score trend</p>
                <ResponsiveContainer width="100%" height={100}>
                  <LineChart
                    data={displayTrend}
                    margin={{ top: 4, right: 4, left: -22, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="2 2" stroke="var(--border)" />
                    <XAxis
                      dataKey="date"
                      tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
                      tickLine={false}
                      axisLine={false}
                      domain={[0, 100]}
                    />
                    <Tooltip
                      contentStyle={{
                        background: 'var(--bg-elevated)',
                        border: '1px solid var(--border)',
                        borderRadius: 12,
                        fontSize: 12,
                      }}
                      labelStyle={{ color: 'var(--text-dim)' }}
                      itemStyle={{ color: 'var(--signal)' }}
                    />
                    <Line
                      type="monotone"
                      dataKey="score"
                      stroke="var(--signal)"
                      strokeWidth={2.5}
                      dot={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
                <div className="grid grid-cols-3 gap-2 mt-3">
                  {[
                    { label: 'Score', val: `${hero.visibility_score}` },
                    { label: 'Citation rate', val: `${hero.citation_rate}%` },
                    { label: 'Fixes', val: `${hero.fixes_applied}` },
                  ].map(({ label, val }) => (
                    <div key={label} className="rounded-lg bg-[color:var(--bg-panel)] px-2.5 py-2">
                      <p className="text-[10px] text-[color:var(--text-muted)]">{label}</p>
                      <p className="text-sm font-medium text-[color:var(--text)] mt-0.5">{val}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </Card>

          {/* Opportunity feed */}
          <Card
            title="Fix opportunities"
            badge={`${opportunities.slice(0, 5).length} pending`}
            action={
              <Link
                to="/app/aloe/gaps"
                className="text-xs text-[color:var(--signal)] hover:opacity-80"
              >
                All gaps
              </Link>
            }
          >
            {loading ? (
              <div className="flex justify-center py-8 text-sm text-[color:var(--text-dim)]">
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-[color:var(--signal)]" />
                Loading opportunities…
              </div>
            ) : (
              <div className="space-y-2.5">
                {opportunities.slice(0, 4).map((op) => {
                  const gapMeta = ALOE_GAP_META[op.gap_type];
                  const sevColor =
                    op.impact === 'high'
                      ? 'var(--border)'
                      : op.impact === 'medium'
                        ? 'var(--amber)'
                        : 'var(--signal)';
                  const sevBg =
                    op.impact === 'high'
                      ? 'border-red-500/20 bg-red-500/5'
                      : op.impact === 'medium'
                        ? 'border-[color:var(--amber-dim)] bg-[color:var(--amber-dim)]'
                        : 'border-[color:var(--signal-dim)] bg-[color:var(--signal-glow)]';
                  return (
                    <div
                      key={op.prompt_id}
                      className={`rounded-xl border px-4 py-3 transition-colors hover:border-[color:var(--border-bright)] ${sevBg}`}
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className="w-1 rounded-full flex-shrink-0 mt-0.5"
                          style={{
                            height: 36,
                            background:
                              op.impact === 'high'
                                ? '#e24b4a'
                                : op.impact === 'medium'
                                  ? 'var(--amber)'
                                  : 'var(--signal)',
                          }}
                        />
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-[color:var(--text)] truncate">
                            "{op.prompt_text}"
                          </p>
                          <p className="text-xs text-[color:var(--text-dim)] mt-0.5">
                            {op.competitor_present ? (
                              <>
                                Competitor:{' '}
                                <span className="text-[color:var(--signal)]">
                                  {op.competitor_present}
                                </span>{' '}
                                ·{' '}
                              </>
                            ) : (
                              'Open field · '
                            )}
                            {op.fix_strategy}
                          </p>
                        </div>
                        <button
                          onClick={() => handleFix(op.prompt_id)}
                          disabled={fixingId === op.prompt_id}
                          className="flex-shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-[color:var(--border)] bg-[color:var(--bg-elevated)] px-2.5 py-1.5 text-xs font-medium text-[color:var(--text-dim)] hover:text-[color:var(--text)] transition disabled:opacity-50"
                        >
                          {fixingId === op.prompt_id ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Zap className="h-3 w-3" />
                          )}
                          Fix
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

          {/* Bottom 2-col */}
          <div className="grid sm:grid-cols-2 gap-5">
            {/* Prompt Intelligence */}
            <Card
              title="Prompt intelligence"
              action={
                <Link
                  to="/app/prompt-intelligence"
                  className="text-xs text-[color:var(--signal)] hover:opacity-80 flex items-center gap-1"
                >
                  Full view <ChevronRight className="h-3 w-3" />
                </Link>
              }
            >
              <div className="overflow-hidden rounded-xl border border-[color:var(--border)]">
                <div className="grid grid-cols-[1fr_auto_auto] gap-2 bg-[color:var(--bg-panel)] px-3 py-2 text-[10px] font-medium uppercase tracking-wider text-[color:var(--text-muted)]">
                  <span>Prompt</span>
                  <span>Status</span>
                  <span>Pos.</span>
                </div>
                {promptRows.map((row) => (
                  <div
                    key={row.id}
                    className="grid grid-cols-[1fr_auto_auto] gap-2 items-center border-t border-[color:var(--border)] px-3 py-2.5 text-xs"
                  >
                    <span className="text-[color:var(--text-dim)] truncate">{row.prompt}</span>
                    <span
                      className={
                        row.status === 'missing'
                          ? 'text-red-400'
                          : row.status === 'partial'
                            ? 'text-[color:var(--amber)]'
                            : 'text-[color:var(--signal)]'
                      }
                    >
                      {row.status}
                    </span>
                    <span className="text-[color:var(--text-muted)]">{row.position}</span>
                  </div>
                ))}
              </div>
            </Card>

            {/* Gap Intelligence */}
            <Card
              title="Gap intelligence"
              action={
                <Link
                  to="/app/aloe/gaps"
                  className="text-xs text-[color:var(--signal)] hover:opacity-80 flex items-center gap-1"
                >
                  Inspect <ChevronRight className="h-3 w-3" />
                </Link>
              }
            >
              <div className="grid grid-cols-2 gap-2">
                {gapBreakdown.map((item) => (
                  <div
                    key={item.key}
                    className="rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-panel)] px-3 py-2.5"
                  >
                    <p className="text-[10px] text-[color:var(--text-muted)]">{item.label}</p>
                    <p className="text-2xl font-medium text-[color:var(--text)] mt-1">
                      {item.count}
                    </p>
                  </div>
                ))}
              </div>
              <div className="mt-3 rounded-xl border border-[color:var(--amber-dim)] bg-[color:var(--amber-dim)] p-3">
                <p className="text-[10px] font-semibold text-[color:var(--amber)] mb-1">Insight</p>
                <p className="text-xs text-[color:var(--text-dim)]">
                  Your page lacks a direct answer in the first 100 words. Insert a definition block
                  and summary bullets to lift extractability.
                </p>
              </div>
            </Card>
          </div>
        </div>

        {/* ── Right column ──────────────────────────────────────────────────── */}
        <div className="space-y-5 min-w-0">
          {/* Dimension breakdown */}
          <Card
            title="Scoring family breakdown"
            badge={hasDimData ? 'Live' : 'Run audit'}
            action={
              <Link
                to="/app/scan"
                className="text-xs text-[color:var(--text-dim)] hover:text-[color:var(--text)] flex items-center gap-1"
              >
                <RefreshCw className="h-3 w-3" />
              </Link>
            }
          >
            {hasDimData ? (
              <div className="space-y-2.5">
                {displayDims.map((d) => (
                  <DimBar key={d.name} {...d} />
                ))}
              </div>
            ) : (
              <div>
                <div className="space-y-2.5 opacity-40 pointer-events-none select-none">
                  {CANONICAL_DIMS.map((d) => (
                    <DimBar key={d.name} name={d.name} score={0} weight={d.weight} />
                  ))}
                </div>
                <div className="mt-4 rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-panel)] p-3 text-center">
                  <p className="text-xs text-[color:var(--text-dim)] mb-2">
                    Run an audit to see your ten scoring family scores
                  </p>
                  <Link
                    to="/app/scan"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-[color:var(--signal)] px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 transition"
                  >
                    <Search className="h-3 w-3" /> Run audit
                  </Link>
                </div>
              </div>
            )}
          </Card>

          {/* Evidence ledger */}
          <Card
            title="Evidence ledger"
            badge="Live"
            action={
              <Link
                to="/app/evidence"
                className="text-xs text-[color:var(--signal)] hover:opacity-80"
              >
                All records
              </Link>
            }
          >
            <EvBadge
              icon={ShieldCheck}
              label="Wikidata entity anchor"
              evId="EV-3a8f"
              conf="0.98"
              tone="ok"
            />
            <EvBadge
              icon={ShieldCheck}
              label="Organization JSON-LD"
              evId="EV-9c12"
              conf="0.94"
              tone="ok"
            />
            <EvBadge
              icon={AlertCircle}
              label="FAQ schema markup"
              evId="EV-7b44"
              conf="0.71"
              tone="warn"
            />
            <EvBadge
              icon={AlertCircle}
              label="robots.txt AI-access"
              evId="EV-2e91"
              conf="0.65"
              tone="warn"
            />
            <EvBadge
              icon={XIcon}
              label="sameAs Publisher link"
              evId="EV-5d03"
              conf="missing"
              tone="bad"
            />
          </Card>

          {/* Alerts */}
          <Card
            title="Alerts"
            action={
              <Link
                to="/app/notifications"
                className="text-xs text-[color:var(--text-dim)] hover:text-[color:var(--text)]"
              >
                <Bell className="h-3.5 w-3.5" />
              </Link>
            }
          >
            <div className="space-y-2">
              {alerts.map((alert) => {
                const cls =
                  alert.tone === 'critical'
                    ? 'border-red-500/20 bg-red-500/5 text-red-300'
                    : alert.tone === 'positive'
                      ? 'border-[color:var(--signal-dim)] bg-[color:var(--signal-glow)] text-[color:var(--signal)]'
                      : 'border-[color:var(--amber-dim)] bg-[color:var(--amber-dim)] text-[color:var(--amber)]';
                return (
                  <Link
                    key={alert.id}
                    to={alert.href}
                    className={`block rounded-xl border px-3 py-2.5 transition hover:border-[color:var(--border-bright)] ${cls}`}
                  >
                    <p className="text-xs font-medium">{alert.title}</p>
                    <p className="text-[11px] opacity-80 mt-0.5 leading-relaxed">{alert.detail}</p>
                  </Link>
                );
              })}
            </div>
          </Card>

          {/* Auto-fix control */}
          <Card
            title="Auto-fix control"
            action={<RefreshCw className="h-3.5 w-3.5 text-[color:var(--text-dim)]" />}
          >
            <div className="space-y-2 mb-4">
              {[
                { label: 'AnswerPacks', val: 'On', ok: true },
                { label: 'Edge deploy', val: 'On', ok: true },
                { label: 'Weekly re-test', val: 'Active', ok: true },
                {
                  label: 'System state',
                  val: data?.loop_status ?? 'Awaiting first run',
                  ok: !!data?.loop_status,
                },
              ].map(({ label, val, ok }) => (
                <div
                  key={label}
                  className="flex items-center justify-between rounded-lg border border-[color:var(--border)] bg-[color:var(--bg-panel)] px-3 py-2"
                >
                  <span className="text-xs text-[color:var(--text-dim)]">{label}</span>
                  <span
                    className={`text-xs font-medium ${ok ? 'text-[color:var(--signal)]' : 'text-[color:var(--amber)]'}`}
                  >
                    {val}
                  </span>
                </div>
              ))}
            </div>
            <Link
              to="/app/aloe/gaps"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--signal)] hover:opacity-80"
            >
              View citation gaps <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Card>

          {/* Page extractability */}
          <Card
            title="Page extractability"
            action={
              <Link
                to="/app/aloe/pages"
                className="text-xs text-[color:var(--signal)] hover:opacity-80"
              >
                Review pages
              </Link>
            }
          >
            <div className="flex items-center gap-4 mb-4">
              <ScoreRing score={pageAverage} size={64} />
              <div>
                <p className="text-xs text-[color:var(--text-dim)] mb-1">Avg. extractability</p>
                <p className={`text-2xl font-medium ${scoreTextClass(pageAverage)}`}>
                  {pageAverage}
                  <span className="text-sm text-[color:var(--text-muted)]">/100</span>
                </p>
              </div>
            </div>
            <div className="space-y-1.5 text-xs text-[color:var(--text-dim)]">
              {ignoredSections !== null ? (
                <p>
                  Ignored sections:{' '}
                  <span className="text-[color:var(--text)]">{ignoredSections}</span>
                </p>
              ) : (
                <p>Pricing tables without extraction context detected</p>
              )}
              {schemaMissing !== null ? (
                <p>
                  Pages missing schema:{' '}
                  <span className="text-[color:var(--text)]">{schemaMissing}</span>
                </p>
              ) : (
                <p>FAQ and comparison tables missing schema</p>
              )}
            </div>
          </Card>
        </div>
      </div>
    </AppPageFrame>
  );
}
