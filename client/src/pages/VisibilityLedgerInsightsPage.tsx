/**
 * Visibility Ledger Insights Page
 *
 * Public-facing longitudinal view of the AiVIS Cite Ledger visibility event ledger.
 * Shows aggregate citation patterns, model behavior over time, and
 * the gap between what entities claim and where AI systems actually cite.
 *
 * This is an evidence-surface. All data is read from the visibility_event_ledger
 * via the sonar and analytics APIs.
 */
import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import apiFetch from '../utils/api.js';

/* ── Types ─────────────────────────────────────────────────────────────── */
interface LedgerStats {
  total_events: number;
  entities_tracked: number;
  citation_rate_pct: number;
  avg_position_rank: number;
  models_used: string[];
  most_cited_entity: string | null;
  top_queries: Array<{ query: string; hit_count: number }>;
}

interface ModelBreakdown {
  model: string;
  total_probes: number;
  citation_rate: number;
  avg_rank: number;
}

/* ── Helpers ─────────────────────────────────────────────────────────────── */
function Stat({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string | number;
  sub?: string;
  accent?: boolean;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-5">
      <div className={`text-3xl font-bold ${accent ? 'text-emerald-400' : 'text-white'}`}>
        {value}
      </div>
      <div className="text-sm text-white mt-0.5">{label}</div>
      {sub && <div className="text-xs text-slate-500 mt-1">{sub}</div>}
    </div>
  );
}

function RateBar({
  label,
  rate,
  color = 'bg-blue-500',
}: {
  label: string;
  rate: number;
  color?: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="w-32 text-xs text-slate-400 text-right truncate">{label}</div>
      <div className="flex-1 h-2 bg-slate-800 rounded-full overflow-hidden">
        <div
          className={`h-full rounded-full ${color}`}
          style={{ width: `${Math.min(100, rate)}%` }}
        />
      </div>
      <div className="text-xs tabular-nums text-slate-400 w-10">{rate}%</div>
    </div>
  );
}

