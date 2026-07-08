/**
 * Sonar Benchmark Page
 *
 * Public-facing industry citation velocity benchmark library.
 * No auth required, this is an evidence-surface, not a tool.
 * Answers: "Who does AI trust right now, by industry?"
 */
import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import apiFetch from '../utils/api.js';

/* ── Types ─────────────────────────────────────────────────────────────── */
type IndustrySegment =
  | 'fintech'
  | 'healthcare'
  | 'saas_b2b'
  | 'ecommerce'
  | 'media_publishing'
  | 'legal'
  | 'education'
  | 'government'
  | 'cybersecurity'
  | 'ai_ml'
  | 'other';

interface IndustrySummary {
  segment: IndustrySegment;
  label: string;
  domain_count: number;
  avg_citation_rate: number;
  top_domain: string | null;
  top_domain_citation_rate: number;
  total_probes: number;
}

interface DomainCitationVelocity {
  domain: string;
  industry: IndustrySegment;
  citation_hits: number;
  total_probes: number;
  citation_rate: number;
  last_probed_at: string | null;
  avg_visibility_score: number;
  velocity_per_day: number;
}

interface SonarBenchmarkReport {
  generated_at: string;
  total_domains: number;
  total_probes: number;
  industry_summaries: IndustrySummary[];
  top_cited_domains: DomainCitationVelocity[];
}

interface QueryPattern {
  query: string;
  hit_count: number;
  miss_count: number;
  top_cited_domain: string | null;
}

/* ── Helpers ─────────────────────────────────────────────────────────────── */
const INDUSTRY_ICONS: Record<string, string> = {
  fintech: '💳',
  healthcare: '🏥',
  saas_b2b: '🖥️',
  ecommerce: '🛒',
  media_publishing: '📰',
  legal: '⚖️',
  education: '🎓',
  government: '🏛️',
  cybersecurity: '🔐',
  ai_ml: '🤖',
  other: '🌐',
};

const WILSON_Z_95 = 1.96;

function getConfidenceWeightedRate(rate: number, totalProbes: number) {
  if (!Number.isFinite(rate) || !Number.isFinite(totalProbes) || totalProbes <= 0) return 0;

  const p = Math.max(0, Math.min(1, rate / 100));
  const n = totalProbes;
  const z2 = WILSON_Z_95 ** 2;
  const denominator = 1 + z2 / n;
  const center = p + z2 / (2 * n);
  const margin = WILSON_Z_95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  const lowerBound = (center - margin) / denominator;

  return Math.round(Math.max(0, lowerBound) * 10000) / 100;
}

function getProbeConfidence(totalProbes: number) {
  if (totalProbes >= 25) {
    return {
      label: 'High confidence',
      tone: 'text-emerald-400',
    };
  }
  if (totalProbes >= 10) {
    return {
      label: 'Building confidence',
      tone: 'text-blue-300',
    };
  }
  return {
    label: 'Low confidence',
    tone: 'text-amber-300',
  };
}

