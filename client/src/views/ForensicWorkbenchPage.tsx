import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  FileCode2,
  Gauge,
  RefreshCw,
  Search,
  Wrench,
} from 'lucide-react';
import apiFetch from '../utils/api';
import UpgradeWall from '../components/UpgradeWall';
import { useAuthStore } from '../stores/authStore';
import { meetsMinimumTier, uiTierFromCanonical } from '../../../shared/types';

type ConsensusFixItem = {
  key: string;
  title: string;
  recommended_change: string;
  file_path: string | null;
  snippet: string | null;
  agreement_count: number;
  consensus_level: 'high' | 'medium' | 'emerging';
  validators: string[];
  source_job_ids: string[];
};

type CrawlProof = {
  audit_id: string | null;
  url: string | null;
  analyzed_at: string | null;
  what_bot_saw: {
    page_title: string | null;
    robots: string | null;
    canonical: string | null;
    word_count: number | null;
    screenshot_url: string | null;
    html_excerpt: string | null;
  };
  blockers: string[];
};

type ModelSignal = {
  model: string;
  total_probes: number;
  cited_probes: number;
  citation_rate: number;
};

type InferenceVsTraining = {
  perplexity_inference_rate: number;
  gemini_training_rate: number;
  delta: number;
  explanation: string;
  model_breakdown: ModelSignal[];
};

type GscToAio = {
  property_id: string | null;
  impressions_30d: number;
  clicks_30d: number;
  ai_citation_rate_30d: number;
  citation_events_30d: number;
  disconnected: boolean;
  lost_visibility_estimate: number;
  note: string;
};

type Monitoring = {
  status: 'active' | 'degraded';
  audits_last_24h: number;
  fix_jobs_open: number;
  fixes_completed_24h: number;
  citation_probes_24h: number;
  next_expected_check_minutes: number;
  recent_events: Array<{
    type: 'audit' | 'fix';
    label: string;
    occurred_at: string;
    status: string;
  }>;
};

type WorkbenchData = {
  generated_at: string;
  focus_domain: string | null;
  consensus_fixpack: ConsensusFixItem[];
  crawl_proof: CrawlProof;
  inference_vs_training: InferenceVsTraining;
  gsc_to_aio: GscToAio;
  monitoring_24x7: Monitoring;
};

