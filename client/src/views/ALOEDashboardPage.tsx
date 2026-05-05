import React, { useState, useEffect } from 'react';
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
  Clock,
  Loader2,
  ChevronRight,
} from 'lucide-react';
import AppPageFrame from '../components/AppPageFrame';
import { apiFetch } from '../utils/api';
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

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiFetch('/api/aloe/dashboard')
      .then((r) => r.json())
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load ALOE data.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleRunAll = async () => {
    setRunning(true);
    setRunJob(null);
    try {
      const r = await apiFetch('/api/aloe/autofix/run-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 'safe' }),
      });
      const job: RunAllJob = await r.json();
      setRunJob(job);
    } catch {
      // swallow — user sees button return to idle
    } finally {
      setRunning(false);
    }
  };

  const handleFix = async (promptId: string) => {
    setFixingId(promptId);
    try {
      await apiFetch(`/api/aloe/autofix/${promptId}`, { method: 'POST' });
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

  return (
    <AppPageFrame
      icon={Zap}
      title="ALOE — Answer Layer Engine"
      subtitle="Closed-loop AI visibility: discover → test → detect gaps → generate → deploy → re-test → learn"
      maxWidthClass="max-w-7xl"
      actions={
        <button
          onClick={handleRunAll}
          disabled={running}
          className="flex items-center gap-2 bg-[#f4b860] text-[#0f0f0f] text-sm font-bold px-5 py-2.5 rounded-2xl hover:bg-[#ffe5c1] transition-colors disabled:opacity-60"
        >
          {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
          {running ? 'Running Pipeline…' : 'Auto-Fix My Visibility'}
        </button>
      }
    >
      {/* Run-All job status */}
      {runJob && (
        <div className="mb-6 flex items-center gap-3 bg-emerald-500/10 border border-emerald-500/20 rounded-2xl px-5 py-3">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span className="text-sm text-emerald-300">
            Pipeline started — run ID{' '}
            <code className="font-mono text-[#f4b860]">{runJob.pipeline_run_id}</code> — Stages:{' '}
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

      {/* Main 2-col layout */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* Trend + seed prompts (left 2/3) */}
        <div className="xl:col-span-2 flex flex-col gap-6">
          {/* 30-day trend */}
          {trend.length > 0 && (
            <div className="bg-[#0f0f0f] border border-[#f4b860]/15 rounded-[20px] p-5">
              <div className="flex items-center gap-2 mb-4">
                <TrendingUp className="w-4 h-4 text-[#f4b860]" />
                <span className="text-sm font-semibold text-[#ffe5c1]">
                  30-Day Visibility Trend
                </span>
              </div>
              <ResponsiveContainer width="100%" height={160}>
                <LineChart data={trend} margin={{ top: 4, right: 4, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#ffffff08" />
                  <XAxis
                    dataKey="date"
                    tick={{ fill: '#ffffff30', fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    tick={{ fill: '#ffffff30', fontSize: 10 }}
                    tickLine={false}
                    axisLine={false}
                    domain={[0, 100]}
                  />
                  <Tooltip
                    contentStyle={{
                      background: '#1a1a1a',
                      border: '1px solid #f4b86030',
                      borderRadius: 12,
                      fontSize: 12,
                    }}
                    labelStyle={{ color: '#ffe5c1' }}
                    itemStyle={{ color: '#f4b860' }}
                  />
                  <Line
                    type="monotone"
                    dataKey="score"
                    stroke="#f4b860"
                    strokeWidth={2}
                    dot={false}
                  />
                </LineChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Opportunity Feed */}
          <div className="bg-[#0f0f0f] border border-[#f4b860]/15 rounded-[20px] p-5">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Brain className="w-4 h-4 text-[#f4b860]" />
                <span className="text-sm font-semibold text-[#ffe5c1]">Opportunity Feed</span>
              </div>
              <span className="text-xs text-[#ffe5c1]/40">Live gap queue</span>
            </div>
            {loading ? (
              <div className="flex items-center gap-2 text-sm text-[#ffe5c1]/40 py-8 justify-center">
                <Loader2 className="w-4 h-4 animate-spin" /> Loading opportunities…
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                {opportunities.slice(0, 5).map((op) => {
                  const gapMeta = ALOE_GAP_META[op.gap_type];
                  const intentStyle =
                    ALOE_INTENT_COLORS[op.intent as keyof typeof ALOE_INTENT_COLORS] ??
                    'text-[#ffe5c1]/60 bg-white/5 border-white/10';
                  return (
                    <div
                      key={op.prompt_id}
                      className="flex items-start gap-3 bg-[#161616] border border-[#f4b860]/08 rounded-[16px] p-4 hover:border-[#f4b860]/25 transition-colors"
                    >
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 mb-1.5">
                          <span
                            className={`text-[10px] px-2 py-0.5 rounded-full border font-semibold uppercase tracking-widest ${intentStyle}`}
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
                        <p className="text-xs text-[#ffe5c1]/70 leading-relaxed line-clamp-2 mb-1">
                          {op.prompt_text}
                        </p>
                        {op.competitor_present && (
                          <p className="text-[10px] text-cyan-400/60">
                            Competitor cited: {op.competitor_present}
                          </p>
                        )}
                        <p className="text-[10px] text-[#ffe5c1]/40 mt-1 italic line-clamp-1">
                          {op.fix_strategy}
                        </p>
                      </div>
                      <button
                        onClick={() => handleFix(op.prompt_id)}
                        disabled={fixingId === op.prompt_id}
                        className="shrink-0 text-xs text-[#f4b860] border border-[#f4b860]/30 px-3 py-1.5 rounded-xl hover:bg-[#f4b860]/10 transition-colors disabled:opacity-50 flex items-center gap-1"
                      >
                        {fixingId === op.prompt_id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Zap className="w-3 h-3" />
                        )}
                        Fix
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right sidebar */}
        <div className="flex flex-col gap-6">
          {/* Loop status */}
          <div className="bg-[#0f0f0f] border border-[#f4b860]/15 rounded-[20px] p-5">
            <div className="flex items-center gap-2 mb-3">
              <RefreshCw className="w-4 h-4 text-[#f4b860]" />
              <span className="text-sm font-semibold text-[#ffe5c1]">Loop Status</span>
            </div>
            <div className="text-xs text-[#ffe5c1]/50">
              {data?.loop_status ?? 'Awaiting first pipeline run.'}
            </div>
          </div>

          {/* Seed prompts library */}
          <div className="bg-[#0f0f0f] border border-[#f4b860]/15 rounded-[20px] p-5">
            <div className="flex items-center gap-2 mb-3">
              <Target className="w-4 h-4 text-[#f4b860]" />
              <span className="text-sm font-semibold text-[#ffe5c1]">Seed Prompts</span>
              <span className="text-[10px] text-[#ffe5c1]/30">7 Claude Prompts</span>
            </div>
            <div className="flex flex-col gap-2">
              {ALOE_SEED_PROMPTS.map((seed) => (
                <div
                  key={seed.id}
                  className="flex items-center gap-2 py-1.5 border-b border-white/05 last:border-0"
                >
                  <BarChart3 className="w-3 h-3 text-[#f4b860]/60 shrink-0" />
                  <span className="text-xs text-[#ffe5c1]/60 truncate">{seed.label}</span>
                  <ChevronRight className="w-3 h-3 text-[#ffe5c1]/20 ml-auto shrink-0" />
                </div>
              ))}
            </div>
          </div>

          {/* Quick links */}
          <div className="bg-[#0f0f0f] border border-[#f4b860]/15 rounded-[20px] p-5">
            <div className="flex flex-col gap-2">
              {[
                { label: 'Gap Intelligence', href: '/app/aloe/gaps', icon: Brain },
                { label: 'Auto-Optimize', href: '/app/aloe/auto-optimize', icon: Zap },
                { label: 'Page-Level View', href: '/app/aloe/pages', icon: BarChart3 },
                { label: 'Edge Injection', href: '/app/aloe/edge', icon: Activity },
              ].map(({ label, href, icon: Icon }) => (
                <Link
                  key={href}
                  to={href}
                  className="flex items-center gap-2 text-xs text-[#ffe5c1]/60 hover:text-[#f4b860] transition-colors py-1"
                >
                  <Icon className="w-3.5 h-3.5" /> {label}
                  <ArrowRight className="w-3 h-3 ml-auto" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      </div>
    </AppPageFrame>
  );
}
