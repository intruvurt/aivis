import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Zap,
  Brain,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
  ArrowRight,
  RefreshCw,
  Activity,
  Target,
  BarChart3,
  Bell,
  Eye,
  Layers,
  Loader2,
  ChevronRight,
} from 'lucide-react';
import AppPageFrame from '../components/AppPageFrame';
import toast from 'react-hot-toast';
import { apiFetch } from '../utils/api';
import { useAuthStore } from '../stores/authStore';
import { ALOE_SEED_PROMPTS, ALOE_INTENT_COLORS, ALOE_GAP_META } from '../constants/aloeSeedPrompts';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts';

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

// ── Sub-components ────────────────────────────────────────────────────────────

function MetricCard({
  label,
  value,
  unit,
  delta,
  icon: Icon,
  color,
}: {
  label: string;
  value: number | string;
  unit?: string;
  delta?: string;
  icon: React.ElementType;
  color: string;
}) {
  return (
    <div className="bg-[#0f0f0f] border border-[#f4b860]/15 rounded-[20px] px-5 py-4 flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <span className="text-xs text-[#ffe5c1]/50 uppercase tracking-widest">{label}</span>
        <Icon className={`w-4 h-4 ${color}`} />
      </div>
      <div className="flex items-end gap-1.5">
        <span className={`text-3xl font-bold tracking-tight ${color}`}>{value}</span>
        {unit && <span className="text-sm text-[#ffe5c1]/40 mb-1">{unit}</span>}
      </div>
      {delta && <span className="text-xs text-emerald-400">{delta}</span>}
    </div>
  );
}

function ImpactBadge({ impact }: { impact: 'high' | 'medium' | 'low' }) {
  const map = {
    high: 'bg-rose-500/15 text-rose-400 border-rose-500/20',
    medium: 'bg-amber-500/15 text-amber-400 border-amber-500/20',
    low: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/20',
  };
  return (
    <span
      className={`text-[10px] uppercase tracking-widest px-2 py-0.5 rounded-full border font-semibold ${map[impact]}`}
    >
      {impact}
    </span>
  );
}

function SectionCard({
  title,
  eyebrow,
  children,
  action,
  className = '',
}: {
  title: string;
  eyebrow?: string;
  children: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`rounded-[24px] border border-[#f4b860]/15 bg-[radial-gradient(circle_at_top,_rgba(244,184,96,0.12),_rgba(15,15,15,0.96)_45%)] p-5 ${className}`}
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          {eyebrow && (
            <p className="mb-1 text-[10px] uppercase tracking-[0.28em] text-[#ffe5c1]/35">
              {eyebrow}
            </p>
          )}
          <h2 className="text-sm font-semibold text-[#fff3df]">{title}</h2>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function ControlPill({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: 'active' | 'pending' | 'warning';
}) {
  const toneClass =
    tone === 'active'
      ? 'border-emerald-400/20 bg-emerald-400/10 text-emerald-300'
      : tone === 'warning'
        ? 'border-amber-400/20 bg-amber-400/10 text-amber-300'
        : 'border-white/10 bg-white/5 text-[#ffe5c1]/65';

  return (
    <div className={`rounded-2xl border px-3 py-2 ${toneClass}`}>
      <p className="text-[10px] uppercase tracking-[0.22em]">{label}</p>
      <p className="mt-1 text-sm font-semibold">{value}</p>
    </div>
  );
}

// ── Default data from seed prompts (shown before first scan) ──────────────────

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
  const token = useAuthStore((s) => s.token);
  const userTier = useAuthStore((s) => (s as any).user?.tier as string | undefined);
  const canRunAll = userTier === 'alignment' || userTier === 'scorefix' || userTier === 'enterprise';

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiFetch('/api/aloe/dashboard')
      .then((r) => r.json())
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load AiVIS Cite Ledger command data.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    let cancelled = false;

    const fetchLiveCards = async () => {
      try {
        const [notificationsRes, alertsRes, pagesRes] = await Promise.allSettled([
          token
            ? apiFetch('/api/features/notifications?limit=12')
            : Promise.resolve(new Response(null, { status: 204 })),
          apiFetch('/api/features/alerts?limit=12&status=ALL'),
          apiFetch('/api/aloe/pages'),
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

        const lastUrl = window.localStorage.getItem('aivis.lastAnalyzedUrl') || '';
        const normalizedUrl = String(lastUrl).trim();
        if (!normalizedUrl) return;

        const [queriesRes, ledgerRes] = await Promise.allSettled([
          apiFetch('/api/citations/generate-queries', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: normalizedUrl }),
          }),
          apiFetch(
            `/api/citations/prompt-ledger?url=${encodeURIComponent(normalizedUrl)}&limit=120`
          ),
        ]);

        if (queriesRes.status !== 'fulfilled' || !queriesRes.value.ok || cancelled) return;

        const queryPayload = await queriesRes.value.json().catch(() => ({}) as any);
        const mapping = Array.isArray(queryPayload?.prompt_mapping)
          ? queryPayload.prompt_mapping
          : [];
        const queries = Array.isArray(queryPayload?.queries) ? queryPayload.queries : [];

        const ledgerState = new Map<string, boolean>();
        if (ledgerRes.status === 'fulfilled' && ledgerRes.value.ok) {
          const ledgerPayload = await ledgerRes.value.json().catch(() => ({}) as any);
          const prompts = Array.isArray(ledgerPayload?.prompts) ? ledgerPayload.prompts : [];
          for (const entry of prompts) {
            const key = String(entry?.query || '')
              .trim()
              .toLowerCase();
            if (!key) continue;
            const mentioned = Boolean(entry?.mentioned);
            const prior = ledgerState.get(key);
            if (prior === true) continue;
            ledgerState.set(key, mentioned);
          }
        }

        const rows: PromptRow[] = mapping.slice(0, 3).map((row: any, idx: number) => {
          const prompt = String(row?.prompt || '').trim();
          const state = ledgerState.get(prompt.toLowerCase());
          const status: PromptRow['status'] =
            state === true ? 'top' : state === false ? 'missing' : 'partial';
          return {
            id: `live-${idx}`,
            prompt: prompt || String(queries[idx]?.query || queries[idx] || `Prompt ${idx + 1}`),
            status,
            position: status === 'top' ? '#1' : status === 'partial' ? '#3' : ',',
            competitors: 0,
            action: String(
              row?.reason || row?.recommended_block || 'Generate answer block and schema alignment'
            ),
          };
        });

        if (!cancelled && rows.length > 0) {
          setLivePromptRows(rows);
        }
      } catch {
        // Keep dashboard functional with derived/fallback data.
      }
    };

    void fetchLiveCards();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const handleRunAll = async () => {
    setRunning(true);
    setRunJob(null);
    try {
      const r = await apiFetch('/api/aloe/autofix/run-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'safe' }),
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
      toast.error(
        isQueueDown
          ? 'Fix queue is offline. Try again in a moment or contact support.'
          : msg,
        { duration: 6000 }
      );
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
          toast.error('Fix queue is offline — Redis may be down. Try again shortly.', { duration: 6000 });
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
    return opportunities.slice(0, 3).map((opportunity, index) => {
      const status =
        opportunity.impact === 'high'
          ? 'missing'
          : opportunity.impact === 'medium'
            ? 'partial'
            : 'top';
      const position = status === 'top' ? '#1' : status === 'partial' ? '#3' : ',';
      return {
        id: `${opportunity.prompt_id}-${index}`,
        prompt: opportunity.prompt_text,
        status,
        position,
        competitors: opportunity.competitor_present ? 1 : 0,
        action: opportunity.fix_strategy,
      };
    });
  }, [opportunities]);

  const gapBreakdown = useMemo(() => {
    const totals = new Map<string, number>();
    for (const item of opportunities) {
      totals.set(item.gap_type, (totals.get(item.gap_type) || 0) + 1);
    }

    const order = [
      { key: 'structure_missing', label: 'Structure Issues' },
      { key: 'weak_claims', label: 'Weak Claims' },
      { key: 'missing_schema', label: 'Missing Schema' },
      { key: 'entity_confusion', label: 'Entity Confusion' },
    ];

    return order.map((item) => ({
      ...item,
      count: totals.get(item.key) || 0,
    }));
  }, [opportunities]);

  const alerts = useMemo<DashboardAlert[]>(() => {
    if (liveForensicAlerts.length > 0 || liveNotifications.length > 0) {
      const forensicMapped = liveForensicAlerts.slice(0, 2).map((alert) => {
        const tone: DashboardAlert['tone'] =
          alert.severity === 'CRITICAL'
            ? 'critical'
            : alert.severity === 'WARNING'
              ? 'warning'
              : 'positive';
        const triggerLabel = String(alert.trigger_type || 'ALERT').replace(/_/g, ' ');
        const detail =
          alert.payload?.diff_reason || `Module: ${alert.payload?.module || 'core pipeline'}`;
        return {
          id: alert.alert_id,
          title: triggerLabel,
          detail,
          tone,
          href: '/app/notifications',
        };
      });

      const unread = liveNotifications.filter((item) => !item.is_read);
      const notificationMapped = unread.slice(0, 1).map((item) => ({
        id: item.id,
        title: item.title || 'Unread account notification',
        detail: item.message || String(item.event_type || 'Open notification center for details'),
        tone: 'warning' as const,
        href: '/app/notifications',
      }));

      return [...forensicMapped, ...notificationMapped].slice(0, 3);
    }

    const items: DashboardAlert[] = [];

    if (hero.missed_prompts > 0) {
      items.push({
        id: 'citation-loss',
        title: 'You lost citation share on high-value prompts',
        detail: `${hero.missed_prompts} tracked prompts are still uncited or displaced.`,
        tone: 'critical',
        href: '/app/notifications?type=citation-loss',
      });
    }

    if (opportunities.some((item) => item.competitor_present)) {
      items.push({
        id: 'competitor-overtook',
        title: 'Competitors are winning prompts you should own',
        detail: 'Open Prompt Intelligence to inspect the exact competitor language being cited.',
        tone: 'warning',
        href: '/app/prompt-intelligence',
      });
    }

    items.push({
      id: 'new-opportunity',
      title: 'New opportunity detected',
      detail: 'Deploy an answer block plus FAQ schema to recover extractability quickly.',
      tone: hero.fixes_applied > 0 ? 'positive' : 'warning',
      href: '/app/aloe/gaps',
    });

    return items.slice(0, 3);
  }, [hero.missed_prompts, hero.fixes_applied, opportunities]);

  const topOpportunity = opportunities[0];
  const pageAverage =
    pageSummaries.length > 0
      ? Math.round(
          pageSummaries.reduce((acc, page) => acc + Number(page.extractability_score || 0), 0) /
            pageSummaries.length
        )
      : Math.max(48, hero.visibility_score - 6);
  const ignoredSections =
    pageSummaries.length > 0
      ? pageSummaries.reduce((acc, page) => acc + Number(page.sections_ignored || 0), 0)
      : null;
  const schemaMissing =
    pageSummaries.length > 0 ? pageSummaries.filter((page) => !page.has_schema).length : null;

  return (
    <AppPageFrame
      icon={Zap}
      title="ALOE, Auto-Optimization Engine"
      subtitle="ALOE finds what's blocking your AI citations, fixes it, and verifies the lift, across four stages. Start here, then drill into any stage below."
      maxWidthClass="max-w-7xl"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/app/prompt-intelligence"
            className="inline-flex items-center gap-2 rounded-2xl border border-white/10 px-4 py-2.5 text-sm font-semibold text-[#ffe5c1]/80 transition-colors hover:border-[#f4b860]/25 hover:text-[#fff3df]"
          >
            <Brain className="h-4 w-4" /> Prompt Intelligence
          </Link>
          {canRunAll ? (
            <button
              onClick={handleRunAll}
              disabled={running}
              className="inline-flex items-center gap-2 rounded-2xl bg-[#f4b860] px-5 py-2.5 text-sm font-bold text-[#0f0f0f] transition-colors hover:bg-[#ffe5c1] disabled:opacity-60"
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
              {running ? 'Running Full Pipeline…' : 'Auto-Fix My Visibility'}
            </button>
          ) : (
            <Link
              to="/pricing#alignment"
              className="inline-flex items-center gap-2 rounded-2xl border border-[#f4b860]/30 px-5 py-2.5 text-sm font-bold text-[#f4b860]/70 transition-colors hover:border-[#f4b860]/60 hover:text-[#f4b860]"
            >
              <Zap className="h-4 w-4" /> Upgrade for Auto-Fix
            </Link>
          )}
        </div>
      }
    >
      {/* ALOE stage hub, explains the engine + links to each stage */}
      <section className="mb-6 rounded-2xl border border-white/10 bg-[#0f0f0f]/55 p-5">
        <p className="text-[10px] uppercase tracking-[0.28em] text-[#ffe5c1]/45">How ALOE works, 4 stages</p>
        <p className="mt-1 text-sm text-[#ffe5c1]/70">
          ALOE (Auto-Layer Optimization Engine) turns an audit into action: it finds the gaps stopping
          AI engines from citing you, applies fixes, checks each page is readable to AI crawlers, and
          can deploy schema at the edge, then re-tests to confirm the lift.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { n: 1, to: '/app/aloe/gaps', label: 'Citation Gaps', desc: 'See exactly which queries and signals are blocking your citations, ranked by impact.' },
            { n: 2, to: '/app/aloe/pages', label: 'Page Readability', desc: 'Check that AI crawlers can actually read and extract each page (not JS-gated).' },
            { n: 3, to: '/app/aloe/edge', label: 'Edge Schema Injection', desc: 'Deploy AnswerPacks and schema blocks at the edge to target specific AI engines.' },
            { n: 4, to: '/app/llm-tracker', label: 'Live LLM Tracker', desc: 'Per-prompt citation tracking across all AI engines — rank, sentiment, visibility.' },
          ].map((stage) => (
            <Link
              key={stage.to}
              to={stage.to}
              className="group rounded-xl border border-white/10 bg-black/20 p-3.5 transition-colors hover:border-[#f4b860]/35"
            >
              <div className="flex items-center gap-2">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#f4b860]/15 text-xs font-bold text-[#f4b860]">{stage.n}</span>
                <span className="text-sm font-semibold text-[#fff3df] group-hover:text-[#ffe5c1]">{stage.label}</span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-[#ffe5c1]/55">{stage.desc}</p>
            </Link>
          ))}
        </div>
      </section>

      <section className="mb-6 overflow-hidden rounded-[28px] border border-[#f4b860]/20 bg-[linear-gradient(135deg,rgba(244,184,96,0.18),rgba(15,15,15,0.98)_42%,rgba(15,15,15,0.94)_100%)] p-6">
        <div className="grid gap-6 lg:grid-cols-[1.4fr_0.9fr]">
          <div>
            <p className="mb-2 text-[10px] uppercase tracking-[0.32em] text-[#ffe5c1]/40">
              AI visibility operations
            </p>
            <h1 className="max-w-2xl text-3xl font-semibold tracking-tight text-[#fff6ea] sm:text-4xl">
              Start here: find blockers, fix them, and confirm lift
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-[#ffe5c1]/62">
              This page shows the next best action right now. Review the top opportunity, apply a
              fix, then re-test to confirm whether your citation coverage improved.
            </p>

            <div className="mt-4 rounded-2xl border border-white/10 bg-[#0f0f0f]/50 p-4">
              <p className="text-[10px] uppercase tracking-[0.22em] text-[#ffe5c1]/45">
                How to use this page
              </p>
              <div className="mt-2 space-y-1.5 text-xs text-[#ffe5c1]/72">
                <p>1. Check Most important opportunity to see what is costing citations now.</p>
                <p>2. Click Apply Fix to trigger remediation for that prompt.</p>
                <p>3. Re-test and confirm the score + citation rate moved up.</p>
              </div>
              <p className="mt-3 text-[11px] text-[#ffe5c1]/55">
                Full ALOE automation is an Alignment+ workflow.{' '}
                <Link to="/pricing#alignment" className="text-[#f4b860] hover:text-[#ffe5c1]">
                  View plans
                </Link>
                .
              </p>
            </div>

            {topOpportunity && (
              <div className="mt-5 rounded-[22px] border border-rose-400/18 bg-[#0f0f0f]/60 p-4 backdrop-blur">
                <div className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.25em] text-rose-300/80">
                  <AlertTriangle className="h-3.5 w-3.5" /> Most important opportunity
                </div>
                <p className="text-base font-medium text-[#fff3df]">
                  You are not cited for “{topOpportunity.prompt_text}”
                </p>
                <p className="mt-1 text-sm text-[#ffe5c1]/55">
                  {topOpportunity.competitor_present
                    ? `Competitor cited: ${topOpportunity.competitor_present}.`
                    : 'Competitive answer space is still open.'}{' '}
                  Fix available: {topOpportunity.fix_strategy}
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    onClick={() => handleFix(topOpportunity.prompt_id)}
                    disabled={fixingId === topOpportunity.prompt_id}
                    className="inline-flex items-center gap-2 rounded-xl border border-[#f4b860]/30 px-3 py-2 text-xs font-semibold text-[#f4b860] transition-colors hover:bg-[#f4b860]/10 disabled:opacity-60"
                  >
                    {fixingId === topOpportunity.prompt_id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Zap className="h-3.5 w-3.5" />
                    )}
                    Apply Fix
                  </button>
                  <Link
                    to="/app/aloe/gaps"
                    className="inline-flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-[#ffe5c1]/72 transition-colors hover:border-white/20 hover:text-[#fff3df]"
                  >
                    View gap intelligence <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            )}
          </div>

          <div className="grid gap-3 self-start sm:grid-cols-2 lg:grid-cols-1">
            <ControlPill
              label="Deployment mode"
              value="Autonomous-ready"
              tone={hero.fixes_applied > 0 ? 'active' : 'pending'}
            />
            <ControlPill label="Weekly re-test" value="Active" tone="active" />
            <ControlPill
              label="Edge deployment"
              value={hero.citation_rate >= 15 ? 'Connected' : 'Needs approval'}
              tone={hero.citation_rate >= 15 ? 'active' : 'warning'}
            />
            <ControlPill
              label="System state"
              value={data?.loop_status ?? 'Awaiting first run'}
              tone="pending"
            />
          </div>
        </div>
      </section>

      {/* Run-All job status */}
      {runJob && (
        <div className="mb-6 flex items-center gap-3 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl px-5 py-3">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="text-sm text-emerald-300">
            Pipeline started, run ID{' '}
            <code className="font-mono text-[#f4b860]">{runJob.pipeline_run_id}</code>, Stages:{' '}
            {runJob.stages?.join(' → ')}
          </span>
        </div>
      )}

      {/* Hero metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <MetricCard
          label="AI Visibility Score"
          value={hero.visibility_score}
          unit="/100"
          icon={Activity}
          color="text-[#f4b860]"
          delta={data ? '↑ from last scan' : undefined}
        />
        <MetricCard
          label="Citation Rate"
          value={`${hero.citation_rate}%`}
          icon={CheckCircle2}
          color="text-emerald-400"
        />
        <MetricCard
          label="Missed Prompts"
          value={hero.missed_prompts}
          icon={AlertTriangle}
          color="text-rose-400"
        />
        <MetricCard
          label="Fixes Applied"
          value={hero.fixes_applied}
          icon={Zap}
          color="text-cyan-400"
        />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.45fr_0.95fr]">
        <div className="space-y-6">
          <SectionCard
            title="Visibility Trend"
            eyebrow="Centerpiece"
            action={
              <span className="text-xs text-[#ffe5c1]/38">AI rankings graph replacement</span>
            }
          >
            <ResponsiveContainer width="100%" height={196}>
              <LineChart data={displayTrend} margin={{ top: 4, right: 4, left: -18, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#ffffff08" />
                <XAxis
                  dataKey="date"
                  tick={{ fill: '#ffffff32', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  tick={{ fill: '#ffffff32', fontSize: 10 }}
                  tickLine={false}
                  axisLine={false}
                  domain={[0, 100]}
                />
                <Tooltip
                  contentStyle={{
                    background: '#141414',
                    border: '1px solid #f4b86030',
                    borderRadius: 14,
                    fontSize: 12,
                  }}
                  labelStyle={{ color: '#ffe5c1' }}
                  itemStyle={{ color: '#f4b860' }}
                />
                <Line
                  type="monotone"
                  dataKey="score"
                  stroke="#f4b860"
                  strokeWidth={2.6}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-3">
                <p className="text-[10px] uppercase tracking-[0.2em] text-[#ffe5c1]/35">
                  Current state
                </p>
                <p className="mt-1 text-lg font-semibold text-[#fff3df]">
                  {hero.visibility_score}/100
                </p>
              </div>
              <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-3">
                <p className="text-[10px] uppercase tracking-[0.2em] text-[#ffe5c1]/35">
                  Citation share
                </p>
                <p className="mt-1 text-lg font-semibold text-emerald-300">{hero.citation_rate}%</p>
              </div>
              <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-3">
                <p className="text-[10px] uppercase tracking-[0.2em] text-[#ffe5c1]/35">
                  Fix velocity
                </p>
                <p className="mt-1 text-lg font-semibold text-cyan-300">
                  {hero.fixes_applied} applied
                </p>
              </div>
            </div>
          </SectionCard>

          <SectionCard
            title="Opportunity Feed"
            eyebrow="Most important section"
            action={<span className="text-xs text-[#ffe5c1]/38">Live fix queue</span>}
          >
            {loading ? (
              <div className="flex justify-center py-10 text-sm text-[#ffe5c1]/40">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading opportunities...
              </div>
            ) : (
              <div className="space-y-3">
                {opportunities.slice(0, 5).map((op) => {
                  const gapMeta = ALOE_GAP_META[op.gap_type];
                  const intentStyle =
                    ALOE_INTENT_COLORS[op.intent as keyof typeof ALOE_INTENT_COLORS] ??
                    'text-[#ffe5c1]/60 bg-white/5 border-white/10';
                  return (
                    <div
                      key={op.prompt_id}
                      className="rounded-[20px] border border-[#f4b860]/10 bg-[#111111] p-4 transition-colors hover:border-[#f4b860]/26"
                    >
                      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="mb-2 flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-300">
                              <AlertTriangle className="h-3.5 w-3.5" /> Not cited
                            </span>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-widest ${intentStyle}`}
                            >
                              {op.intent}
                            </span>
                            {gapMeta && (
                              <span className={`text-[10px] font-medium ${gapMeta.color}`}>
                                {gapMeta.icon} {gapMeta.label}
                              </span>
                            )}
                            <ImpactBadge impact={op.impact} />
                          </div>
                          <p className="text-sm font-medium leading-6 text-[#fff3df]">
                            “{op.prompt_text}”
                          </p>
                          <div className="mt-2 text-xs text-[#ffe5c1]/52">
                            {op.competitor_present ? (
                              <p>
                                Competitor cited:{' '}
                                <span className="text-cyan-300">{op.competitor_present}</span>
                              </p>
                            ) : (
                              <p>Competitors: open field</p>
                            )}
                            <p className="mt-1">
                              Fix available:{' '}
                              <span className="text-[#ffe5c1]/78">{op.fix_strategy}</span>
                            </p>
                          </div>
                        </div>
                        <button
                          onClick={() => handleFix(op.prompt_id)}
                          disabled={fixingId === op.prompt_id}
                          className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-[#f4b860]/28 px-3 py-2 text-xs font-semibold text-[#f4b860] transition-colors hover:bg-[#f4b860]/10 disabled:opacity-50"
                        >
                          {fixingId === op.prompt_id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Zap className="h-3.5 w-3.5" />
                          )}
                          Apply Fix
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SectionCard>

          <div className="grid gap-6 xl:grid-cols-2">
            <SectionCard
              title="Prompt Intelligence"
              eyebrow="Aha moment"
              action={
                <Link
                  to="/app/prompt-intelligence"
                  className="text-xs text-[#f4b860] transition-colors hover:text-[#ffe5c1]"
                >
                  Open full view
                </Link>
              }
            >
              <div className="overflow-hidden rounded-2xl border border-white/8">
                <div className="grid grid-cols-[1.6fr_0.8fr_0.6fr_0.6fr] bg-white/[0.03] px-3 py-2 text-[10px] uppercase tracking-[0.22em] text-[#ffe5c1]/35">
                  <span>Prompt</span>
                  <span>Status</span>
                  <span>Position</span>
                  <span>Comp</span>
                </div>
                {promptRows.map((row) => (
                  <div
                    key={row.id}
                    className="grid grid-cols-[1.6fr_0.8fr_0.6fr_0.6fr] items-center border-t border-white/6 px-3 py-3 text-xs text-[#ffe5c1]/68"
                  >
                    <span className="truncate">{row.prompt}</span>
                    <span
                      className={
                        row.status === 'missing'
                          ? 'text-rose-300'
                          : row.status === 'partial'
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                      }
                    >
                      {row.status}
                    </span>
                    <span>{row.position}</span>
                    <span>{row.competitors}</span>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-xs leading-5 text-[#ffe5c1]/50">
                Click through to inspect full AI responses, highlight where you appear, and review
                the suggested AnswerPack.
              </p>
            </SectionCard>

            <SectionCard
              title="Gap Intelligence"
              eyebrow="Secret weapon"
              action={
                <Link
                  to="/app/aloe/gaps"
                  className="text-xs text-[#f4b860] transition-colors hover:text-[#ffe5c1]"
                >
                  Inspect gaps
                </Link>
              }
            >
              <div className="grid gap-3 sm:grid-cols-2">
                {gapBreakdown.map((item) => (
                  <div
                    key={item.key}
                    className="rounded-2xl border border-white/8 bg-white/[0.03] p-3"
                  >
                    <p className="text-[10px] uppercase tracking-[0.2em] text-[#ffe5c1]/35">
                      {item.label}
                    </p>
                    <p className="mt-2 text-2xl font-semibold text-[#fff3df]">{item.count}</p>
                    <p className="mt-1 text-xs text-[#ffe5c1]/48">
                      pages or prompts need remediation
                    </p>
                  </div>
                ))}
              </div>
              <div className="mt-4 rounded-2xl border border-amber-400/16 bg-amber-400/7 p-3">
                <p className="text-[10px] uppercase tracking-[0.22em] text-amber-300/80">
                  Example insight
                </p>
                <p className="mt-2 text-sm text-[#fff3df]">
                  Your page does not provide a direct answer in the first 100 words.
                </p>
                <p className="mt-1 text-xs text-[#ffe5c1]/52">
                  Impact: low extraction probability. Fix: insert a definition block plus summary
                  bullets.
                </p>
              </div>
            </SectionCard>
          </div>
        </div>

        <div className="space-y-6">
          <SectionCard
            title="Auto-Optimization Control Center"
            eyebrow="One-click action"
            action={<RefreshCw className="h-4 w-4 text-[#f4b860]" />}
          >
            <div className="space-y-3">
              <ControlPill label="AnswerPacks" value="On" tone="active" />
              <ControlPill label="Edge deploy" value="On" tone="active" />
              <ControlPill label="Weekly re-test" value="On" tone="active" />
              <ControlPill label="Mode" value="Autonomous" tone="warning" />
            </div>
            <Link
              to="/app/aloe/gaps"
              className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-[#f4b860] transition-colors hover:text-[#ffe5c1]"
            >
              View citation gaps <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </SectionCard>

          <SectionCard
            title="Page-Level View"
            eyebrow="Extractability"
            action={<Eye className="h-4 w-4 text-[#f4b860]" />}
          >
            <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-4">
              <p className="text-3xl font-semibold text-[#fff3df]">{pageAverage}/100</p>
              <p className="mt-1 text-xs text-[#ffe5c1]/48">AI Extractability Score</p>
              <div className="mt-4 space-y-2 text-xs text-[#ffe5c1]/58">
                {ignoredSections !== null ? (
                  <p>Ignored sections detected: {ignoredSections}</p>
                ) : (
                  <p>Ignored sections: pricing tables without context</p>
                )}
                {schemaMissing !== null ? (
                  <p>Pages missing schema: {schemaMissing}</p>
                ) : (
                  <p>Missing structures: FAQ section, structured comparison table</p>
                )}
                <p>Live source: /api/aloe/pages</p>
              </div>
            </div>
            <Link
              to="/app/aloe/pages"
              className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-[#f4b860] transition-colors hover:text-[#ffe5c1]"
            >
              Review page overlays <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </SectionCard>

          <SectionCard
            title="Edge Injection"
            eyebrow="Power users"
            action={<Layers className="h-4 w-4 text-[#f4b860]" />}
          >
            <div className="space-y-3 rounded-2xl border border-white/8 bg-white/[0.03] p-4 text-xs text-[#ffe5c1]/58">
              <p>Injected: Answer Block + FAQ</p>
              <p>Bots targeted: GPTBot, ClaudeBot, PerplexityBot</p>
              <p>Performance uplift: +34% citation increase</p>
            </div>
            <Link
              to="/app/aloe/edge"
              className="mt-4 inline-flex items-center gap-2 text-xs font-semibold text-[#f4b860] transition-colors hover:text-[#ffe5c1]"
            >
              Manage edge deployment <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </SectionCard>

          <SectionCard
            title="Alerts"
            eyebrow="What changed"
            action={<Bell className="h-4 w-4 text-[#f4b860]" />}
          >
            <div className="space-y-3">
              {alerts.map((alert) => {
                const toneClass =
                  alert.tone === 'critical'
                    ? 'border-rose-400/16 bg-rose-400/8 text-rose-200'
                    : alert.tone === 'positive'
                      ? 'border-emerald-400/16 bg-emerald-400/8 text-emerald-200'
                      : 'border-amber-400/16 bg-amber-400/8 text-amber-100';
                return (
                  <Link
                    key={alert.id}
                    to={alert.href}
                    className={`block rounded-2xl border p-3 transition-colors hover:border-[#f4b860]/28 ${toneClass}`}
                  >
                    <p className="text-xs font-semibold uppercase tracking-[0.18em]">
                      {alert.title}
                    </p>
                    <p className="mt-1 text-xs leading-5 opacity-80">{alert.detail}</p>
                  </Link>
                );
              })}
            </div>
          </SectionCard>

          <SectionCard
            title="Seed Prompt Library"
            eyebrow="Research input"
            action={<Target className="h-4 w-4 text-[#f4b860]" />}
          >
            <div className="space-y-2">
              {ALOE_SEED_PROMPTS.slice(0, 5).map((seed) => (
                <div
                  key={seed.id}
                  className="flex items-center gap-2 border-b border-white/5 py-1.5 text-xs text-[#ffe5c1]/60 last:border-0"
                >
                  <BarChart3 className="h-3 w-3 shrink-0 text-[#f4b860]/60" />
                  <span className="truncate">{seed.label}</span>
                  <ChevronRight className="ml-auto h-3 w-3 shrink-0 text-[#ffe5c1]/20" />
                </div>
              ))}
            </div>
          </SectionCard>
        </div>
      </div>
    </AppPageFrame>
  );
}