function Pill({
  text,
  tone = 'neutral',
}: {
  text: string;
  tone?: 'neutral' | 'ok' | 'warn' | 'accent';
}) {
  const toneClass =
    tone === 'ok'
      ? 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10'
      : tone === 'warn'
        ? 'text-amber-300 border-amber-500/30 bg-amber-500/10'
        : tone === 'accent'
          ? 'text-blue-300 border-blue-500/30 bg-blue-500/10'
          : 'text-slate-300 border-slate-700 bg-slate-800/50';

  return (
    <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs ${toneClass}`}>
      {text}
    </span>
  );
}

function scoreToTone(value: number): 'ok' | 'warn' | 'accent' {
  if (value >= 70) return 'ok';
  if (value >= 35) return 'accent';
  return 'warn';
}

export default function ForensicWorkbenchPage() {
  const user = useAuthStore((s) => s.user);
  const rawTier = (user as any)?.tier ?? 'observer';
  const tier = uiTierFromCanonical(rawTier as any);
  const hasAccess = meetsMinimumTier(rawTier as any, 'alignment');

  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<WorkbenchData | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const query = new URLSearchParams();
      if (url.trim()) query.set('url', url.trim());
      query.set('days', '30');
      const res = await apiFetch(`/api/workbench/overview?${query.toString()}`);
      const body = await res.json();
      if (!body?.success) throw new Error(body?.error || 'Failed to load forensic workbench data');
      setData(body.data as WorkbenchData);
    } catch (err: any) {
      setError(err?.message || 'Failed to load forensic workbench data');
    } finally {
      setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    if (!hasAccess) {
      setLoading(false);
      return;
    }
    void loadData();
  }, [hasAccess, loadData]);

  const disconnectSeverity = useMemo(() => {
    if (!data) return 'neutral';
    if (data.gsc_to_aio.disconnected) return 'warn';
    if (data.gsc_to_aio.ai_citation_rate_30d > 20) return 'ok';
    return 'accent';
  }, [data]);

  if (!hasAccess) {
    return (
      <UpgradeWall
        feature="Forensic Workbench"
        description="Compile forensic proof and self-healing fixpacks with model-consensus validation, crawl-phase evidence, and GSC-to-AIO attribution gaps."
        requiredTier="alignment"
        currentTier={tier}
      />
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 space-y-6">
      <section className="rounded-3xl border border-slate-800 bg-[radial-gradient(120%_120%_at_50%_0%,rgba(59,130,246,0.20),rgba(2,6,23,0.96))] p-6 sm:p-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-[11px] uppercase tracking-[0.2em] text-blue-300">
              Forensic Workbench
            </p>
            <h1 className="mt-2 text-2xl sm:text-3xl font-black text-white">
              Compiler + 24/7 Monitoring Service
            </h1>
            <p className="mt-2 max-w-3xl text-sm text-slate-300">
              Competitors report what happened. This workbench compiles why it happened and emits
              code-level fixes. Each panel is evidence-tied to crawl data, model behavior, fix
              history, or GSC snapshots.
            </p>
            {data?.focus_domain && (
              <p className="mt-2 text-xs text-slate-400">Focused domain: {data.focus_domain}</p>
            )}
          </div>
          <div className="flex items-center gap-2">
            <div className="rounded-xl border border-slate-700 bg-slate-900/60 px-3 py-2 text-xs text-slate-300 flex items-center gap-2">
              <Search className="h-3.5 w-3.5" />
              <input
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="Filter by URL/domain"
                className="bg-transparent outline-none placeholder:text-slate-500 w-44"
              />
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-2 rounded-lg border border-blue-500/40 bg-blue-500/10 px-3 py-2 text-xs text-blue-200 hover:bg-blue-500/20"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </div>
      </section>

      {error && (
        <section className="rounded-xl border border-red-500/25 bg-red-500/10 p-4 text-sm text-red-200">
          {error}
        </section>
      )}

      {loading ? (
        <section className="rounded-xl border border-slate-800 bg-slate-900/40 p-10 text-center text-slate-400">
          Compiling forensic evidence...
        </section>
      ) : data ? (
        <>
          <section className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <article className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
              <div className="text-xs text-slate-400 uppercase tracking-wider">24h Audits</div>
              <div className="mt-1 text-2xl font-bold text-white tabular-nums">
                {data.monitoring_24x7.audits_last_24h}
              </div>
            </article>
            <article className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
              <div className="text-xs text-slate-400 uppercase tracking-wider">
                Citation Probes (24h)
              </div>
              <div className="mt-1 text-2xl font-bold text-white tabular-nums">
                {data.monitoring_24x7.citation_probes_24h}
              </div>
            </article>
            <article className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
              <div className="text-xs text-slate-400 uppercase tracking-wider">Fix Jobs Open</div>
              <div className="mt-1 text-2xl font-bold text-white tabular-nums">
                {data.monitoring_24x7.fix_jobs_open}
              </div>
            </article>
            <article className="rounded-xl border border-slate-800 bg-slate-900/40 p-4">
              <div className="text-xs text-slate-400 uppercase tracking-wider">
                Monitoring State
              </div>
              <div className="mt-2">
                <Pill
                  text={data.monitoring_24x7.status === 'active' ? 'Active' : 'Degraded'}
                  tone={data.monitoring_24x7.status === 'active' ? 'ok' : 'warn'}
                />
              </div>
              <div className="mt-2 text-xs text-slate-500">
                Next check in ~{data.monitoring_24x7.next_expected_check_minutes}m
              </div>
            </article>
          </section>

          <section className="grid gap-6 xl:grid-cols-2">
            <motion.article
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-lg font-bold text-white flex items-center gap-2">
                  <Wrench className="h-4 w-4 text-blue-300" />
                  Model-Consensus Fixpack
                </h2>
                <Pill text="Compiler Mode" tone="accent" />
              </div>
              <p className="mt-2 text-sm text-slate-400">
                Recommendations grouped by recurrent agreement across completed fixpacks. Higher
                agreement means stronger remediation defensibility.
              </p>

              <div className="mt-4 space-y-3">
                {data.consensus_fixpack.length === 0 ? (
                  <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3 text-xs text-slate-400">
                    No fixpack consensus yet. Run a score-fix cycle to compile agreement-backed
                    remediations.
                  </div>
                ) : (
                  data.consensus_fixpack.map((item) => (
                    <div
                      key={item.key}
                      className="rounded-lg border border-slate-700 bg-slate-800/40 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-white">{item.title}</p>
                        <div className="flex items-center gap-2">
                          <Pill
                            text={`${item.agreement_count} agreements`}
                            tone={
                              item.consensus_level === 'high'
                                ? 'ok'
                                : item.consensus_level === 'medium'
                                  ? 'accent'
                                  : 'neutral'
                            }
                          />
                          <Pill
                            text={item.consensus_level}
                            tone={item.consensus_level === 'high' ? 'ok' : 'accent'}
                          />
                        </div>
                      </div>
                      <p className="mt-2 text-xs text-slate-300">{item.recommended_change}</p>
                      {item.file_path && (
                        <p className="mt-1 text-[11px] text-slate-500">Target: {item.file_path}</p>
                      )}
                      {item.snippet && (
                        <pre className="mt-2 overflow-x-auto rounded-md border border-slate-700 bg-slate-950 p-2 text-[11px] text-slate-300">
                          {item.snippet}
                        </pre>
                      )}
                      {item.validators?.length > 0 && (
                        <p className="mt-2 text-[11px] text-slate-500">
                          Validated by: {item.validators.join(', ')}
                        </p>
                      )}
                    </div>
                  ))
                )}
              </div>
            </motion.article>

            <motion.article
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5"
            >
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Bot className="h-4 w-4 text-blue-300" />
                Crawl-Proof Diagnostic
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                This is fetch-phase evidence from the latest audit payload: what the crawler saw,
                not what your browser reconstructed.
              </p>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">Title</div>
                  <div className="mt-1 text-sm text-white">
                    {data.crawl_proof.what_bot_saw.page_title || 'Unavailable'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">
                    Word Count
                  </div>
                  <div className="mt-1 text-sm text-white tabular-nums">
                    {data.crawl_proof.what_bot_saw.word_count ?? 0}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">Robots</div>
                  <div className="mt-1 text-xs text-slate-300 break-words">
                    {data.crawl_proof.what_bot_saw.robots || 'Unavailable'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">
                    Canonical
                  </div>
                  <div className="mt-1 text-xs text-slate-300 break-words">
                    {data.crawl_proof.what_bot_saw.canonical || 'Unavailable'}
                  </div>
                </div>
              </div>

              {data.crawl_proof.what_bot_saw.screenshot_url ? (
                <a
                  href={data.crawl_proof.what_bot_saw.screenshot_url}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 inline-flex items-center gap-2 rounded-lg border border-blue-500/35 bg-blue-500/10 px-3 py-2 text-xs text-blue-200 hover:bg-blue-500/20"
                >
                  <FileCode2 className="h-3.5 w-3.5" />
                  Open fetch screenshot evidence
                </a>
              ) : (
                <div className="mt-3 text-xs text-slate-500">
                  No screenshot captured in current payload.
                </div>
              )}

              {data.crawl_proof.what_bot_saw.html_excerpt && (
                <pre className="mt-3 overflow-x-auto rounded-md border border-slate-700 bg-slate-950 p-2 text-[11px] text-slate-300">
                  {data.crawl_proof.what_bot_saw.html_excerpt}
                </pre>
              )}

              <div className="mt-3 space-y-2">
                {data.crawl_proof.blockers.map((blocker, idx) => (
                  <div key={idx} className="flex items-start gap-2 text-xs text-amber-300">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5" />
                    <span>{blocker}</span>
                  </div>
                ))}
              </div>
            </motion.article>
          </section>

          <section className="grid gap-6 xl:grid-cols-2">
            <motion.article
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5"
            >
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Gauge className="h-4 w-4 text-blue-300" />
                Inference vs Training Clarity
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                Perplexity signal approximates inference-time extraction pressure; Gemini signal
                approximates training-prior authority pressure.
              </p>

              <div className="mt-4 grid grid-cols-3 gap-3">
                <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">
                    Perplexity
                  </div>
                  <div className="mt-1 text-xl font-bold text-white tabular-nums">
                    {data.inference_vs_training.perplexity_inference_rate}%
                  </div>
                </div>
                <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">Gemini</div>
                  <div className="mt-1 text-xl font-bold text-white tabular-nums">
                    {data.inference_vs_training.gemini_training_rate}%
                  </div>
                </div>
                <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">Delta</div>
                  <div className="mt-1 text-xl font-bold text-white tabular-nums">
                    {data.inference_vs_training.delta}%
                  </div>
                </div>
              </div>

              <p className="mt-3 text-xs text-slate-300">
                {data.inference_vs_training.explanation}
              </p>

              <div className="mt-3 space-y-2">
                {data.inference_vs_training.model_breakdown.map((row) => (
                  <div
                    key={row.model}
                    className="flex items-center justify-between rounded-md border border-slate-700 bg-slate-900/70 px-2.5 py-2 text-xs"
                  >
                    <span className="text-slate-300">{row.model}</span>
                    <span className="text-white tabular-nums">
                      {row.citation_rate}% ({row.cited_probes}/{row.total_probes})
                    </span>
                  </div>
                ))}
              </div>
            </motion.article>

            <motion.article
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5"
            >
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <Search className="h-4 w-4 text-blue-300" />
                GSC-to-AIO Attribution
              </h2>
              <p className="mt-2 text-sm text-slate-400">
                Identify the traffic-vs-citation disconnect: high Search Console demand with low AI
                citation penetration.
              </p>

              <div className="mt-4 grid grid-cols-2 gap-3">
                <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">
                    Impressions (30d)
                  </div>
                  <div className="mt-1 text-xl font-bold text-white tabular-nums">
                    {data.gsc_to_aio.impressions_30d}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">
                    Clicks (30d)
                  </div>
                  <div className="mt-1 text-xl font-bold text-white tabular-nums">
                    {data.gsc_to_aio.clicks_30d}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">
                    AI Citation Rate
                  </div>
                  <div className="mt-1 text-xl font-bold text-white tabular-nums">
                    {data.gsc_to_aio.ai_citation_rate_30d}%
                  </div>
                </div>
                <div className="rounded-lg border border-slate-700 bg-slate-800/40 p-3">
                  <div className="text-[11px] uppercase tracking-wider text-slate-500">
                    Lost Visibility Estimate
                  </div>
                  <div className="mt-1 text-xl font-bold text-white tabular-nums">
                    {data.gsc_to_aio.lost_visibility_estimate}
                  </div>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-2">
                <Pill
                  text={data.gsc_to_aio.disconnected ? 'Disconnect detected' : 'Connected'}
                  tone={disconnectSeverity as 'warn' | 'ok' | 'accent'}
                />
                {data.gsc_to_aio.property_id && (
                  <Pill text={`Property: ${data.gsc_to_aio.property_id.slice(0, 8)}...`} />
                )}
              </div>

              <p className="mt-3 text-xs text-slate-300">{data.gsc_to_aio.note}</p>
              {data.gsc_to_aio.disconnected && (
                <div className="mt-3 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200 flex gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  <span>
                    Revenue-risk signal: organic demand is present but answer-engine capture is
                    missing. Prioritize extractive answer blocks and entity schema repair.
                  </span>
                </div>
              )}
            </motion.article>
          </section>

          <section className="rounded-2xl border border-slate-800 bg-slate-900/40 p-5">
            <h2 className="text-lg font-bold text-white flex items-center gap-2">
              <Activity className="h-4 w-4 text-blue-300" />
              24/7 Monitoring Timeline
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Recent audit and remediation events from worker and pipeline activity.
            </p>

            <div className="mt-4 space-y-2">
              {data.monitoring_24x7.recent_events.length === 0 ? (
                <div className="rounded-md border border-slate-700 bg-slate-800/40 p-3 text-xs text-slate-400">
                  No timeline events yet. Start with a scan and enable fix cycles.
                </div>
              ) : (
                data.monitoring_24x7.recent_events.map((event, idx) => (
                  <div
                    key={`${event.type}-${idx}`}
                    className="flex items-center justify-between rounded-md border border-slate-700 bg-slate-900/70 px-3 py-2"
                  >
                    <div className="flex items-center gap-2">
                      {event.type === 'fix' ? (
                        <Wrench className="h-3.5 w-3.5 text-blue-300" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" />
                      )}
                      <span className="text-xs text-slate-300">{event.label}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {new Date(event.occurred_at).toLocaleString()} · {event.status}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
