import React, { useCallback, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BarChart2,
  Brain,
  CheckCircle2,
  ChevronDown,
  Eye,
  FileSearch,
  Gauge,
  Globe,
  Loader2,
  Search,
  Sparkles,
  WandSparkles,
  Workflow,
  XCircle,
  Zap,
} from 'lucide-react';
import { meetsMinimumTier } from '@aivis/shared-types';
import { useAuthStore } from '../stores/authStore.js';
import { useEffectiveTheme } from '../stores/settingsStore.js';
import { useAnalysisStore } from '../stores/analysisStore.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import UpgradeWall from '../components/UpgradeWall.js';
import PlatformProofLoopCard from '../components/PlatformProofLoopCard.js';
import PromptIntelCompactMonitor from '../components/PromptIntelCompactMonitor.js';
import PageQASection from '../components/PageQASection.js';
import MetricsBreakdown, {
  adaptAnalysisToCategories,
  MetricsBreakdownSkeleton,
} from '../components/MetricsBreakdown.js';
import AeoContextPanel from '../components/AeoContextPanel.js';
import { normalizePublicUrlInput } from '../utils/targetKey.js';
import apiFetch from '../utils/api.js';
import { API_URL } from '../config.js';
import { buildFaqSchema, buildWebPageSchema } from '../lib/seoSchema.js';
import SemanticQueryPanel from '../components/SemanticQueryPanel.js';
import { EmptyStatePromptIntelligence } from '../components/EmptyState.js';
import SyntheticResultBanner from '../components/SyntheticResultBanner.js';

// ─── Types ────────────────────────────────────────────────────────────────────

interface PromptMappingHint {
  prompt: string;
  intent: string;
  recommended_block: string;
  recommended_schema: string;
  reason: string;
}

interface PromptCoverageDiagnostics {
  coverage_score: number;
  reasons: string[];
  strengths: string[];
  content_gaps: string[];
}

interface PromptAnswerPack {
  query: string;
  definition: { text: string };
  quick_summary: { bullets: string[] } | Array<{ pillar: string; description: string }>;
  table: { headers: string[]; rows: string[][] };
  sections: Array<{ heading: string; content: string }>;
  context_boundaries: { use_when: string[]; avoid_when: string[]; related: string[] };
  title: string;
  definition_block: string;
  how_ai_citation_works_table: Array<{
    metric: string;
    traditional_seo: string;
    ai_visibility: string;
  }>;
  optimization_steps: string[];
  why_this_structure_succeeds: string[];
  faq: Array<{ question: string; answer: string }>;
  schema: Record<string, unknown>;
  implementation_notes: string[];
  confidence: number;
}

interface PromptIntelligenceReport {
  mode: 'fast' | 'deep';
  summary: string;
  intent_decomposition: string[];
  output_structure_analysis: string[];
  citation_likelihood_signals: { score: number; positives: string[]; risks: string[] };
  pattern_signature_extraction: string[];
  prompt_output_causality: string[];
  optimized_prompt_rewrite: string;
  content_blueprint_generation: {
    opening_block: string;
    sections: string[];
    faq: Array<{ question: string; answer: string }>;
    schema_targets: string[];
    evidence_requirements: string[];
  };
  action_graph: Array<{
    action: string;
    owner: 'content' | 'schema' | 'technical';
    impact: 'high' | 'medium' | 'low';
  }>;
  confidence: number;
}

interface PromptIntelligenceReportResponse {
  success: boolean;
  report: PromptIntelligenceReport | null;
  origin?: 'ai' | 'deterministic';
  originDetail?: string;
  fallback_mode?: string;
  generatedAt?: string;
}

/** Enriched row after merging query results with ledger and intent data */
interface PromptRow {
  prompt: string;
  intent: string | null;
  evidenceId: string;
  citationStatus: 'appearing' | 'missing' | 'untested';
  /** 0-100 citation likelihood from fast-pass report, if available */
  citationLikelihood?: number;
  /** Recommended content block fix */
  recommendedBlock?: string;
  /** Recommended schema type */
  recommendedSchema?: string;
  /** Why citations fail for this prompt */
  gapReason?: string;
  isFallback: boolean;
}

type EvidenceOrigin = 'ai' | 'deterministic';

// ─── Constants ────────────────────────────────────────────────────────────────

const INTENT_COLORS: Record<string, { bg: string; text: string; border: string }> = {
  recommendation: {
    bg: 'bg-violet-500/10',
    text: 'text-violet-300',
    border: 'border-violet-500/30',
  },
  comparison: { bg: 'bg-blue-500/10', text: 'text-blue-300', border: 'border-blue-500/30' },
  buyer_intent: {
    bg: 'bg-emerald-500/10',
    text: 'text-emerald-300',
    border: 'border-emerald-500/30',
  },
  category_leadership: {
    bg: 'bg-amber-500/10',
    text: 'text-amber-300',
    border: 'border-amber-500/30',
  },
  authority: { bg: 'bg-orange-500/10', text: 'text-orange-300', border: 'border-orange-500/30' },
  definition: { bg: 'bg-sky-500/10', text: 'text-sky-300', border: 'border-sky-500/30' },
  competitor: { bg: 'bg-rose-500/10', text: 'text-rose-300', border: 'border-rose-500/30' },
  research: { bg: 'bg-teal-500/10', text: 'text-teal-300', border: 'border-teal-500/30' },
  product: { bg: 'bg-indigo-500/10', text: 'text-indigo-300', border: 'border-indigo-500/30' },
  local: { bg: 'bg-lime-500/10', text: 'text-lime-300', border: 'border-lime-500/30' },
  calibration: { bg: 'bg-slate-500/10', text: 'text-slate-300', border: 'border-slate-500/30' },
};

const PROMPT_INTELLIGENCE_FAQ = [
  {
    question: 'What is Prompt Intelligence?',
    answer:
      'Prompt Intelligence tests how AI models respond to different query phrasings about your brand. It maps which prompt types trigger inclusion, exclusion, or competitor displacement in AI-generated answers.',
  },
  {
    question: 'Which AI platforms are analyzed?',
    answer:
      'Prompt Intelligence models citation behavior across ChatGPT, Perplexity, Claude, and Google AI response patterns by running query variants through multi-source retrieval simulations and answer-engine prompt modeling. Results represent evidence-backed citation probability estimates, not direct platform telemetry.',
  },
  {
    question: 'What tier do I need to access Prompt Intelligence?',
    answer:
      'Prompt Intelligence is available on the Alignment plan and above. It generates realistic prompt variants from your page content and runs them across AI platforms to detect coverage gaps.',
  },
  {
    question: 'How do I close prompt coverage gaps?',
    answer:
      'Review the query types where your brand is absent or displaced, then build content that addresses those intent patterns through answer-ready definitions, step blocks, and FAQ schema.',
  },
];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function normalizePromptValue(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, ' ');
}

function queryEvidenceId(query: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < query.length; i++) {
    h ^= query.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `pi-${h.toString(16).padStart(8, '0').slice(0, 7)}`;
}

function likelihoodColor(n: number) {
  if (n >= 70) return 'text-emerald-400';
  if (n >= 45) return 'text-amber-400';
  return 'text-rose-400';
}

function barWidth(n: number) {
  return `${Math.max(2, Math.min(100, n))}%`;
}

// ─── Small presentational components ─────────────────────────────────────────

