/**
 * MethodologyBenchmark2026Page
 *
 * Competitor methodology mapping × Priority 8 benchmark.
 * Compares how each tool's stated methodology covers the 15 AiVIS BRAG criteria,
 * and shows first-pass scores for 8 reference sites under three methodologies.
 */

import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { buildWebPageSchema, buildBreadcrumbSchema } from '../lib/seoSchema.js';
import {
  BRAG_CRITERIA,
  COMPETITOR_PROFILES,
  PRIORITY_8_SITES,
  METHODOLOGY_GAPS,
  type EmphasisLevel,
} from '../data/competitorMethodologyBenchmark.js';

const PATH = '/compare/methodology-benchmark-2026';
const TITLE = 'AI Visibility Methodology Benchmark 2026';
const DESCRIPTION =
  'How Profound, Otterly, Peec, and Ahrefs cover the 15 BRAG criteria — and how 8 reference documentation sites score under each methodology. Evidence-grounded, not a feature grid.';

// ── Emphasis level helpers ───────────────────────────────────────────────────

const EMPHASIS_CONFIG: Record<
  EmphasisLevel,
  { label: string; bg: string; text: string; dot: string }
> = {
  core: { label: 'Core', bg: 'bg-emerald-500/15', text: 'text-emerald-300', dot: 'bg-emerald-400' },
  partial: {
    label: 'Partial',
    bg: 'bg-yellow-500/12',
    text: 'text-yellow-300',
    dot: 'bg-yellow-400',
  },
  weak: { label: 'Weak', bg: 'bg-orange-500/10', text: 'text-orange-300', dot: 'bg-orange-400' },
  absent: { label: '—', bg: 'bg-white/3', text: 'text-white/25', dot: 'bg-white/15' },
};

function EmphasisBadge({ level }: { level: EmphasisLevel }) {
  const cfg = EMPHASIS_CONFIG[level];
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${cfg.bg} ${cfg.text}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </span>
  );
}

// ── Score bars ───────────────────────────────────────────────────────────────

function ScoreBar({
  score,
  max = 100,
  color = 'bg-cyan-400',
}: {
  score: number;
  max?: number;
  color?: string;
}) {
  const pct = Math.round((score / max) * 100);
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1 h-2 rounded-full bg-white/8 overflow-hidden">
        <div
          className={`h-full rounded-full ${color} transition-all`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <span className="text-sm font-bold tabular-nums w-8 text-right">{score}</span>
    </div>
  );
}

function criterionScoreColor(s: 0 | 1 | 2 | 3): string {
  if (s === 3) return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';
  if (s === 2) return 'bg-yellow-500/15 text-yellow-300 border-yellow-500/25';
  if (s === 1) return 'bg-orange-500/12 text-orange-300 border-orange-500/20';
  return 'bg-white/4 text-white/20 border-white/8';
}

const CRITERION_SCORE_LABELS = ['—', 'Weak', 'Partial', 'Strong'] as const;

// ── Main page ────────────────────────────────────────────────────────────────