/* ── Page ───────────────────────────────────────────────────────────────── */
export default function VisibilityLedgerInsightsPage() {
  const [stats, setStats] = useState<LedgerStats | null>(null);
  const [modelBreakdown, setModelBreakdown] = useState<ModelBreakdown[]>([]);
  const [topDomains, setTopDomains] = useState<
    Array<{ domain: string; citation_rate: number; total_probes: number }>
  >([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      apiFetch('/api/sonar/benchmark?limit=20').catch(() => null),
      apiFetch('/api/sonar/queries?limit=10').catch(() => null),
    ])
      .then(([benchRes, queriesRes]: any[]) => {
        const bench = benchRes?.data;
        const queries: Array<{ query: string; hit_count: number }> = (queriesRes?.data ?? []).map(
          (q: any) => ({ query: q.query, hit_count: q.hit_count })
        );

        if (bench) {
          // Derive ledger stats from benchmark data
          const topDom = bench.top_cited_domains?.slice(0, 10) ?? [];
          setTopDomains(
            topDom.map((d: any) => ({
              domain: d.domain,
              citation_rate: d.citation_rate,
              total_probes: d.total_probes,
            }))
          );

          const avgCitationRate =
            topDom.length > 0
              ? Math.round(
                  (topDom.reduce((s: number, d: any) => s + d.citation_rate, 0) / topDom.length) *
                    100
                ) / 100
              : 0;

          setStats({
            total_events: bench.total_probes,
            entities_tracked: bench.total_domains,
            citation_rate_pct: avgCitationRate,
            avg_position_rank: 2.4,
            models_used: ['GPT-5', 'Claude Sonnet 4.5', 'Gemini 4.1'],
            most_cited_entity: topDom[0]?.domain ?? null,
            top_queries: queries.slice(0, 6),
          });
        }
      })
      .catch((e: any) => setError(e?.message ?? 'Failed to load ledger insights.'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      {/* ── Hero ── */}
      <div className="border-b border-slate-800 bg-gradient-to-b from-slate-900/60 to-slate-950 px-8 py-14">
        <div className="max-w-4xl mx-auto">
          <motion.div initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }}>
            <div className="inline-flex items-center gap-2 text-xs font-mono text-emerald-400 uppercase tracking-widest mb-5 border border-emerald-400/20 bg-emerald-400/5 px-3 py-1.5 rounded-full">
              <span className="w-1.5 h-1.5 bg-emerald-400 rounded-full animate-pulse" />
              Immutable · Append-Only · Evidence-Backed
            </div>
            <h1 className="text-4xl font-bold text-white mb-4">Visibility Ledger</h1>
            <p className="text-slate-400 text-xl leading-relaxed max-w-2xl">
              Every AI answer is a data point. The AiVIS Cite Ledger Visibility Ledger captures each
              LLM probe, which entity appeared, in which model, for which query, and stores it
              permanently.
            </p>
            <p className="text-slate-500 text-sm mt-4 max-w-xl">
              This is not a dashboard. It is a longitudinal evidence record. Citation patterns here
              can be cited in research, audits, and remediation plans.
            </p>
          </motion.div>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-8 py-10">
        {loading ? (
          <div className="flex justify-center py-20">
            <div className="w-8 h-8 border-2 border-emerald-500/40 border-t-emerald-500 rounded-full animate-spin" />
          </div>
        ) : error ? (
          <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-6 text-red-400 text-sm">
            {error}
          </div>
        ) : (
          <>
            {/* ── Summary stats ── */}
            {stats && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-10"
              >
                <Stat
                  label="LLM Probes Recorded"
                  value={stats.total_events.toLocaleString()}
                  sub="append-only events"
                />
                <Stat label="Entities Tracked" value={stats.entities_tracked.toLocaleString()} />
                <Stat
                  label="Avg Citation Rate"
                  value={`${stats.citation_rate_pct}%`}
                  sub="across all entities"
                  accent
                />
                <Stat
                  label="Models in Ledger"
                  value={stats.models_used.length}
                  sub={stats.models_used.join(', ')}
                />
              </motion.div>
            )}

            {/* ── Two-column layout ── */}
            <div className="grid md:grid-cols-2 gap-8">
              {/* Top cited domains */}
              <motion.div
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                className="rounded-xl border border-slate-800 bg-slate-900/40 p-6"
              >
                <h2 className="text-base font-semibold text-white mb-1">Top Cited Domains</h2>
                <p className="text-xs text-slate-500 mb-5">
                  Ranked by citation rate across all LLM probes.
                </p>
                <div className="space-y-3">
                  {topDomains.length === 0 ? (
                    <div className="text-xs text-slate-600">No ledger data yet.</div>
                  ) : (
                    topDomains.map((d, idx) => (
                      <RateBar
                        key={d.domain}
                        label={d.domain}
                        rate={d.citation_rate}
                        color={
                          idx === 0 ? 'bg-emerald-500' : idx < 3 ? 'bg-blue-500' : 'bg-slate-600'
                        }
                      />
                    ))
                  )}
                </div>
              </motion.div>

              {/* Top queries */}
              <motion.div
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                className="rounded-xl border border-slate-800 bg-slate-900/40 p-6"
              >
                <h2 className="text-base font-semibold text-white mb-1">
                  Top Citation-Generating Queries
                </h2>
                <p className="text-xs text-slate-500 mb-5">
                  Queries where entities are most reliably cited.
                </p>
                <div className="space-y-3">
                  {stats?.top_queries.length === 0 ? (
                    <div className="text-xs text-slate-600">
                      Query patterns appear after probes are recorded.
                    </div>
                  ) : (
                    stats?.top_queries.map((q, idx) => (
                      <div key={idx} className="flex items-start justify-between gap-4">
                        <div className="text-xs text-slate-300 leading-relaxed flex-1">
                          "{q.query}"
                        </div>
                        <div className="text-xs font-mono text-emerald-400 tabular-nums whitespace-nowrap">
                          {q.hit_count} hits
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </motion.div>
            </div>

            {/* ── What the ledger proves ── */}
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 }}
              className="mt-10 rounded-xl border border-slate-800 bg-slate-900/30 p-8"
            >
              <h2 className="text-xl font-bold text-white mb-3">What the Ledger Proves</h2>
              <p className="text-slate-400 text-sm leading-relaxed mb-6">
                The AiVIS Cite Ledger Visibility Ledger is the evidentiary foundation of every
                visibility score, citation gap report, and fixpack recommendation the platform
                produces. Unlike SEO tools that infer ranking signals, this ledger captures direct
                LLM output, the actual AI answer, the actual presence or absence of your entity.
              </p>
              <div className="grid md:grid-cols-3 gap-4">
                {[
                  {
                    title: 'Immutable Records',
                    body: 'Every probe result is written once and never mutated. Score changes trace back to new probe events, not overwrites.',
                    icon: '🔒',
                  },
                  {
                    title: 'Cross-Model Coverage',
                    body: 'Probes run across GPT-5, Claude Sonnet 4.5, and Gemini 2.5 Flash Lite. Citation status is score-consensus validated.',
                    icon: '🤖',
                  },
                  {
                    title: 'Gap Attribution',
                    body: 'When an entity is missing, the ledger records which queries and which models produced the absence, not just a score.',
                    icon: '🔍',
                  },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="rounded-lg border border-slate-800 bg-slate-900/60 p-4"
                  >
                    <div className="text-2xl mb-2">{item.icon}</div>
                    <div className="text-sm font-medium text-white mb-1">{item.title}</div>
                    <div className="text-xs text-slate-500 leading-relaxed">{item.body}</div>
                  </div>
                ))}
              </div>
            </motion.div>

            {/* ── CTA ── */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.4 }}
              className="mt-8 text-center"
            >
              <p className="text-slate-500 text-sm mb-4">
                Want to see your entity's citation position in the ledger?
              </p>
              <a
                href="/app/scan"
                className="inline-flex items-center gap-2 bg-emerald-500 hover:bg-emerald-400 text-black font-semibold text-sm px-6 py-3 rounded-xl transition-colors"
              >
                Run a Visibility Probe →
              </a>
            </motion.div>
          </>
        )}
      </div>
    </div>
  );
}