function IntentChip({ intent }: { intent: string }) {
  const normalized = intent.toLowerCase().replace(/[\s-]/g, '_');
  const colors = INTENT_COLORS[normalized] ?? {
    bg: 'bg-slate-700/40',
    text: 'text-slate-300',
    border: 'border-slate-600/40',
  };
  const label = intent.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  return (
    <span
      className={`inline-flex items-center px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase tracking-widest ${colors.bg} ${colors.text} ${colors.border}`}
    >
      {label}
    </span>
  );
}

function EvidenceOriginBadge({ origin, detail }: { origin: EvidenceOrigin; detail?: string }) {
  const tone =
    origin === 'deterministic'
      ? 'border-amber-500/40 bg-amber-500/10 text-amber-200'
      : 'ui-accent-border-soft ui-accent-bg-soft ui-accent-text';
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${tone}`}
      title={detail || (origin === 'deterministic' ? 'Template fallback' : 'AI model output')}
    >
      {detail || (origin === 'deterministic' ? 'Template fallback' : 'AI model output')}
    </span>
  );
}

// ─── Citation Likelihood Bar (heatmap-style) ──────────────────────────────────

function CitationLikelihoodBar({ value }: { value: number }) {
  const color =
    value >= 70 ? 'bg-emerald-500/70' : value >= 45 ? 'bg-amber-400/70' : 'bg-rose-500/70';
  return (
    <div className="flex items-center gap-2" title={`Citation likelihood: ${value}%`}>
      <div className="flex-1 h-1.5 rounded-full bg-white/6 overflow-hidden">
        <div
          className={`h-full rounded-full ${color} transition-all duration-700`}
          style={{ width: barWidth(value) }}
        />
      </div>
      <span
        className={`w-8 text-right text-[10px] font-bold tabular-nums shrink-0 ${likelihoodColor(value)}`}
      >
        {value}%
      </span>
    </div>
  );
}

// ─── Top Prompts Table ────────────────────────────────────────────────────────

function TopPromptsTable({
  rows,
  selectedPrompt,
  onSelect,
  onOptimize,
}: {
  rows: PromptRow[];
  selectedPrompt: string;
  onSelect: (p: string) => void;
  onOptimize: (p: string) => void;
}) {
  const [sortKey, setSortKey] = useState<'citationLikelihood' | 'status' | 'intent'>(
    'citationLikelihood'
  );
  const [sortAsc, setSortAsc] = useState(false);

  const sorted = useMemo(() => {
    return [...rows].sort((a, b) => {
      let diff = 0;
      if (sortKey === 'citationLikelihood') {
        diff = (a.citationLikelihood ?? 0) - (b.citationLikelihood ?? 0);
      } else if (sortKey === 'status') {
        const rank = { appearing: 2, untested: 1, missing: 0 } as const;
        diff = rank[a.citationStatus] - rank[b.citationStatus];
      } else {
        diff = (a.intent ?? '').localeCompare(b.intent ?? '');
      }
      return sortAsc ? diff : -diff;
    });
  }, [rows, sortKey, sortAsc]);

  function toggleSort(key: typeof sortKey) {
    if (key === sortKey) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(false);
    }
  }

  function SortTh({ col, label }: { col: typeof sortKey; label: string }) {
    const active = col === sortKey;
    return (
      <th
        scope="col"
        onClick={() => toggleSort(col)}
        className={`py-2 pr-3 text-left text-[9px] font-bold uppercase tracking-widest cursor-pointer select-none whitespace-nowrap transition-colors
          ${active ? 'text-[#f4b860]' : 'text-white/35 hover:text-white/55'}`}
      >
        {label}
        {active && <span className="ml-0.5">{sortAsc ? '↑' : '↓'}</span>}
      </th>
    );
  }

  if (!rows.length) return null;

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-700 bg-slate-900">
      <table className="min-w-full text-xs sm:text-sm">
        <thead className="border-b border-slate-700/60">
          <tr className="px-3">
            <th
              scope="col"
              className="py-2 pl-3 pr-3 text-left text-[9px] font-bold uppercase tracking-widest text-white/35 w-[40%]"
            >
              Query
            </th>
            {SortTh({ col: 'intent', label: 'Intent' })}
            {SortTh({ col: 'citationLikelihood', label: 'Citation %' })}
            {SortTh({ col: 'status', label: 'Status' })}
            <th
              scope="col"
              className="py-2 pr-3 text-right text-[9px] font-bold uppercase tracking-widest text-white/35"
            >
              Action
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-800/60">
          {sorted.map((row, idx) => {
            const isSelected = row.prompt === selectedPrompt;
            const likelihood = row.citationLikelihood;
            return (
              <tr
                key={`${row.evidenceId}-${idx}`}
                onClick={() => onSelect(row.prompt)}
                className={`cursor-pointer transition-colors ${isSelected ? 'bg-[#f4b860]/5' : 'hover:bg-white/3'}`}
              >
                {/* Query */}
                <td className="py-2.5 pl-3 pr-3">
                  <div className="flex items-start gap-2">
                    {isSelected && (
                      <div className="mt-1 w-1 h-1 rounded-full bg-[#f4b860] shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="text-[12px] text-white/85 leading-snug line-clamp-2">
                        {row.prompt}
                      </p>
                      <p className="mt-0.5 font-mono text-[9px] text-white/20 select-all">
                        {row.evidenceId}
                      </p>
                    </div>
                  </div>
                </td>
                {/* Intent */}
                <td className="py-2.5 pr-3 whitespace-nowrap">
                  {row.intent ? (
                    <IntentChip intent={row.intent} />
                  ) : (
                    <span className="text-white/20">—</span>
                  )}
                </td>
                {/* Citation likelihood */}
                <td className="py-2.5 pr-3 min-w-[100px]">
                  {typeof likelihood === 'number' ? (
                    <CitationLikelihoodBar value={likelihood} />
                  ) : (
                    <span className="text-white/20 text-[10px]">Pending</span>
                  )}
                </td>
                {/* Status */}
                <td className="py-2.5 pr-3 whitespace-nowrap">
                  {row.citationStatus === 'appearing' ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400">
                      <CheckCircle2 className="w-3 h-3" /> Cited
                    </span>
                  ) : row.citationStatus === 'missing' ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-400">
                      <XCircle className="w-3 h-3" /> Missing
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold text-white/25">—</span>
                  )}
                </td>
                {/* CTA */}
                <td className="py-2.5 pr-3 text-right">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOptimize(row.prompt);
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-[#f4b860]/20 bg-[#f4b860]/8 px-2 py-1 text-[10px] font-semibold text-[#f4b860] transition hover:bg-[#f4b860]/15 whitespace-nowrap"
                  >
                    <Zap className="w-2.5 h-2.5" />
                    Optimize
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// ─── Citation Heatmap (intent × coverage bar) ─────────────────────────────────

function IntentHeatmap({ rows }: { rows: PromptRow[] }) {
  const byIntent = useMemo(() => {
    const map = new Map<
      string,
      { appearing: number; missing: number; untested: number; total: number; avgLikelihood: number }
    >();
    for (const row of rows) {
      const intent = row.intent ?? 'unknown';
      const prev = map.get(intent) ?? {
        appearing: 0,
        missing: 0,
        untested: 0,
        total: 0,
        avgLikelihood: 0,
      };
      const counts = { ...prev, total: prev.total + 1 };
      counts[row.citationStatus] += 1;
      counts.avgLikelihood =
        prev.total === 0
          ? (row.citationLikelihood ?? 0)
          : (prev.avgLikelihood * prev.total + (row.citationLikelihood ?? 0)) / counts.total;
      map.set(intent, counts);
    }
    return [...map.entries()].sort(
      (a, b) => b[1].appearing / b[1].total - a[1].appearing / a[1].total
    );
  }, [rows]);

  if (!byIntent.length) return null;

  return (
    <div className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
      <h2 className="text-sm font-bold text-white flex items-center gap-2 uppercase tracking-wider mb-4">
        <BarChart2 className="w-4 h-4 ui-accent-text-strong" />
        Citation Heatmap by Intent
      </h2>
      <div className="space-y-3">
        {byIntent.map(([intent, counts]) => {
          const pct = Math.round((counts.appearing / counts.total) * 100);
          const missedPct = Math.round((counts.missing / counts.total) * 100);
          const colors = INTENT_COLORS[intent.toLowerCase().replace(/[\s-]/g, '_')] ?? {
            bg: 'bg-slate-500/10',
            text: 'text-slate-300',
            border: 'border-slate-500/30',
          };
          return (
            <div key={intent}>
              <div className="flex items-center justify-between mb-1">
                <div className="flex items-center gap-2">
                  <IntentChip intent={intent} />
                  <span className="text-[10px] text-white/35">{counts.total} queries</span>
                </div>
                <div className="flex items-center gap-3 text-[10px]">
                  <span className="text-emerald-400 font-bold">{pct}% cited</span>
                  {missedPct > 0 && <span className="text-rose-400">{missedPct}% missing</span>}
                  {typeof counts.avgLikelihood === 'number' && counts.avgLikelihood > 0 && (
                    <span className={`font-bold ${likelihoodColor(counts.avgLikelihood)}`}>
                      avg {Math.round(counts.avgLikelihood)}%
                    </span>
                  )}
                </div>
              </div>
              {/* Stacked bar */}
              <div className="h-2 w-full rounded-full bg-white/5 overflow-hidden flex">
                <div
                  className="h-full bg-emerald-500/60 transition-all duration-700"
                  style={{ width: `${pct}%` }}
                />
                <div
                  className="h-full bg-rose-500/40 transition-all duration-700"
                  style={{ width: `${missedPct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-4 mt-3 text-[9px] text-white/30 font-semibold uppercase tracking-widest">
        <span className="flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-emerald-500/60 inline-block" />
          Cited
        </span>
        <span className="flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-rose-500/40 inline-block" />
          Missing
        </span>
        <span className="flex items-center gap-1">
          <span className="w-2 h-2 rounded-full bg-white/5 inline-block" />
          Untested
        </span>
      </div>
    </div>
  );
}