export default function MethodologyBenchmark2026Page() {
  usePageMeta({
    title: TITLE,
    description: DESCRIPTION,
    path: PATH,
    structuredData: [
      buildWebPageSchema({ path: PATH, name: TITLE, description: DESCRIPTION }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Compare', path: '/compare' },
        { name: 'Methodology Benchmark 2026', path: PATH },
      ]),
    ],
  });

  const [activeTab, setActiveTab] = useState<'methodology' | 'p8' | 'gaps'>('methodology');
  const [expandedSite, setExpandedSite] = useState<string | null>(null);

  const maturityColor = (m: string) => {
    if (m === 'high') return 'text-red-300';
    if (m === 'medium') return 'text-yellow-300';
    if (m === 'low') return 'text-emerald-300';
    return 'text-cyan-300';
  };
  const maturityLabel = (m: string) => {
    if (m === 'high') return 'High — Competitive';
    if (m === 'medium') return 'Medium';
    if (m === 'low') return 'Low — Open';
    return 'Emerging';
  };

  return (
    <div className="text-white py-8">
      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-6">
        {/* ── Header ── */}
        <header className="rounded-2xl border border-white/10 bg-gradient-to-br from-white/5 to-transparent p-7">
          <p className="text-xs uppercase tracking-widest text-cyan-300 mb-2">
            Comparison Research · 2026
          </p>
          <h1 className="text-3xl sm:text-4xl font-extrabold mb-3">{TITLE}</h1>
          <p className="text-white/65 leading-relaxed max-w-3xl">
            How Profound, Otterly, Peec, and Ahrefs cover the 15 AiVIS BRAG criteria — and how 8
            reference documentation sites score under each methodology. Scores are analytical
            first-pass estimates based on each tool's public documentation and methodology, not live
            probe data.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <span className="text-xs px-2 py-1 rounded bg-white/8 text-white/50">
              4 competitor methodologies mapped
            </span>
            <span className="text-xs px-2 py-1 rounded bg-white/8 text-white/50">
              15 BRAG criteria cross-referenced
            </span>
            <span className="text-xs px-2 py-1 rounded bg-white/8 text-white/50">
              8 reference sites scored
            </span>
            <span className="text-xs px-2 py-1 rounded bg-white/8 text-white/50">
              3 scoring lenses: AiVIS · Otterly · Profound
            </span>
          </div>
        </header>

        {/* ── Tab bar ── */}
        <div className="flex gap-1 rounded-xl border border-white/10 bg-white/3 p-1">
          {(
            [
              { id: 'methodology', label: 'Competitor Methodology Mapping' },
              { id: 'p8', label: 'Priority 8 Sites' },
              { id: 'gaps', label: 'Opportunity Gaps' },
            ] as const
          ).map(({ id, label }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`flex-1 rounded-lg py-2.5 text-sm font-semibold transition-all ${
                activeTab === id
                  ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/30'
                  : 'text-white/45 hover:text-white/70'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* ════════════════════════════════════════════════════════════════
            TAB 1: COMPETITOR METHODOLOGY MAPPING
            ════════════════════════════════════════════════════════════════ */}
        {activeTab === 'methodology' && (
          <div className="space-y-4">
            <div className="flex items-center gap-3 flex-wrap">
              <p className="text-sm text-white/50">Emphasis level per criterion:</p>
              {(['core', 'partial', 'weak', 'absent'] as EmphasisLevel[]).map((level) => (
                <EmphasisBadge key={level} level={level} />
              ))}
            </div>

            {/* Overflow container for wide table */}
            <div className="overflow-x-auto rounded-xl border border-white/10">
              <table className="w-full min-w-[760px]">
                <thead>
                  <tr className="bg-white/5 border-b border-white/10">
                    <th className="text-left px-4 py-3 text-xs uppercase tracking-widest text-white/40 w-52">
                      BRAG Criterion
                    </th>
                    {COMPETITOR_PROFILES.map((cp) => (
                      <th
                        key={cp.id}
                        className="text-left px-4 py-3 text-xs uppercase tracking-widest text-white/40"
                      >
                        <span className="text-white/75 font-bold text-sm normal-case">
                          {cp.name}
                        </span>
                        <br />
                        <span className="text-white/30 font-normal text-xs normal-case">
                          {cp.tagline}
                        </span>
                      </th>
                    ))}
                    <th className="text-left px-4 py-3 text-xs uppercase tracking-widest text-cyan-400">
                      AiVIS BRAG
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {BRAG_CRITERIA.map((criterion, i) => (
                    <tr
                      key={criterion.id}
                      className={`border-b border-white/5 ${i % 2 === 0 ? 'bg-transparent' : 'bg-white/2'} hover:bg-white/4 transition-colors`}
                    >
                      <td className="px-4 py-3">
                        <p className="text-sm font-medium text-white/85">{criterion.shortLabel}</p>
                        <p className="text-xs text-white/35 leading-snug mt-0.5">
                          {criterion.description}
                        </p>
                      </td>
                      {COMPETITOR_PROFILES.map((cp) => {
                        const emphasis = cp.emphasis.find((e) => e.criterionId === criterion.id);
                        const level = emphasis?.level ?? 'absent';
                        return (
                          <td key={cp.id} className="px-4 py-3">
                            <EmphasisBadge level={level} />
                            {emphasis?.note && level !== 'absent' && (
                              <p className="text-xs text-white/35 mt-1 leading-snug max-w-[200px]">
                                {emphasis.note}
                              </p>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-4 py-3">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-cyan-500/15 text-cyan-300">
                          <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
                          Core
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <p className="text-xs text-white/35 leading-relaxed">
              Methodology mapping based on publicly documented features, rebuilt GEO audit notes
              (Otterly 2025), Profound Index methodology paper, Peec product documentation, and
              Ahrefs AI features changelog. Methodology = what a tool measures, not necessarily how
              well it measures it.
            </p>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            TAB 2: PRIORITY 8 SITES
            ════════════════════════════════════════════════════════════════ */}
        {activeTab === 'p8' && (
          <div className="space-y-4">
            <p className="text-sm text-white/50 leading-relaxed max-w-3xl">
              8 reference documentation sites scored under three methodologies. AiVIS scores weight
              all 15 BRAG criteria including entity resolution multipliers. Otterly scores weight
              the three-pillar GEO audit (Static Content, AI Readiness, Structured Data). Profound
              scores weight citation frequency, position prominence, and domain authority.
            </p>

            {/* Summary grid */}
            <div className="grid gap-3">
              {PRIORITY_8_SITES.map((site) => (
                <div
                  key={site.domain}
                  className="rounded-xl border border-white/10 bg-white/3 overflow-hidden"
                >
                  {/* Header row */}
                  <button
                    className="w-full flex items-start gap-4 p-5 text-left hover:bg-white/3 transition-colors"
                    onClick={() =>
                      setExpandedSite(expandedSite === site.domain ? null : site.domain)
                    }
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-3 flex-wrap mb-1">
                        <span className="font-bold text-white">{site.label}</span>
                        <span className="text-xs text-white/40 font-mono">{site.domain}</span>
                        <span className="text-xs px-2 py-0.5 rounded bg-white/8 text-white/50">
                          {site.category}
                        </span>
                      </div>
                      <p className="text-xs text-white/45 leading-relaxed line-clamp-2">
                        {site.strength}
                      </p>
                    </div>
                    {/* Score badges */}
                    <div className="flex gap-3 shrink-0 items-start">
                      <div className="text-center">
                        <p className="text-xs text-cyan-300/70 mb-1">AiVIS</p>
                        <p
                          className={`text-2xl font-black ${site.aivis >= 85 ? 'text-emerald-300' : site.aivis >= 70 ? 'text-yellow-300' : 'text-orange-300'}`}
                        >
                          {site.aivis}
                        </p>
                      </div>
                      <div className="text-center">
                        <p className="text-xs text-white/40 mb-1">Otterly</p>
                        <p className="text-2xl font-black text-white/55">{site.otterly}</p>
                      </div>
                      <div className="text-center">
                        <p className="text-xs text-white/40 mb-1">Profound</p>
                        <p className="text-2xl font-black text-white/55">{site.profound}</p>
                      </div>
                    </div>
                    <span className="text-white/30 text-sm mt-1">
                      {expandedSite === site.domain ? '▲' : '▼'}
                    </span>
                  </button>

                  {/* Expanded detail */}
                  {expandedSite === site.domain && (
                    <div className="border-t border-white/8 px-5 pb-5 pt-4 space-y-5">
                      {/* Score bars */}
                      <div className="grid grid-cols-3 gap-4">
                        <div>
                          <p className="text-xs text-cyan-300/70 mb-2 font-semibold">
                            AiVIS BRAG (all 15 criteria)
                          </p>
                          <ScoreBar score={site.aivis} color="bg-cyan-400" />
                        </div>
                        <div>
                          <p className="text-xs text-white/50 mb-2 font-semibold">
                            Otterly (3-pillar GEO)
                          </p>
                          <ScoreBar score={site.otterly} color="bg-violet-400" />
                        </div>
                        <div>
                          <p className="text-xs text-white/50 mb-2 font-semibold">
                            Profound (visibility index)
                          </p>
                          <ScoreBar score={site.profound} color="bg-amber-400" />
                        </div>
                      </div>

                      {/* Strength & gap */}
                      <div className="grid grid-cols-2 gap-4">
                        <div className="rounded-lg bg-emerald-500/8 border border-emerald-500/15 p-3">
                          <p className="text-xs font-semibold text-emerald-300 mb-1">
                            Key strength
                          </p>
                          <p className="text-xs text-white/60 leading-relaxed">{site.strength}</p>
                        </div>
                        <div className="rounded-lg bg-orange-500/8 border border-orange-500/15 p-3">
                          <p className="text-xs font-semibold text-orange-300 mb-1">Biggest gap</p>
                          <p className="text-xs text-white/60 leading-relaxed">{site.gap}</p>
                        </div>
                      </div>

                      {/* Per-criterion grid */}
                      <div>
                        <p className="text-xs text-white/40 mb-3 font-semibold uppercase tracking-widest">
                          Per-criterion breakdown
                        </p>
                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2">
                          {BRAG_CRITERIA.map((c) => {
                            const score = site.criteriaScores[c.id] ?? 0;
                            return (
                              <div
                                key={c.id}
                                className={`rounded-lg border px-2.5 py-2 text-center ${criterionScoreColor(score)}`}
                                title={c.label}
                              >
                                <p className="text-xs font-semibold leading-tight">
                                  {c.shortLabel}
                                </p>
                                <p className="text-xs mt-0.5 opacity-75">
                                  {CRITERION_SCORE_LABELS[score]}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* AiVIS differentiator */}
                      {(site.criteriaScores.evidence_remediation === 0 ||
                        site.criteriaScores.longitudinal_tracking === 0) && (
                        <div className="rounded-lg bg-cyan-500/8 border border-cyan-500/15 p-3">
                          <p className="text-xs font-semibold text-cyan-300 mb-1">
                            AiVIS uniquely measures
                          </p>
                          <p className="text-xs text-white/55 leading-relaxed">
                            Evidence-linked remediation and longitudinal persistence tracking are
                            absent from all 8 reference sites — and from all competitor tool
                            methodologies. These are the two criteria that separate a one-time score
                            from a compounding citation asset.
                          </p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <p className="text-xs text-white/35 leading-relaxed">
              Scores are first-pass analytical estimates, not live audit results. AiVIS platform
              scores shown in the main audit represent real probe-derived findings.{' '}
              <Link to="/scan" className="text-cyan-400 hover:text-cyan-300 transition-colors">
                Run a live audit
              </Link>{' '}
              to see evidence-linked scores for any domain.
            </p>
          </div>
        )}

        {/* ════════════════════════════════════════════════════════════════
            TAB 3: OPPORTUNITY GAPS
            ════════════════════════════════════════════════════════════════ */}
        {activeTab === 'gaps' && (
          <div className="space-y-4">
            <p className="text-sm text-white/50 leading-relaxed max-w-3xl">
              Where competitor tools have high methodological maturity, the opportunity is
              differentiation. Where they have low maturity, the opportunity is category ownership.
            </p>

            <div className="grid gap-3">
              {METHODOLOGY_GAPS.map((gap) => (
                <div
                  key={gap.area}
                  className="rounded-xl border border-white/10 bg-white/3 p-5 flex flex-col sm:flex-row sm:items-start gap-4"
                >
                  <div className="sm:w-56 shrink-0">
                    <p className="font-semibold text-white/85 text-sm">{gap.area}</p>
                    <p
                      className={`text-xs font-medium mt-1 ${maturityColor(gap.competitorMaturity)}`}
                    >
                      Competitor maturity: {maturityLabel(gap.competitorMaturity)}
                    </p>
                  </div>
                  <div className="flex-1 rounded-lg bg-white/4 border border-white/8 p-3">
                    <p className="text-xs text-white/60 leading-relaxed">
                      {gap.aivisDifferentiator}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div className="rounded-xl border border-cyan-500/20 bg-cyan-500/8 p-5 mt-4">
              <p className="text-sm font-semibold text-cyan-300 mb-2">The structural moat</p>
              <p className="text-sm text-white/65 leading-relaxed">
                Every competitor with high maturity in visibility monitoring (Profound, Peec) can
                tell you what your score is and where competitors appear. None of them can tell you{' '}
                <em>exactly which line of code</em> is responsible for a finding, link that finding
                to an immutable evidence ID, or tell you whether your citation status from last
                month is still valid today. That is the evidence-remediation + longitudinal
                persistence combination — and it is the gap no other tool in this table has filled.
              </p>
              <Link
                to="/methodology"
                className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:text-cyan-300 mt-3 transition-colors"
              >
                Read the full methodology →
              </Link>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
