import React, { useMemo, useState } from 'react';
import { CANONICAL_DIMENSION_META } from '@aivis/shared-types';

type BragDimensionKey = (typeof CANONICAL_DIMENSION_META)[number]['key'];

type PlatformKey = 'chatgpt' | 'perplexity' | 'claude' | 'gemini' | 'google_ai_overviews';

export interface BenchmarkSummaryRow {
  domain: string;
  label: string;
  overallBrag: number;
  dimensions: Record<BragDimensionKey, number>;
  citationShare: number;
  mentionRate: number;
  authorityShare: number;
}

export interface BenchmarkHeatmapCell {
  platform: PlatformKey;
  domain: string;
  citeRate: number;
  mentionRate: number;
}

export interface BenchmarkAttributionInsights {
  retrievalPipeline: Array<
    'retrieval' | 're_ranking' | 'generation' | 'attribution' | 'post_verification'
  >;
  factors: Array<{
    factor: string;
    impact: 'very_high' | 'high' | 'medium_high' | 'medium';
    signal: string;
    platformBias: string;
  }>;
  platformComparisons: Array<{
    platform: PlatformKey;
    yourCiteRate: number;
    topCompetitorCiteRate: number;
    gap: number;
  }>;
  failureModes: Array<{
    mode: string;
    whyIgnored: string;
    severity: 'high' | 'medium' | 'low';
    evidenceRows: Array<{
      evidId: string;
      cited: boolean;
      mentioned: boolean;
      confidence: number;
      model: string | null;
      sourceDomain: string | null;
      rationale: string;
      createdAt: string;
    }>;
  }>;
  recommendations: Array<{
    title: string;
    action: string;
    expectedLift: string;
  }>;
  projectedImpact: {
    currentBrag: number;
    projectedBrag: number;
    citationGapClosurePct: number;
  };
}

interface CompetitorBenchmarkPanelProps {
  summaryRows: BenchmarkSummaryRow[];
  heatmapCells: BenchmarkHeatmapCell[];
  attributionInsights?: BenchmarkAttributionInsights | null;
}

const PLATFORM_LABELS: Record<PlatformKey, string> = {
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  claude: 'Claude',
  gemini: 'Gemini',
  google_ai_overviews: 'Google AIO',
};

const DIMENSION_LABELS: Record<string, string> = CANONICAL_DIMENSION_META.reduce(
  (acc, m) => {
    // Map canonical keys to labels for backwards-compatible consumers
    // e.g. 'schema_structured_data' -> 'Schema & Structured Data'
    // Use a string index to avoid strict keyof mapping noise in legacy components
    (acc as Record<string, string>)[m.key] = m.label;
    return acc;
  },
  {} as Record<string, string>
);

function asPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function heatColor(rate: number): string {
  if (rate >= 0.75) return 'bg-green-700/70';
  if (rate >= 0.55) return 'bg-lime-700/70';
  if (rate >= 0.4) return 'bg-yellow-700/70';
  if (rate >= 0.25) return 'bg-orange-700/70';
  return 'bg-red-700/70';
}