function CitationRateBar({ rate }: { rate: number }) {
  const color =
    rate >= 70
      ? 'bg-emerald-500'
      : rate >= 40
        ? 'bg-blue-500'
        : rate >= 20
          ? 'bg-amber-500'
          : 'bg-slate-600';
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full ${color}`}
          style={{ width: `${Math.min(100, rate)}%` }}
        />
      </div>
      <span className="text-xs tabular-nums text-slate-400 w-9 text-right">{rate}%</span>
    </div>
  );
}

function TrendBadge({ weightedRate, totalProbes }: { weightedRate: number; totalProbes: number }) {
  if (totalProbes < 10)
    return (
      <span className="text-xs text-amber-300 bg-amber-400/10 px-2 py-0.5 rounded-full">
        Early Signal
      </span>
    );
  if (weightedRate >= 70)
    return (
      <span className="text-xs text-emerald-400 bg-emerald-400/10 px-2 py-0.5 rounded-full">
        High Authority
      </span>
    );
  if (weightedRate >= 40)
    return (
      <span className="text-xs text-blue-400 bg-blue-400/10 px-2 py-0.5 rounded-full">
        Established
      </span>
    );
  if (weightedRate >= 20)
    return (
      <span className="text-xs text-amber-400 bg-amber-400/10 px-2 py-0.5 rounded-full">
        Emerging
      </span>
    );
  return (
    <span className="text-xs text-slate-500 bg-slate-800 px-2 py-0.5 rounded-full">Low Signal</span>
  );
}

/* ── Page ───────────────────────────────────────────────────────────────── */
export default function SonarBenchmarkPage() {
  const [report, setReport] = useState<SonarBenchmarkReport | null>(null);
  const [queryPatterns, setQueryPatterns] = useState<QueryPattern[]>([]);
  const [selectedIndustry, setSelectedIndustry] = useState<IndustrySegment | 'all'>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<'industries' | 'domains' | 'queries'>('industries');
  const [domainSearch, setDomainSearch] = useState('');

  useEffect(() => {
    Promise.all([apiFetch('/api/sonar/benchmark'), apiFetch('/api/sonar/queries')])
      .then(async ([benchRes, queriesRes]) => {
        const benchJson = await benchRes.json().catch(() => ({}) as any);
        const queriesJson = await queriesRes.json().catch(() => ({}) as any);

        if (!benchRes.ok || benchJson?.ok === false) {
          throw new Error(benchJson?.error || 'Failed to load benchmark report.');
        }
        if (!queriesRes.ok || queriesJson?.ok === false) {
          throw new Error(queriesJson?.error || 'Failed to load query patterns.');
        }

        setReport(benchJson?.data ?? null);
        setQueryPatterns(Array.isArray(queriesJson?.data) ? queriesJson.data : []);
      })
      .catch((e: any) => setError(e?.message ?? 'Failed to load benchmark.'))
      .finally(() => setLoading(false));
  }, []);

  const refreshForIndustry = (seg: IndustrySegment | 'all') => {
    setSelectedIndustry(seg);
  };

  const visibleDomains: DomainCitationVelocity[] = report
    ? report.top_cited_domains
        .filter((d) => selectedIndustry === 'all' || d.industry === selectedIndustry)
        .filter((d) => !domainSearch || d.domain.toLowerCase().includes(domainSearch.toLowerCase()))
        .slice(0, 100)
    : [];

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* ── Hero ── */}
      <div className="border-b border-slate-800 bg-gradient-to-b from-slate-900 to-slate-950 px-8 py-12">
        <div className="max-w-4xl mx-auto text-center">
          <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }}>
            <div className="inline-flex items-center gap-2 text-xs font-mono text-blue-400 uppercase tracking-widest mb-4 border border-blue-400/20 bg-blue-400/5 px-3 py-1.5 rounded-full">
              <span className="w-1.5 h-1.5 bg-blue-400 rounded-full animate-pulse" />
              Live Benchmark Data
            </div>
            <h1 className="text-4xl font-bold text-white mb-3">Sonar Benchmark Library</h1>
            <p className="text-slate-400 text-lg max-w-2xl mx-auto">
              Real-time citation velocity index across industries. Who AI systems actually cite,
              measured from direct LLM probe data, not guesses.
            </p>
          </motion.div>

          {report && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.2 }}
              className="mt-8 flex justify-center gap-12"
            >
              <div>
                <div className="text-3xl font-bold text-white">
                  {report.total_domains.toLocaleString()}
                </div>
                <div className="text-sm text-slate-500">Domains Tracked</div>
              </div>
              <div>
                <div className="text-3xl font-bold text-emerald-400">
                  {report.total_probes.toLocaleString()}
                </div>
                <div className="text-sm text-slate-500">LLM Probes</div>
              </div>
              <div>
                <div className="text-3xl font-bold text-blue-400">
                  {report.industry_summaries.length}
                </div>
                <div className="text-sm text-slate-500">Industries Mapped</div>
              </div>
            </motion.div>
          )}
        </div>
      </div>

      <div className="max-w-6xl mx-auto px-8 py-8">
        {loading ? (
          <div className="flex justify-center py-20">
            <div className="w-8 h-8 border-2 border-blue-500/40 border-t-blue-500 rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-6 text-red-400 text-sm">
            {error}
          </div>
        ) : !report ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-8 text-center">
            <div className="text-sm text-slate-400 mb-2">No benchmark data available yet.</div>
            <div className="text-xs text-slate-600">
              The Sonar ledger has not produced enough public probe records to render this surface.
            </div>
          </div>
        ) : (
          <>
            {/* ── Tab nav ── */}
            <div className="flex gap-1 mb-8 border-b border-slate-800 pb-0">
              {(['industries', 'domains', 'queries'] as const).map((v) => (
                <button
                  key={v}
                  onClick={() => setView(v)}
                  className={`px-5 py-2.5 text-sm capitalize transition-colors border-b-2 -mb-px ${
                    view === v
                      ? 'border-blue-500 text-blue-400'
                      : 'border-transparent text-slate-500 hover:text-slate-300'
                  }`}
                >
                  {v === 'queries' ? 'Top Queries' : v.charAt(0).toUpperCase() + v.slice(1)}
                </button>
              ))}
            </div>

            {/* ── Industries view ── */}
            {view === 'industries' && report && (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {report.industry_summaries.map((ind, idx) => {
                  const weightedRate = getConfidenceWeightedRate(
                    ind.avg_citation_rate,
                    ind.total_probes
                  );
                  const probeConfidence = getProbeConfidence(ind.total_probes);

                  return (
                    <motion.button
                      key={ind.segment}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: idx * 0.04 }}
                      onClick={() => {
                        setSelectedIndustry(ind.segment);
                        setView('domains');
                      }}
                      className="rounded-xl border border-slate-800 bg-slate-900/50 p-5 text-left hover:border-slate-700 hover:bg-slate-900 transition-all group"
                    >
                      <div className="flex items-start justify-between mb-3">
                        <div className="flex items-center gap-2">
                          <span className="text-2xl">{INDUSTRY_ICONS[ind.segment] ?? '🌐'}</span>
                          <div>
                            <div className="text-sm font-medium text-white">{ind.label}</div>
                            <div className="text-xs text-slate-500">
                              {ind.domain_count} domains · {ind.total_probes.toLocaleString()}{' '}
                              probes
                            </div>
                          </div>
                        </div>
                        <TrendBadge weightedRate={weightedRate} totalProbes={ind.total_probes} />
                      </div>
                      <CitationRateBar rate={ind.avg_citation_rate} />
                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                        <span>
                          Weighted authority <span className="text-slate-300">{weightedRate}%</span>
                        </span>
                        <span className={probeConfidence.tone}>{probeConfidence.label}</span>
                      </div>
                      {ind.top_domain && (
                        <div className="mt-3 text-xs text-slate-500">
                          Top: <span className="text-slate-300 font-mono">{ind.top_domain}</span>
                          <span className="ml-1 text-emerald-400">
                            ({ind.top_domain_citation_rate}%)
                          </span>
                        </div>
                      )}
                    </motion.button>
                  );
                })}
              </div>
            )}

            {/* ── Domains view ── */}
            {view === 'domains' && (
              <div>
                {/* Filter bar */}
                <div className="flex flex-wrap gap-3 mb-6">
                  <button
                    onClick={() => refreshForIndustry('all')}
                    className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                      selectedIndustry === 'all'
                        ? 'border-blue-500 bg-blue-500/10 text-blue-400'
                        : 'border-slate-800 text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    All
                  </button>
                  {report?.industry_summaries.map((ind) => (
                    <button
                      key={ind.segment}
                      onClick={() => refreshForIndustry(ind.segment)}
                      className={`text-xs px-3 py-1.5 rounded-full border transition-colors ${
                        selectedIndustry === ind.segment
                          ? 'border-blue-500 bg-blue-500/10 text-blue-400'
                          : 'border-slate-800 text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      {INDUSTRY_ICONS[ind.segment]} {ind.label}
                    </button>
                  ))}
                  <input
                    type="text"
                    placeholder="Search domain…"
                    value={domainSearch}
                    onChange={(e) => setDomainSearch(e.target.value)}
                    className="ml-auto text-xs bg-slate-900 border border-slate-800 rounded-lg px-3 py-1.5 text-slate-300 placeholder:text-slate-600 focus:outline-none focus:border-blue-500/50 w-48"
                  />
                </div>

                {visibleDomains.length === 0 ? (
                  <div className="text-center py-16 text-slate-500 text-sm">
                    No domains match current filter.
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="grid grid-cols-12 gap-4 px-4 py-2 text-xs text-slate-600 font-mono uppercase tracking-wider">
                      <div className="col-span-4">Domain</div>
                      <div className="col-span-2">Industry</div>
                      <div className="col-span-3">Citation Rate</div>
                      <div className="col-span-1 text-right">Probes</div>
                      <div className="col-span-2 text-right">Velocity/day</div>
                    </div>
                    {visibleDomains.map((d, idx) => (
                      <motion.div
                        key={d.domain}
                        initial={{ opacity: 0, x: -4 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: idx * 0.015 }}
                        className="grid grid-cols-12 gap-4 items-center px-4 py-3 rounded-lg bg-slate-900/60 border border-slate-800/50 hover:border-slate-700"
                      >
                        <div className="col-span-4">
                          <div className="text-sm font-mono text-white truncate">{d.domain}</div>
                          {d.last_probed_at && (
                            <div className="text-xs text-slate-600">
                              Last probed {new Date(d.last_probed_at).toLocaleDateString()}
                            </div>
                          )}
                        </div>
                        <div className="col-span-2">
                          <span className="text-xs text-slate-400">
                            {INDUSTRY_ICONS[d.industry]} {d.industry.replace(/_/g, ' ')}
                          </span>
                        </div>
                        <div className="col-span-3">
                          <CitationRateBar rate={d.citation_rate} />
                        </div>
                        <div className="col-span-1 text-right text-sm tabular-nums text-slate-400">
                          {d.total_probes}
                        </div>
                        <div className="col-span-2 text-right">
                          <span
                            className={`text-sm font-mono ${d.velocity_per_day >= 1 ? 'text-emerald-400' : 'text-slate-500'}`}
                          >
                            {d.velocity_per_day}/d
                          </span>
                        </div>
                      </motion.div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* ── Top queries view ── */}
            {view === 'queries' && (
              <div className="space-y-2">
                <p className="text-sm text-slate-400 mb-6">
                  Queries that generated the most citation hits across all probed domains. These are
                  the real questions AI systems use to surface entities.
                </p>
                <div className="grid grid-cols-12 gap-4 px-4 py-2 text-xs text-slate-600 font-mono uppercase tracking-wider">
                  <div className="col-span-6">Query</div>
                  <div className="col-span-2 text-right">Hits</div>
                  <div className="col-span-2 text-right">Misses</div>
                  <div className="col-span-2">Top Domain</div>
                </div>
                {queryPatterns.length === 0 ? (
                  <div className="text-center py-16 text-slate-500 text-sm">
                    Query patterns will appear here once enough probes are recorded.
                  </div>
                ) : (
                  queryPatterns.map((q, idx) => (
                    <motion.div
                      key={idx}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ delay: idx * 0.015 }}
                      className="grid grid-cols-12 gap-4 items-center px-4 py-3 rounded-lg bg-slate-900/60 border border-slate-800/50"
                    >
                      <div className="col-span-6 text-sm text-slate-300">{q.query}</div>
                      <div className="col-span-2 text-right text-emerald-400 font-mono tabular-nums text-sm">
                        {q.hit_count}
                      </div>
                      <div className="col-span-2 text-right text-slate-500 font-mono tabular-nums text-sm">
                        {q.miss_count}
                      </div>
                      <div className="col-span-2 text-xs font-mono text-slate-400 truncate">
                        {q.top_cited_domain ?? ','}
                      </div>
                    </motion.div>
                  ))
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