// ─── Gap Analysis Panel ───────────────────────────────────────────────────────

function GapAnalysisPanel({
  gaps,
  reasons,
  strengths,
}: {
  gaps: string[];
  reasons: string[];
  strengths: string[];
}) {
  const [open, setOpen] = useState(true);
  const allEmpty = !gaps.length && !reasons.length && !strengths.length;
  if (allEmpty) return null;

  return (
    <div className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between text-left"
      >
        <h2 className="text-sm font-bold text-white flex items-center gap-2 uppercase tracking-wider">
          <AlertTriangle className="w-4 h-4 text-rose-400" />
          Gap Analysis — Why Citations Fail
        </h2>
        <ChevronDown
          className={`w-4 h-4 text-white/30 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div className="mt-4 space-y-2">
          {reasons.map((r, i) => (
            <div
              key={`r-${i}`}
              className="flex items-start gap-2.5 rounded-lg border border-rose-500/20 bg-rose-500/5 p-3"
            >
              <XCircle className="w-3.5 h-3.5 text-rose-400 mt-0.5 shrink-0" />
              <p className="text-[12px] text-rose-200 leading-relaxed">{r}</p>
            </div>
          ))}
          {strengths.map((s, i) => (
            <div
              key={`s-${i}`}
              className="flex items-start gap-2.5 rounded-lg border border-emerald-500/20 bg-emerald-500/5 p-3"
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 mt-0.5 shrink-0" />
              <p className="text-[12px] text-emerald-200 leading-relaxed">{s}</p>
            </div>
          ))}
          {gaps.length > 0 && (
            <div className="mt-2 rounded-lg border border-slate-700 bg-slate-950/40 p-3">
              <p className="text-[9px] uppercase tracking-widest text-white/35 font-bold mb-2">
                Content gaps
              </p>
              <ul className="space-y-1">
                {gaps.map((g, i) => (
                  <li key={`g-${i}`} className="text-[12px] text-white/65">
                    • {g}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Prompt Analysis Report ───────────────────────────────────────────────────

function PromptReportPanel({
  report,
  origin,
  originDetail,
}: {
  report: PromptIntelligenceReport;
  origin: EvidenceOrigin;
  originDetail?: string;
}) {
  const impactColor = (impact: string) =>
    impact === 'high' ? 'text-rose-300' : impact === 'medium' ? 'text-amber-300' : 'text-slate-400';

  const ownerBadge = (owner: string) =>
    owner === 'schema'
      ? 'bg-violet-500/10 text-violet-300 border-violet-500/25'
      : owner === 'technical'
        ? 'bg-sky-500/10 text-sky-300 border-sky-500/25'
        : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25';

  return (
    <div className="space-y-3">
      {/* Summary header */}
      <div className="rounded-xl border ui-accent-border-soft ui-accent-bg-subtle p-3">
        <div className="flex items-center justify-between gap-3 mb-2">
          <p className="text-xs uppercase tracking-wider ui-accent-text font-bold">
            {report.mode.toUpperCase()} PASS REPORT
          </p>
          <div className="flex items-center gap-2">
            <EvidenceOriginBadge origin={origin} detail={originDetail} />
            <span className="text-xs text-white/55">Confidence {report.confidence}%</span>
          </div>
        </div>
        <p className="text-sm text-white/85">{report.summary}</p>
      </div>

      {/* Citation likelihood */}
      <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
        <p className="text-xs uppercase tracking-wider text-white/50 mb-2 flex items-center gap-1.5">
          <Gauge className="w-3.5 h-3.5" /> Citation Likelihood Score
        </p>
        <div className="flex items-end gap-2 mb-3">
          <span
            className={`text-3xl font-bold tabular-nums ${likelihoodColor(report.citation_likelihood_signals.score)}`}
          >
            {report.citation_likelihood_signals.score}
          </span>
          <span className="text-white/30 mb-1">/100</span>
        </div>
        <div className="h-2 rounded-full bg-white/5 overflow-hidden mb-3">
          <div
            className={`h-full rounded-full transition-all duration-700 ${
              report.citation_likelihood_signals.score >= 70
                ? 'bg-emerald-500/70'
                : report.citation_likelihood_signals.score >= 45
                  ? 'bg-amber-400/70'
                  : 'bg-rose-500/70'
            }`}
            style={{ width: barWidth(report.citation_likelihood_signals.score) }}
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1">
          {report.citation_likelihood_signals.positives.map((p, i) => (
            <p key={`pos-${i}`} className="text-[11px] text-emerald-300">
              + {p}
            </p>
          ))}
          {report.citation_likelihood_signals.risks.map((r, i) => (
            <p key={`risk-${i}`} className="text-[11px] text-rose-300">
              − {r}
            </p>
          ))}
        </div>
      </div>

      {/* 2-col grid for other sections */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
          <p className="text-xs uppercase tracking-wider text-white/50 mb-2">Intent breakdown</p>
          {report.intent_decomposition.map((item, i) => (
            <p key={i} className="text-[12px] text-white/80">
              • {item}
            </p>
          ))}
        </div>
        <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
          <p className="text-xs uppercase tracking-wider text-white/50 mb-2">Output structure</p>
          {report.output_structure_analysis.map((item, i) => (
            <p key={i} className="text-[12px] text-white/80">
              • {item}
            </p>
          ))}
        </div>
        <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
          <p className="text-xs uppercase tracking-wider text-white/50 mb-2">Pattern highlights</p>
          {report.pattern_signature_extraction.map((item, i) => (
            <p key={i} className="text-[12px] text-white/80">
              • {item}
            </p>
          ))}
        </div>
        <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
          <p className="text-xs uppercase tracking-wider text-white/50 mb-2">
            Prompt → answer links
          </p>
          {report.prompt_output_causality.map((item, i) => (
            <p key={i} className="text-[12px] text-white/80">
              • {item}
            </p>
          ))}
        </div>

        {/* Optimized prompt rewrite */}
        <div className="rounded-xl border ui-accent-border-soft ui-accent-bg-subtle p-3 md:col-span-2">
          <p className="text-xs uppercase tracking-wider ui-accent-text mb-2 font-bold">
            Optimized prompt rewrite
          </p>
          <p className="text-sm text-white/90 font-medium leading-relaxed">
            {report.optimized_prompt_rewrite}
          </p>
        </div>

        {/* Content plan */}
        <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 md:col-span-2">
          <p className="text-xs uppercase tracking-wider text-white/50 mb-2">Content blueprint</p>
          <p className="text-[12px] text-white/75 mb-2">
            {report.content_blueprint_generation.opening_block}
          </p>
          {report.content_blueprint_generation.sections.map((s, i) => (
            <p key={i} className="text-[12px] text-white/70">
              • {s}
            </p>
          ))}
          {report.content_blueprint_generation.evidence_requirements.length > 0 && (
            <div className="mt-2 pt-2 border-t border-white/5">
              <p className="text-[9px] uppercase tracking-widest text-white/30 font-bold mb-1">
                Evidence needed
              </p>
              {report.content_blueprint_generation.evidence_requirements.map((e, i) => (
                <p key={i} className="text-[11px] ui-accent-text-soft">
                  • {e}
                </p>
              ))}
            </div>
          )}
        </div>

        {/* Priority action graph */}
        <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 md:col-span-2">
          <p className="text-xs uppercase tracking-wider text-white/50 mb-3">
            Priority action list
          </p>
          <div className="space-y-1.5">
            {report.action_graph.map((row, i) => (
              <div key={i} className="flex items-start gap-2.5 text-[12px]">
                <span
                  className={`shrink-0 mt-0.5 w-10 text-[8px] font-bold uppercase text-right ${impactColor(row.impact)}`}
                >
                  {row.impact}
                </span>
                <span
                  className={`shrink-0 mt-0.5 inline-flex items-center rounded border px-1 py-px text-[8px] font-semibold uppercase tracking-widest ${ownerBadge(row.owner)}`}
                >
                  {row.owner}
                </span>
                <span className="text-white/80 leading-snug">{row.action}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function PromptIntelligencePage() {
  const navigate = useNavigate();
  const { token, isAuthenticated, user } = useAuthStore();
  const effectiveTheme = useEffectiveTheme();
  const isLightTheme = effectiveTheme === 'light';
  const latestResult = useAnalysisStore(
    (s: ReturnType<typeof useAnalysisStore.getState>) => s.result
  );

  usePageMeta({
    title: 'Prompt Intelligence - AI Query Analysis',
    description:
      'Understand how AI models interpret queries about your brand. Map prompt patterns to inclusion, exclusion, and competitor displacement outcomes.',
    path: '/prompt-intelligence',
    structuredData: [
      buildWebPageSchema({
        path: '/prompt-intelligence',
        name: 'Prompt Intelligence, AI Query Pattern Analysis | Workspace',
        description:
          'Test how AI models respond to different query phrasings about your brand. Map prompt variant patterns to citation inclusion, exclusion, and competitor displacement outcomes.',
      }),
      buildFaqSchema(PROMPT_INTELLIGENCE_FAQ, { path: '/prompt-intelligence' }),
    ],
  });

  React.useEffect(() => {
    if (!isAuthenticated) navigate('/auth?mode=signin');
  }, [isAuthenticated, navigate]);

  const userTier = (user?.tier as any) || 'observer';
  const hasAccess = meetsMinimumTier(userTier, 'alignment');

  // ── Form state ──
  const [urlInput, setUrlInput] = useState(latestResult?.url || '');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isFallback, setIsFallback] = useState(false);
  const [queryProvenance, setQueryProvenance] = useState<Record<string, unknown> | null>(null);

  // ── Query data ──
  const [queryResults, setQueryResults] = useState<any[] | null>(null);
  const [queriesWithIntent, setQueriesWithIntent] = useState<Array<{
    query: string;
    intent: string;
  }> | null>(null);
  const [generatingModel, setGeneratingModel] = useState<string | null>(null);
  const [promptMapping, setPromptMapping] = useState<PromptMappingHint[]>([]);
  const [coverageDiagnostics, setCoverageDiagnostics] = useState<PromptCoverageDiagnostics | null>(
    null
  );
  const [identity, setIdentity] = useState<{ business_name?: string } | null>(null);
  const [promptLedger, setPromptLedger] = useState<Array<{ query?: string; mentioned?: boolean }>>(
    []
  );

  // ── Selection / report state ──
  const [selectedPrompt, setSelectedPrompt] = useState('');
  const [generatingPack, setGeneratingPack] = useState(false);
  const [answerPack, setAnswerPack] = useState<PromptAnswerPack | null>(null);
  const [answerSample, setAnswerSample] = useState('');
  const [runningFastPass, setRunningFastPass] = useState(false);
  const [runningDeepPass, setRunningDeepPass] = useState(false);
  const [promptReport, setPromptReport] = useState<PromptIntelligenceReport | null>(null);
  const [promptReportOrigin, setPromptReportOrigin] = useState<EvidenceOrigin>('ai');
  const [promptReportOriginDetail, setPromptReportOriginDetail] = useState<string | undefined>();
  const [hasFastPassReport, setHasFastPassReport] = useState(false);

  // ── Competitors ──
  const [userCompetitors, setUserCompetitors] = useState<
    Array<{ id: string; domain: string; label?: string; latest_score?: number }>
  >([]);
  React.useEffect(() => {
    if (!token) return;
    apiFetch(`${API_URL}/api/competitors`)
      .then((r) => r.json())
      .then((d) => {
        if (d?.competitors) setUserCompetitors(d.competitors);
      })
      .catch(() => undefined);
  }, [token]);

  // ── Derived: prompt rows (source of truth for table + heatmap) ──
  const ledgerState = useMemo(() => {
    const map = new Map<string, 'appearing' | 'missing'>();
    for (const entry of promptLedger) {
      const key = normalizePromptValue(String(entry.query || ''));
      if (!key) continue;
      const next = entry.mentioned ? 'appearing' : 'missing';
      const prev = map.get(key);
      if (prev === 'appearing') continue;
      map.set(key, next);
    }
    return map;
  }, [promptLedger]);

  const visiblePrompts = useMemo(() => {
    if (!Array.isArray(queryResults)) return [] as string[];
    return queryResults
      .map((item) => {
        if (typeof item === 'string') return item;
        if (typeof item?.query === 'string') return item.query;
        if (typeof item?.text === 'string') return item.text;
        return '';
      })
      .filter(Boolean)
      .slice(0, 12) as string[];
  }, [queryResults]);

  const promptRows = useMemo((): PromptRow[] => {
    const citationScore = promptReport?.citation_likelihood_signals.score;
    return visiblePrompts.map((prompt) => {
      const status = ledgerState.get(normalizePromptValue(prompt));
      const intentData = queriesWithIntent?.find((q) => q.query === prompt);
      const mappingRow = promptMapping.find((m) => m.prompt === prompt);
      return {
        prompt,
        intent: intentData?.intent ?? null,
        evidenceId: queryEvidenceId(prompt),
        citationStatus: status ?? 'untested',
        citationLikelihood: citationScore !== undefined ? citationScore : undefined,
        recommendedBlock: mappingRow?.recommended_block,
        recommendedSchema: mappingRow?.recommended_schema,
        gapReason: mappingRow?.reason,
        isFallback,
      };
    });
  }, [visiblePrompts, ledgerState, queriesWithIntent, promptMapping, promptReport, isFallback]);

  const coverageSummary = useMemo(() => {
    let appearing = 0,
      missing = 0,
      untested = 0;
    for (const row of promptRows) {
      if (row.citationStatus === 'appearing') appearing++;
      else if (row.citationStatus === 'missing') missing++;
      else untested++;
    }
    return { total: promptRows.length, appearing, missing, untested };
  }, [promptRows]);

  // ── Scoring categories from latest analysis result ──
  const scoringCategories = useMemo(() => adaptAnalysisToCategories(latestResult), [latestResult]);

  const promptEvidenceOrigin: EvidenceOrigin = isFallback ? 'deterministic' : 'ai';

  // ── Handlers ──
  const runPromptExtraction = useCallback(
    async (
      mode: 'fast' | 'deep',
      options?: { promptOverride?: string; normalizedUrl?: string; silent?: boolean }
    ) => {
      const normalized = options?.normalizedUrl || normalizePublicUrlInput(urlInput.trim());
      if (!normalized || !token) return false;

      const activePrompt =
        options?.promptOverride ||
        selectedPrompt ||
        promptMapping[0]?.prompt ||
        visiblePrompts[0] ||
        (typeof queryResults?.[0] === 'string' ? queryResults[0] : '');

      if (!activePrompt) {
        if (!options?.silent)
          setError('Run prompt analysis first so we have a prompt to evaluate.');
        return false;
      }
      if (mode === 'deep' && !hasFastPassReport) {
        if (!options?.silent) setError('Run fast pass first before deep optimization.');
        return false;
      }

      if (mode === 'fast') setRunningFastPass(true);
      else setRunningDeepPass(true);
      if (!options?.silent) setError(null);

      try {
        const response = await apiFetch(`${API_URL}/api/content/prompt-intelligence-report`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            url: normalized,
            prompt: activePrompt,
            answer: answerSample.trim() || undefined,
            mode,
          }),
        });
        if (!response.ok) throw new Error(`Failed to run ${mode} pass analysis`);
        const payload = (await response.json()) as PromptIntelligenceReportResponse;
        setPromptReport(payload?.report || null);
        setPromptReportOrigin(payload?.origin === 'deterministic' ? 'deterministic' : 'ai');
        setPromptReportOriginDetail(payload?.originDetail);
        if (mode === 'fast') setHasFastPassReport(true);
        return true;
      } catch (err: any) {
        if (!options?.silent) setError(err?.message || `Failed to run ${mode} pass analysis`);
        return false;
      } finally {
        if (mode === 'fast') setRunningFastPass(false);
        else setRunningDeepPass(false);
      }
    },
    [
      urlInput,
      token,
      selectedPrompt,
      promptMapping,
      visiblePrompts,
      queryResults,
      answerSample,
      hasFastPassReport,
    ]
  );

  const handleAnalyze = useCallback(
    async (event?: React.FormEvent) => {
      event?.preventDefault();
      const normalized = normalizePublicUrlInput(urlInput.trim());
      if (!normalized || !token) return;

      setLoading(true);
      setError(null);
      setAnswerPack(null);
      setPromptReport(null);
      setHasFastPassReport(false);

      try {
        const response = await apiFetch(`${API_URL}/api/citations/generate-queries`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ url: normalized }),
        });
        if (!response.ok) {
          const errPayload = await response.json().catch(() => null);
          const serverMessage =
            typeof errPayload?.error === 'string' && errPayload.error.trim()
              ? errPayload.error.trim()
              : '';
          throw new Error(
            serverMessage
              ? `Failed to generate prompt variants: ${serverMessage}`
              : `Failed to generate prompt variants (HTTP ${response.status})`
          );
        }

        const data = await response.json();
        const queries = Array.isArray(data.queries) ? data.queries : [];
        const mapping = Array.isArray(data.prompt_mapping) ? data.prompt_mapping : [];

        setQueryResults(queries);
        setQueriesWithIntent(
          Array.isArray(data.queries_with_intent) ? data.queries_with_intent : null
        );
        setGeneratingModel(
          typeof data.generating_model === 'string' ? data.generating_model : null
        );
        setPromptMapping(mapping);
        setCoverageDiagnostics(data.coverage_diagnostics || null);
        setIdentity(data.identity || null);
        setIsFallback(data.fallback === true);
        setQueryProvenance(
          data.provenance && typeof data.provenance === 'object' ? data.provenance : null
        );

        const firstPrompt =
          (mapping[0]?.prompt && typeof mapping[0].prompt === 'string' ? mapping[0].prompt : '') ||
          (typeof queries[0] === 'string'
            ? queries[0]
            : queries[0]?.query || queries[0]?.text || '');
        const resolvedPrompt = typeof firstPrompt === 'string' ? firstPrompt : '';
        setSelectedPrompt(resolvedPrompt);

        if (resolvedPrompt) {
          await runPromptExtraction('fast', {
            promptOverride: resolvedPrompt,
            normalizedUrl: normalized,
            silent: true,
          });
        }

        if (meetsMinimumTier(userTier, 'signal')) {
          const ledgerRes = await apiFetch(
            `${API_URL}/api/citations/prompt-ledger?url=${encodeURIComponent(normalized)}&limit=200`,
            { method: 'GET', headers: { Authorization: `Bearer ${token}` } }
          );
          if (ledgerRes.ok) {
            const ledgerPayload = await ledgerRes.json().catch(() => null);
            setPromptLedger(Array.isArray(ledgerPayload?.prompts) ? ledgerPayload.prompts : []);
          } else {
            setPromptLedger([]);
          }
        } else {
          setPromptLedger([]);
        }
      } catch (err: any) {
        setError(err?.message || 'Something went wrong');
      } finally {
        setLoading(false);
      }
    },
    [urlInput, token, userTier, runPromptExtraction]
  );

  const handleGenerateAnswerPack = useCallback(async () => {
    const normalized = normalizePublicUrlInput(urlInput.trim());
    if (!normalized || !token || !selectedPrompt) return;
    const selectedMapping = promptMapping.find((row) => row.prompt === selectedPrompt);
    setGeneratingPack(true);
    setError(null);
    try {
      const response = await apiFetch(`${API_URL}/api/content/prompt-answer-pack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          url: normalized,
          prompt: selectedPrompt,
          intent: selectedMapping?.intent || 'informational',
          recommended_block: selectedMapping?.recommended_block || 'definition',
          recommended_schema: selectedMapping?.recommended_schema || 'FAQPage',
          brand_name: identity?.business_name || undefined,
        }),
      });
      if (!response.ok) {
        let message = 'Failed to generate answer-ready content';
        try {
          const errPayload = await response.json();
          if (typeof errPayload?.error === 'string' && errPayload.error.trim())
            message = errPayload.error.trim();
          if (typeof errPayload?.detail === 'string' && errPayload.detail.trim())
            message = `${message}: ${errPayload.detail.trim()}`;
        } catch {
          // best-effort; failure here is non-fatal
        }
        throw new Error(message);
      }
      const payload = await response.json();
      setAnswerPack(payload?.pack || null);
    } catch (err: any) {
      setError(err?.message || 'Failed to generate answer-ready content');
    } finally {
      setGeneratingPack(false);
    }
  }, [urlInput, token, selectedPrompt, promptMapping, identity]);

  const handleOptimizePrompt = useCallback(
    (prompt: string) => {
      setSelectedPrompt(prompt);
      handleGenerateAnswerPack();
    },
    [handleGenerateAnswerPack]
  );

  // ─── Upgrade wall ──────────────────────────────────────────────────────────
  if (!hasAccess) {
    return (
      <div
        className={`prompt-intelligence-page py-16 ${isLightTheme ? 'prompt-intelligence-page--light' : ''}`}
      >
        <h1 className="text-2xl font-semibold text-white mb-4">Prompt Intelligence</h1>
        <p className="text-white/60 text-lg mb-8 max-w-2xl">
          Understand how AI models interpret questions about your brand. See which query phrasings
          trigger mentions, which get skipped, and which hand the answer to competitors.
        </p>
        <UpgradeWall
          feature="Prompt Intelligence"
          description="Map AI query patterns to brand inclusion outcomes."
          requiredTier="alignment"
        />
      </div>
    );
  }

  // ─── Page ──────────────────────────────────────────────────────────────────
  return (
    <div
      className={`prompt-intelligence-page space-y-6 ${isLightTheme ? 'prompt-intelligence-page--light' : ''}`}
    >
      {/* ── Hero summary strip ─────────────────────────────────────────────── */}
      <section className="overflow-hidden rounded-[24px] border border-white/10 bg-[linear-gradient(135deg,rgba(244,184,96,0.18),rgba(15,15,15,0.98)_42%,rgba(15,15,15,0.94)_100%)] p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-3 mb-2">
          <h1 className="text-xl font-semibold text-white">Prompt Intelligence</h1>
          <span className="ml-auto px-2 py-0.5 rounded-full ui-accent-bg-strong border ui-accent-border-soft ui-accent-text text-[10px] font-bold uppercase tracking-widest">
            Alignment+
          </span>
        </div>
        <p className="text-white/70 text-sm max-w-3xl mb-4">
          See what people ask AI and why you do not show up. This view highlights coverage gaps,
          links findings to evidence, and surfaces clear content fixes.
        </p>

        {/* KPI row */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <p className="text-[10px] uppercase tracking-[0.18em] text-white/45">Coverage</p>
            <p className="mt-1 text-lg font-semibold text-white">
              {queryResults ? `${coverageSummary.appearing}/${coverageSummary.total}` : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <p className="text-[10px] uppercase tracking-[0.18em] text-white/45">Missing</p>
            <p
              className={`mt-1 text-lg font-semibold ${coverageSummary.missing > 0 ? 'text-rose-300' : 'text-white'}`}
            >
              {queryResults ? coverageSummary.missing : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <p className="text-[10px] uppercase tracking-[0.18em] text-white/45">Untested</p>
            <p className="mt-1 text-lg font-semibold text-white">
              {queryResults ? coverageSummary.untested : '—'}
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-white/5 p-3">
            <p className="text-[10px] uppercase tracking-[0.18em] text-white/45">Coverage score</p>
            <p
              className={`mt-1 text-lg font-semibold ${
                !coverageDiagnostics
                  ? 'text-white'
                  : coverageDiagnostics.coverage_score >= 70
                    ? 'text-emerald-400'
                    : coverageDiagnostics.coverage_score >= 40
                      ? 'text-amber-400'
                      : 'text-rose-400'
              }`}
            >
              {coverageDiagnostics ? `${Math.round(coverageDiagnostics.coverage_score)}/100` : '—'}
            </p>
          </div>
        </div>
      </section>

      {/* ── URL input form ─────────────────────────────────────────────────── */}
      <form onSubmit={handleAnalyze}>
        <div className="flex gap-3">
          <div className="flex-1 relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
            <input
              type="text"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              enterKeyHint="go"
              placeholder="Enter URL to analyze prompt patterns..."
              className="w-full pl-10 pr-4 py-3 rounded-xl border border-slate-700 bg-slate-950 text-white placeholder-white/30 focus:outline-none focus:border-orange-400 focus:ring-1 focus:ring-orange-400/25 transition"
            />
          </div>
          <button
            type="submit"
            disabled={loading || !urlInput.trim()}
            className="px-5 py-3 rounded-xl bg-gradient-to-r from-[color:var(--accent-primary)] to-[color:var(--accent-primary)] text-[#06231c] font-semibold hover:from-[color:var(--accent-primary-hover)] hover:to-[color:var(--accent-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-2 whitespace-nowrap"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Brain className="w-4 h-4" />}
            Analyze Prompts
          </button>
        </div>
      </form>

      {error && (
        <div className="p-4 rounded-xl border border-red-500/30 bg-red-500/10 text-red-300 text-sm flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {/* ── Empty / loading state ──────────────────────────────────────────── */}
      {loading && (
        <div className="py-12 flex flex-col items-center gap-4 text-white/40">
          <Loader2 className="w-8 h-8 animate-spin text-[#f4b860]" />
          <p className="text-sm">Generating prompt variants and running fast-pass analysis…</p>
        </div>
      )}

      {!queryResults && !loading && !error && <EmptyStatePromptIntelligence className="mt-2" />}

      {/* ── Results ───────────────────────────────────────────────────────── */}
      {queryResults && queryResults.length > 0 && !loading && (
        <div className="space-y-6">
          {/* AEO context: prompt gap education */}
          <AeoContextPanel variant="prompt-gap" collapsed dismissible />

          <SyntheticResultBanner
            result={{ fallback: isFallback, provenance: queryProvenance as any }}
            subject="query set"
          />

          {/* Metadata strip */}
          {(isFallback || generatingModel) && (
            <div className="p-3 rounded-xl border border-slate-700 bg-slate-900/70 text-xs text-white/50 flex flex-wrap gap-x-4 gap-y-1">
              {isFallback && (
                <span className="flex items-center gap-1 text-amber-300">
                  <AlertTriangle className="w-3 h-3" />
                  Template prompts — AI generation temporarily unavailable
                </span>
              )}
              {generatingModel && !isFallback && (
                <span>
                  Model:{' '}
                  <span className="font-mono font-semibold text-emerald-400">
                    {generatingModel}
                  </span>
                </span>
              )}
              <span className="ml-auto">
                Fast pass:{' '}
                <span className="font-semibold text-white">
                  {hasFastPassReport ? 'Ready' : 'Pending'}
                </span>
              </span>
            </div>
          )}

          {/* ── 1. Top Prompts Table ──────────────────────────────────────── */}
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-bold text-white flex items-center gap-2 uppercase tracking-wider">
                <FileSearch className="w-4 h-4 ui-accent-text-strong" />
                Query Performance
              </h2>
              <span className="text-[10px] text-white/30">Click any row to select prompt</span>
            </div>
            <TopPromptsTable
              rows={promptRows}
              selectedPrompt={selectedPrompt}
              onSelect={setSelectedPrompt}
              onOptimize={handleOptimizePrompt}
            />
          </section>

          {/* ── 2. Citation Heatmap ───────────────────────────────────────── */}
          <IntentHeatmap rows={promptRows} />

          {/* ── 3. Gap Analysis ──────────────────────────────────────────── */}
          <GapAnalysisPanel
            gaps={coverageDiagnostics?.content_gaps ?? []}
            reasons={coverageDiagnostics?.reasons ?? []}
            strengths={coverageDiagnostics?.strengths ?? []}
          />

          {/* ── 4. Prompt Coverage Monitor ───────────────────────────────── */}
          <PromptIntelCompactMonitor url={normalizePublicUrlInput(urlInput)} />

          {/* ── 5. AiVIS Cite Ledger Scoring Breakdown ───────────────────── */}
          {(scoringCategories.length > 0 || loading) && (
            <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
              <h2 className="text-sm font-bold text-white flex items-center gap-2 uppercase tracking-wider mb-4">
                <Gauge className="w-4 h-4 ui-accent-text-strong" />
                Visibility Score Breakdown
              </h2>
              {loading ? (
                <MetricsBreakdownSkeleton />
              ) : (
                <MetricsBreakdown
                  categories={scoringCategories}
                  showFixes
                  showEvidence
                  bragBasePath="/app/citations"
                />
              )}
            </section>
          )}

          {/* ── 6. Semantic Query Operators ──────────────────────────────── */}
          <section>
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white/85">Semantic Search Operators</h2>
              <a href="/app/semantic-queries" className="text-xs text-[#f4b860] hover:underline">
                View full library →
              </a>
            </div>
            <SemanticQueryPanel entity={urlInput} compact showInputs={false} showRunButton />
          </section>

          {/* ── 7. Query → Content Action Map ────────────────────────────── */}
          {promptMapping.length > 0 && (
            <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
              <h2 className="text-sm font-bold text-white mb-4 flex items-center gap-2 uppercase tracking-wider">
                <Sparkles className="w-4 h-4 ui-accent-text-strong" />
                Query → Content Action Map
              </h2>
              <div className="space-y-2">
                {promptMapping.slice(0, 10).map((row, idx) => (
                  <div
                    key={`${row.prompt}-${idx}`}
                    className="rounded-lg border border-slate-700/60 bg-slate-950/40 p-3 grid grid-cols-1 gap-1.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-[13px] font-medium text-white/90 leading-snug flex-1">
                        {row.prompt}
                      </p>
                      {row.intent && <IntentChip intent={row.intent} />}
                    </div>
                    <div className="flex flex-wrap gap-2 mt-1">
                      <span className="text-[10px] bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-white/50">
                        <span className="text-white/25">Block → </span>
                        {row.recommended_block}
                      </span>
                      <span className="text-[10px] bg-slate-800 border border-slate-700 rounded px-1.5 py-0.5 text-white/50">
                        <span className="text-white/25">Schema → </span>
                        {row.recommended_schema}
                      </span>
                    </div>
                    {row.reason && (
                      <p className="text-[11px] ui-accent-text leading-relaxed border-l-2 border-[#c8a96e]/30 pl-2">
                        {row.reason}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* ── 8. Prompt Analysis (Fast + Deep) ─────────────────────────── */}
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <h2 className="text-sm font-bold text-white mb-1 flex items-center gap-2 uppercase tracking-wider">
              <FileSearch className="w-4 h-4 ui-accent-text-strong" />
              Prompt Analysis
            </h2>
            <p className="text-xs text-white/45 mb-4">
              Fast pass runs first for a quick read. Deep pass unlocks after fast pass completes.
            </p>

            <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3 mb-4">
              <p className="text-[10px] uppercase tracking-wider text-white/50 mb-2">
                Selected prompt
              </p>
              <select
                value={selectedPrompt}
                onChange={(e) => setSelectedPrompt(e.target.value)}
                aria-label="Select prompt for analysis"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 text-white text-sm px-3 py-2 focus:outline-none focus:border-[color:var(--accent-border-strong)] mb-3"
              >
                <option value="">Select a prompt</option>
                {promptMapping.map((row) => (
                  <option key={row.prompt} value={row.prompt}>
                    {row.prompt}
                  </option>
                ))}
                {promptMapping.length === 0 &&
                  visiblePrompts.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
              </select>
              <p className="text-[10px] uppercase tracking-wider text-white/50 mb-2">
                Optional AI answer sample (improves accuracy)
              </p>
              <textarea
                value={answerSample}
                onChange={(e) => setAnswerSample(e.target.value)}
                rows={3}
                placeholder="Paste an AI-generated answer sample to improve analysis accuracy…"
                className="w-full rounded-lg border border-slate-700 bg-slate-950 text-white text-sm px-3 py-2.5 focus:outline-none focus:border-[color:var(--accent-border-strong)]"
              />
            </div>

            <div className="flex flex-col sm:flex-row gap-3 mb-4">
              <button
                type="button"
                onClick={() => runPromptExtraction('fast')}
                disabled={runningFastPass || runningDeepPass || !visiblePrompts.length}
                className="px-4 py-2.5 rounded-xl bg-[color:var(--accent-primary)] text-[#06231c] font-semibold hover:bg-[color:var(--accent-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition inline-flex items-center justify-center gap-2"
              >
                {runningFastPass ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Workflow className="w-4 h-4" />
                )}
                Run Fast Pass
              </button>
              <button
                type="button"
                onClick={() => runPromptExtraction('deep')}
                disabled={runningFastPass || runningDeepPass || !hasFastPassReport}
                className="px-4 py-2.5 rounded-xl bg-[color:var(--accent-primary)] text-[#06231c] font-semibold hover:bg-[color:var(--accent-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition inline-flex items-center justify-center gap-2"
              >
                {runningDeepPass ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Sparkles className="w-4 h-4" />
                )}
                Run Deep Pass
              </button>
            </div>

            {promptReport && (
              <PromptReportPanel
                report={promptReport}
                origin={promptReportOrigin}
                originDetail={promptReportOriginDetail}
              />
            )}
          </section>

          {/* ── 9. Generate Answer-Ready Content ─────────────────────────── */}
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <h2 className="text-sm font-bold text-white mb-1 flex items-center gap-2 uppercase tracking-wider">
              <WandSparkles className="w-4 h-4 ui-accent-text-strong" />
              Generate Answer-Ready Content
            </h2>
            <p className="text-xs text-white/45 mb-4">
              Build an answer pack optimized for the selected prompt. Maps to content blocks +
              schema type.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 mb-4">
              <select
                value={selectedPrompt}
                onChange={(e) => setSelectedPrompt(e.target.value)}
                aria-label="Select prompt for answer-ready content generation"
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 text-white text-sm px-3 py-2.5 focus:outline-none focus:border-[color:var(--accent-border-strong)]"
              >
                <option value="">Select a prompt</option>
                {promptMapping.map((row) => (
                  <option key={row.prompt} value={row.prompt}>
                    {row.prompt}
                  </option>
                ))}
                {promptMapping.length === 0 &&
                  visiblePrompts.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
              </select>
              <button
                type="button"
                onClick={handleGenerateAnswerPack}
                disabled={generatingPack || !selectedPrompt}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[color:var(--accent-primary)] to-[color:var(--accent-primary)] text-[#06231c] font-semibold hover:from-[color:var(--accent-primary-hover)] hover:to-[color:var(--accent-primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed transition inline-flex items-center gap-2 whitespace-nowrap"
              >
                {generatingPack ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <WandSparkles className="w-4 h-4" />
                )}
                Fix My Prompt Coverage
              </button>
            </div>

            {answerPack && (
              <div className="space-y-3">
                <div className="rounded-xl border ui-accent-border-soft ui-accent-bg-subtle p-3">
                  <p className="text-[10px] uppercase tracking-wider ui-accent-text font-bold mb-1">
                    Definition
                  </p>
                  <p className="text-sm text-white">{answerPack.definition.text}</p>
                </div>
                {answerPack.title && (
                  <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                    <p className="text-[10px] uppercase tracking-wider text-white/50 font-bold mb-1">
                      Page title
                    </p>
                    <p className="text-sm text-white font-semibold">{answerPack.title}</p>
                  </div>
                )}
                <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                  <p className="text-[10px] uppercase tracking-wider text-white/50 font-bold mb-2">
                    Optimization steps
                  </p>
                  <ol className="space-y-1">
                    {answerPack.optimization_steps.map((step, i) => (
                      <li key={i} className="text-[12px] text-white/80">
                        {i + 1}. {step}
                      </li>
                    ))}
                  </ol>
                </div>
                {answerPack.sections.length > 0 && (
                  <div className="rounded-xl border border-slate-700 bg-slate-950/60 p-3">
                    <p className="text-[10px] uppercase tracking-wider text-white/50 font-bold mb-2">
                      Content sections
                    </p>
                    <div className="space-y-2">
                      {answerPack.sections.map((s, i) => (
                        <div key={i}>
                          <p className="text-[12px] font-semibold text-white">{s.heading}</p>
                          <p className="text-[12px] text-white/65">{s.content}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <p className="text-[11px] text-white/35 px-1">
                  Use when: {answerPack.context_boundaries.use_when.join(' · ')}
                </p>
              </div>
            )}
          </section>

          {/* ── 10. Competitor & prompt map ───────────────────────────────── */}
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <h2 className="text-sm font-bold text-white mb-1 flex items-center gap-2 uppercase tracking-wider">
              <Globe className="w-4 h-4 ui-accent-text" />
              Competitor Citation Map
            </h2>
            <p className="text-xs text-white/45 mb-4">
              Your tracked competitors and their citation scores — compare against your own coverage
              gaps.
            </p>
            {userCompetitors.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-700 bg-slate-800/40 px-5 py-8 text-center">
                <p className="text-sm text-white/50 mb-2">No competitors tracked yet.</p>
                <p className="text-xs text-white/35 mb-4">
                  Add your direct competitors to map prompt displacement patterns against your
                  actual competitive landscape.
                </p>
                <Link
                  to="/app/competitors"
                  className="inline-flex items-center gap-1.5 rounded-lg bg-cyan-500/15 border border-cyan-500/30 px-4 py-2 text-xs font-semibold text-cyan-300 hover:bg-cyan-500/25 transition-colors"
                >
                  Add competitors →
                </Link>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-xs sm:text-sm text-white/75">
                  <thead className="text-left text-white/40 border-b border-slate-700">
                    <tr>
                      <th className="py-2 pr-4 text-[9px] font-bold uppercase tracking-widest">
                        Competitor
                      </th>
                      <th className="py-2 pr-4 text-[9px] font-bold uppercase tracking-widest">
                        Domain
                      </th>
                      <th className="py-2 text-[9px] font-bold uppercase tracking-widest">
                        Citation score
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {userCompetitors.map((c) => (
                      <tr key={c.id}>
                        <td className="py-2.5 pr-4 font-semibold text-white">
                          {c.label || c.domain}
                        </td>
                        <td className="py-2.5 pr-4 text-white/45">{c.domain}</td>
                        <td className="py-2.5">
                          {typeof c.latest_score === 'number' ? (
                            <span
                              className={`font-bold tabular-nums ${c.latest_score >= 70 ? 'text-emerald-400' : c.latest_score >= 45 ? 'text-amber-400' : 'text-rose-400'}`}
                            >
                              {c.latest_score}
                            </span>
                          ) : (
                            <span className="text-white/25 text-[11px]">Not yet scanned</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-3 text-xs text-white/30">
                  <Link to="/app/competitors" className="text-cyan-400 hover:underline">
                    Manage competitors
                  </Link>
                  {' · '}Run competitor scans to populate citation scores.
                </p>
              </div>
            )}
          </section>

          {/* ── 11. Next steps CTA ───────────────────────────────────────── */}
          <section className="rounded-2xl border border-slate-700 bg-slate-900 p-5">
            <h2 className="text-sm font-bold text-white mb-4 flex items-center gap-2 uppercase tracking-wider">
              Next Steps
            </h2>
            <div className="flex flex-wrap gap-3">
              <Link
                to={`/app/reverse-engineer?tool=model-diff&input=${encodeURIComponent(
                  promptReport?.optimized_prompt_rewrite || selectedPrompt || ''
                )}&secondary=${encodeURIComponent(identity?.business_name || '')}`}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border ui-accent-border-soft ui-accent-bg-soft ui-accent-text text-sm font-medium hover:bg-[color:var(--accent-bg-strong)] transition"
              >
                <Workflow className="w-4 h-4" /> Send to Reverse Engineer
              </Link>
              <Link
                to={`/app/citations?section=prompt-ledger&url=${encodeURIComponent(
                  normalizePublicUrlInput(urlInput.trim()) || ''
                )}`}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border ui-accent-border-soft ui-accent-bg-soft ui-accent-text text-sm font-medium hover:bg-[color:var(--accent-bg-strong)] transition"
              >
                <Eye className="w-4 h-4" /> Open AVCL Ledger Context
              </Link>
              <Link
                to="/app/answer-presence"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border ui-accent-border-soft ui-accent-bg-soft ui-accent-text text-sm font-medium hover:bg-[color:var(--accent-bg-strong)] transition"
              >
                <Globe className="w-4 h-4" /> Answer Presence <ArrowRight className="w-3 h-3" />
              </Link>
            </div>
          </section>
        </div>
      )}

      {/* ── Platform proof loop ───────────────────────────────────────────── */}
      <PlatformProofLoopCard />

      <PageQASection
        items={PROMPT_INTELLIGENCE_FAQ}
        heading="Understanding prompt intelligence for AI visibility"
        className="mt-6"
      />
    </div>
  );
}