const CompetitorBenchmarkPanel: React.FC<CompetitorBenchmarkPanelProps> = ({
  summaryRows,
  heatmapCells,
  attributionInsights,
}) => {
  const [selectedDomain, setSelectedDomain] = useState<string>(summaryRows[0]?.domain || '');

  const selected = summaryRows.find((row) => row.domain === selectedDomain) || summaryRows[0];
  const baseline = summaryRows[0];

  const bestCompetitor = useMemo(() => {
    const competitors = summaryRows.filter((row) => row.domain !== baseline?.domain);
    return competitors.sort((a, b) => b.overallBrag - a.overallBrag)[0];
  }, [summaryRows, baseline]);

  const heatmapByPlatform = useMemo(() => {
    const grouped = new Map<PlatformKey, BenchmarkHeatmapCell[]>();
    for (const cell of heatmapCells) {
      const arr = grouped.get(cell.platform) || [];
      arr.push(cell);
      grouped.set(cell.platform, arr);
    }
    return grouped;
  }, [heatmapCells]);

  if (!summaryRows.length) return null;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-xl font-semibold">Competitive Benchmarking</h3>
          <p className="text-sm text-slate-400">
            Side-by-side BRAG and Share of Voice across major AI answer platforms.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {summaryRows.map((row) => (
          <button
            key={row.domain}
            onClick={() => setSelectedDomain(row.domain)}
            className={`px-3 py-2 rounded-lg text-sm border transition ${
              row.domain === selectedDomain
                ? 'border-blue-400 bg-blue-900/30 text-blue-200'
                : 'border-slate-700 bg-slate-800/40 text-slate-300 hover:border-slate-500'
            }`}
          >
            {row.label}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-4">
          <h4 className="font-medium mb-3">Comparison Matrix</h4>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-slate-400">
                <tr>
                  <th className="text-left py-2">Domain</th>
                  <th className="text-right py-2">BRAG</th>
                  <th className="text-right py-2">Citation SoV</th>
                  <th className="text-right py-2">Mention Rate</th>
                  <th className="text-right py-2">Authority Share</th>
                </tr>
              </thead>
              <tbody>
                {summaryRows.map((row) => (
                  <tr key={row.domain} className="border-t border-slate-700/70">
                    <td className="py-2 text-slate-200">{row.domain}</td>
                    <td className="py-2 text-right font-semibold">{Math.round(row.overallBrag)}</td>
                    <td className="py-2 text-right">{asPercent(row.citationShare)}</td>
                    <td className="py-2 text-right">{asPercent(row.mentionRate)}</td>
                    <td className="py-2 text-right">{asPercent(row.authorityShare)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-4">
          <h4 className="font-medium mb-3">Share of Voice (stacked view)</h4>
          <div className="space-y-3">
            {summaryRows.map((row) => {
              const citation = Math.round(row.citationShare * 100);
              const mention = Math.round(row.mentionRate * 100);
              const authority = Math.round(row.authorityShare * 100);
              return (
                <div key={row.domain}>
                  <div className="flex justify-between text-xs text-slate-400 mb-1">
                    <span>{row.label}</span>
                    <span>
                      {citation}% / {mention}% / {authority}%
                    </span>
                  </div>
                  <div className="h-3 w-full rounded overflow-hidden bg-slate-900/70 flex">
                    <div className="bg-blue-500" style={{ width: `${citation}%` }} />
                    <div
                      className="bg-cyan-500"
                      style={{ width: `${Math.max(0, mention - citation)}%` }}
                    />
                    <div
                      className="bg-emerald-500"
                      style={{ width: `${Math.max(0, authority - mention)}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-4">
        <h4 className="font-medium mb-3">Platform Heatmap</h4>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-slate-400">
              <tr>
                <th className="text-left py-2">Platform</th>
                {summaryRows.map((row) => (
                  <th key={row.domain} className="text-center py-2">
                    {row.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {(Object.keys(PLATFORM_LABELS) as PlatformKey[]).map((platform) => {
                const cells = heatmapByPlatform.get(platform) || [];
                return (
                  <tr key={platform} className="border-t border-slate-700/70">
                    <td className="py-2 text-slate-300">{PLATFORM_LABELS[platform]}</td>
                    {summaryRows.map((row) => {
                      const cell = cells.find((c) => c.domain === row.domain);
                      const citeRate = cell?.citeRate || 0;
                      return (
                        <td key={`${platform}-${row.domain}`} className="py-2 px-1">
                          <div
                            className={`mx-auto w-20 text-center rounded py-1 ${heatColor(citeRate)}`}
                          >
                            {asPercent(citeRate)}
                          </div>
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {selected && baseline && bestCompetitor && selected.domain === baseline.domain && (
        <div className="rounded-lg border border-amber-700/40 bg-amber-900/20 p-4 text-sm">
          <p className="font-semibold text-amber-300">Beat This Competitor insight</p>
          <p className="text-amber-200/90 mt-1">
            {bestCompetitor.domain} leads with BRAG {Math.round(bestCompetitor.overallBrag)} vs your{' '}
            {Math.round(baseline.overallBrag)}. Closing the schema + answerability gap can reclaim
            SoV in {PLATFORM_LABELS.perplexity} and {PLATFORM_LABELS.chatgpt} first.
          </p>
        </div>
      )}

      {selected && (
        <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-4">
          <h4 className="font-medium mb-3">Selected Domain BRAG Dimensions</h4>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(Object.keys(selected.dimensions) as BragDimensionKey[]).map((dimension) => {
              const value = selected.dimensions[dimension];
              return (
                <div key={dimension}>
                  <div className="flex justify-between text-xs text-slate-400 mb-1">
                    <span>{DIMENSION_LABELS[dimension]}</span>
                    <span>{Math.round(value)}</span>
                  </div>
                  <div className="h-2 rounded bg-slate-900/80 overflow-hidden">
                    <div className="h-full bg-blue-500" style={{ width: `${value}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {attributionInsights && (
        <div className="rounded-lg border border-slate-700 bg-slate-800/30 p-4 space-y-4">
          <h4 className="font-medium">AI Citation Attribution Logic (2026)</h4>
          <p className="text-sm text-slate-400">
            Citation decisions are passage-level and verified post-generation; optimize for
            retrieval relevance, extractability, and trust.
          </p>

          <div>
            <p className="text-xs text-slate-500 mb-2">RAG Attribution Pipeline</p>
            <div className="flex flex-wrap gap-2">
              {attributionInsights.retrievalPipeline.map((stage) => (
                <span
                  key={stage}
                  className="px-2 py-1 rounded bg-slate-900/80 border border-slate-700 text-xs text-slate-200"
                >
                  {stage}
                </span>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div className="rounded border border-slate-700 p-3">
              <p className="text-xs text-slate-500 mb-2">Top failure modes</p>
              <div className="space-y-2">
                {attributionInsights.failureModes.slice(0, 3).map((mode) => (
                  <div key={mode.mode} className="text-sm">
                    <p className="text-slate-200 font-medium">
                      {mode.mode.split('_').join(' ')}{' '}
                      <span className="text-[10px] uppercase tracking-wide text-slate-500">
                        {mode.severity}
                      </span>
                    </p>
                    <p className="text-slate-400 text-xs">{mode.whyIgnored}</p>
                    {!!mode.evidenceRows?.length && (
                      <div className="mt-2 space-y-1">
                        {mode.evidenceRows.slice(0, 2).map((row) => (
                          <div
                            key={`${mode.mode}-${row.evidId}`}
                            className="rounded border border-slate-700/80 bg-slate-900/60 px-2 py-1"
                          >
                            <p className="text-[10px] text-slate-300">
                              {row.evidId} · {row.sourceDomain || 'unknown-source'} ·{' '}
                              {row.model || 'unknown-model'}
                            </p>
                            <p className="text-[10px] text-slate-500">
                              cited: {row.cited ? 'yes' : 'no'} · mentioned:{' '}
                              {row.mentioned ? 'yes' : 'no'} · confidence:{' '}
                              {Math.round((row.confidence || 0) * 100)}%
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded border border-slate-700 p-3">
              <p className="text-xs text-slate-500 mb-2">Projected impact</p>
              <p className="text-sm text-slate-200">
                BRAG {Math.round(attributionInsights.projectedImpact.currentBrag)} {'->'}{' '}
                {Math.round(attributionInsights.projectedImpact.projectedBrag)}
              </p>
              <p className="text-xs text-emerald-300 mt-1">
                Estimated citation gap closure:{' '}
                {attributionInsights.projectedImpact.citationGapClosurePct}%
              </p>
            </div>
          </div>

          <div>
            <p className="text-xs text-slate-500 mb-2">Hardening recommendations</p>
            <div className="space-y-2">
              {attributionInsights.recommendations.slice(0, 4).map((rec) => (
                <div key={rec.title} className="rounded border border-slate-700/80 p-3">
                  <p className="text-sm font-medium text-slate-100">{rec.title}</p>
                  <p className="text-xs text-slate-400 mt-1">{rec.action}</p>
                  <p className="text-xs text-blue-300 mt-1">{rec.expectedLift}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CompetitorBenchmarkPanel;
