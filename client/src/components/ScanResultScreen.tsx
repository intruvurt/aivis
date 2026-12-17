/// <reference types="vite/client" />/**
/* ScanResultScreen — evidence-first audit results.
 *
 * Phase 1 truth layer:
 *  - Every section is rendered ONLY from real AnalysisResponse fields and is
 *    labeled with its data source via ProvenanceBadge (MEASURED / OBSERVED /
 *    STRUCTURAL / NOT YET MEASURED). Web-search-derived presence is never
 *    presented as AI-model citation data.
 *  - Per-platform scores carry ai_platform_basis from the audit worker:
 *    'measured' (live LLM probes), 'partial', or 'estimated' (readiness model).
 *  - The readiness-vs-citation gap card explains, in plain language, why a
 *    structurally strong site can still have weak observed citation coverage.
 */

import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CheckCircle2,
  AlertTriangle,
  RefreshCcw,
  Zap,
  ChevronDown,
  ChevronRight,
  Shield,
  ExternalLink,
  Share2,
  Check,
  ClipboardPaste,
  BookOpen,
  Eye,
  AlertCircle,
  Activity,
  Lock,
  ArrowRight,
  Globe,
  Terminal,
  TrendingUp,
  Cpu,
  Target,
  BarChart2,
  Clock,
  XCircle,
  Layers,
  LineChart,
  ShieldCheck,
  Link2,
  Server,
  X,
  Copy,
} from 'lucide-react';
import toast from 'react-hot-toast';
import type { AnalysisResponse } from '@aivis/shared-types';
import { getScoreBand } from '../utils/scoreUtils.js';
import ContentForensicsPanel from './ContentForensicsPanel.js';
import EntityProfilePanel from './EntityProfilePanel.js';
import EvidenceProof, { type EvidenceRecord } from './EvidenceProof.js';
import { ScrapedHeadingsPanel } from './AuditEvidencePanels.js';
import { apiFetch } from '../utils/api.js';
import CitationStatusPanel, { deriveCitationStatus } from './CitationStatusPanel.js';
import CitationEngineTrendChart from './CitationEngineTrendChart.js';
import ScoreDecayChart from './ScoreDecayChart.js';
import PromptIntelligenceTable, {
  classifyQueryIntent,
  type QueryIntelligenceRow,
  type ModelCitation,
} from './PromptIntelligenceTable.js';
import ProvenanceBadge, { platformBasisToProvenance } from './ui/ProvenanceBadge.js';
import { emitGrowthBrainEvent } from '../services/growthBrainService.js';
import {
  answerPresenceNotMeasured,
  measuredAnswerPresence,
} from '../utils/answerPresenceMeasurement.js';

// ─── Types ────────────────────────────────────────────────────────────────────

type Tier = 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';

interface Props {
  result: AnalysisResponse;
  tier: Tier;
  onRerunAudit?: () => void;
  auditId?: string;
  analyzedAt?: string;
  shareSlug?: string;
  shareMessage?: string;
  onboardingHintVisible?: boolean;
  onOnboardingNext?: () => void;
  onOnboardingDismiss?: () => void;
}

// ─── Utilities ────────────────────────────────────────────────────────────────

function getDomain(url: string): string {
  try {
    return new URL(url.startsWith('http') ? url : `https://${url}`).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function fmtTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/** Deterministic short hash for observed-row display ids (not a ledger pointer). */
function obsHash(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) - h + s.charCodeAt(i)) | 0;
  }
  return Math.abs(h).toString(16).padStart(8, '0').slice(0, 8);
}

// ─── Local sub-components ─────────────────────────────────────────────────────

const ENGINE_LABELS: Record<string, string> = {
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  claude: 'Claude',
  google_ai: 'Gemini',
};

const TIER_RANK: Record<Tier, number> = {
  observer: 0,
  starter: 1,
  alignment: 2,
  signal: 3,
  agency: 4,
  scorefix: 5,
};

function tierHasAccess(userTier: Tier, required: Tier): boolean {
  return TIER_RANK[userTier] >= TIER_RANK[required];
}

function ScoreRing({ score }: { score: number }) {
  const r = 54;
  const circ = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, score)) / 100;
  const color = score >= 75 ? '#22d3ee' : score >= 50 ? '#f59e0b' : '#ef4444';
  return (
    <div className="relative flex items-center justify-center w-36 h-36">
      <svg viewBox="0 0 120 120" className="absolute inset-0 w-full h-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="8" />
        <circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="8"
          strokeDasharray={`${circ * pct} ${circ}`}
          strokeLinecap="round"
        />
      </svg>
      <div className="relative text-center">
        <p className="text-4xl font-bold text-white leading-none">{score}</p>
        <p className="text-[10px] text-white/50 mt-1 uppercase tracking-widest">/ 100</p>
      </div>
    </div>
  );
}

function EngineChip({ name, score }: { name: string; score: number }) {
  const color = score >= 70 ? 'text-emerald-400' : score >= 40 ? 'text-amber-400' : 'text-red-400';
  return (
    <div className="flex flex-col gap-1 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
      <span className="text-[10px] text-white/50 uppercase tracking-wider">{name}</span>
      <span className={`text-lg font-semibold font-mono ${color}`}>{score}</span>
    </div>
  );
}

function SectionHead({
  icon: Icon,
  title,
  sub,
  badge,
}: {
  icon: React.ElementType;
  title: string;
  sub?: string;
  badge?: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center gap-3 mb-5">
      <div className="flex items-center justify-center w-8 h-8 rounded-lg border border-white/10 bg-white/[0.04]">
        <Icon className="h-4 w-4 text-white/60" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2.5 flex-wrap">
          <h2 className="text-base font-semibold tracking-tight text-white">{title}</h2>
          {badge}
        </div>
        {sub && <p className="text-xs text-white/45 mt-0.5">{sub}</p>}
      </div>
    </div>
  );
}

function GradeLetter({ grade }: { grade: string }) {
  const color =
    grade === 'A'
      ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10'
      : grade === 'B'
        ? 'text-cyan-300 border-cyan-500/30 bg-cyan-500/10'
        : grade === 'C'
          ? 'text-amber-300 border-amber-500/30 bg-amber-500/10'
          : grade === 'D'
            ? 'text-orange-300 border-orange-500/30 bg-orange-500/10'
            : 'text-red-300 border-red-500/30 bg-red-500/10';
  return (
    <span
      className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border font-bold text-sm ${color}`}
    >
      {grade}
    </span>
  );
}

function StatTile({
  label,
  value,
  suffix,
  tone = 'default',
}: {
  label: string;
  value: string | number;
  suffix?: string;
  tone?: 'default' | 'good' | 'bad';
}) {
  const valColor =
    tone === 'good' ? 'text-emerald-300' : tone === 'bad' ? 'text-red-300' : 'text-white';
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3">
      <p className="text-[10px] uppercase tracking-widest text-white/40">{label}</p>
      <p className={`text-2xl font-bold font-mono mt-1 leading-none ${valColor}`}>
        {value}
        {suffix && <span className="text-xs text-white/40 font-normal ml-1">{suffix}</span>}
      </p>
    </div>
  );
}

function TierGate({
  requiredTier,
  userTier,
  feature,
  description,
  price,
}: {
  requiredTier: Tier;
  userTier: Tier;
  feature: string;
  description: string;
  price?: string;
}) {
  const { t } = useTranslation();
  if (tierHasAccess(userTier, requiredTier)) return null;
  return (
    <div className="rounded-2xl border border-amber-500/25 bg-gradient-to-br from-amber-950/20 to-transparent p-5 flex flex-col sm:flex-row items-start sm:items-center gap-4">
      <div className="flex items-center justify-center w-9 h-9 rounded-xl border border-amber-500/30 bg-amber-500/10 shrink-0">
        <Lock className="h-4 w-4 text-amber-400" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-1.5 mb-1">
          <span className="text-[9px] uppercase tracking-widest text-amber-500/70 font-bold">
            {requiredTier.toUpperCase()} PLAN
          </span>
        </div>
        <p className="text-sm font-semibold text-white/90">{feature}</p>
        <p className="text-xs text-white/45 mt-0.5 leading-relaxed">{description}</p>
      </div>
      <a
        href="/pricing"
        className="flex items-center gap-1.5 shrink-0 rounded-xl bg-amber-500 hover:bg-amber-400 text-black px-4 py-2 text-xs font-bold transition-colors"
      >
        {t('tierGate.unlock', 'Unlock')}
        {price ? ` · ${price}` : ''} <ArrowRight className="h-3.5 w-3.5" />
      </a>
    </div>
  );
}

// ─── Motion variants ──────────────────────────────────────────────────────────

const containerVariants = {
  hidden: { opacity: 0 },
  show: {
    opacity: 1,
    transition: { staggerChildren: 0.06, delayChildren: 0.04 },
  },
};

const cardVariants = {
  hidden: { opacity: 0, y: 24, scale: 0.97 },
  show: {
    opacity: 1,
    y: 0,
    scale: 1,
    transition: { type: 'spring' as const, stiffness: 110, damping: 20 },
  },
};

// ─── ImpactSummary ────────────────────────────────────────────────────────────
// "Why this matters" conversion hook — derives impact narrative from real fields.
function ImpactSummary({
  score,
  observedCitation,
  recommendations,
  hardBlockers,
  apMentionsFound,
  apQueriesTested,
  topCompetitorDomain,
}: {
  score: number;
  observedCitation: number | null;
  recommendations: AnalysisResponse['recommendations'];
  hardBlockers?: string[];
  apMentionsFound?: number;
  apQueriesTested?: number;
  topCompetitorDomain?: string;
}) {
  const highRecs = recommendations?.filter((r: any) => r.priority === 'high') ?? [];
  const citationRate = observedCitation !== null ? observedCitation : null;
  const gap = citationRate !== null ? score - citationRate : null;
  const immediateActions = highRecs.slice(0, 4);
  const totalImpact = highRecs.reduce(
    (s: number, r: any) => s + (r.estimated_score_improvement ?? 0),
    0
  );
  const projectedScore = Math.min(100, score + totalImpact);

  return (
    <div className="rounded-3xl border border-white/10 bg-gradient-to-br from-[#0f1117] to-[#0a0c0f] overflow-hidden">
      <div className="px-4 sm:px-8 pt-7 pb-5 border-b border-white/6">
        <div className="flex items-center gap-3 mb-2">
          <Target className="h-4 w-4 text-cyan-400/70" />
          <h2 className="text-base font-semibold text-white">Interpretation Failure Profile</h2>
        </div>
        <p className="text-sm text-white/50 leading-relaxed max-w-3xl">
          {citationRate !== null && gap !== null && gap >= 20 ? (
            <>
              Extraction Risk Index: <span className="text-white font-semibold">{score}/100</span>.
              Observed citation rate across tested queries:{' '}
              <span className="text-red-400 font-semibold">{citationRate}%</span>. That{' '}
              <span className="text-amber-300 font-semibold">{gap}-point gap</span> indicates a
              Retrieval Authority failure - AI models parse your structure but resolve to
              competitors with stronger entity grounding trust signals.
              {topCompetitorDomain && (
                <> {topCompetitorDomain} is being substituted in your place.</>
              )}
            </>
          ) : citationRate !== null ? (
            <>
              Extraction Risk Index (<span className="text-white font-semibold">{score}/100</span>)
              aligns with observed citation rate (
              <span className="text-emerald-400 font-semibold">{citationRate}%</span>). Priority:
              expand Answer Stability and Citation Reliability across query types and model
              families.
            </>
          ) : (
            <>
              Extraction Risk Index: <span className="text-white font-semibold">{score}/100</span>.
              Run a live citation probe to measure actual model citation rates and surface
              Substitution Risk evidence.
            </>
          )}
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-white/6">
        {/* Left: Actions */}
        <div className="p-6 space-y-3">
          <p className="text-[10px] uppercase tracking-widest text-white/30 mb-4">
            Semantic remediation targets
          </p>
          {hardBlockers && hardBlockers.length > 0 && (
            <div className="rounded-xl border border-red-500/25 bg-red-500/[0.06] px-4 py-3">
              <div className="flex items-center gap-2 mb-1">
                <XCircle className="h-3.5 w-3.5 text-red-400 shrink-0" />
                <span className="text-[10px] font-bold uppercase tracking-widest text-red-400/80">
                  Hard blockers
                </span>
              </div>
              {hardBlockers.slice(0, 2).map((b: string, i: number) => (
                <p key={i} className="text-xs text-red-300/70 leading-relaxed mt-1">
                  {b}
                </p>
              ))}
            </div>
          )}
          {immediateActions.map((rec: any, i: number) => (
            <div key={i} className="flex items-start gap-3">
              <span className="w-5 h-5 rounded-full border border-white/20 flex items-center justify-center text-[10px] text-white/50 shrink-0 mt-0.5">
                {i + 1}
              </span>
              <div>
                <p className="text-sm font-medium text-white/80">{rec.title}</p>
                {rec.estimated_score_improvement && (
                  <span className="text-[10px] text-emerald-400/70">
                    +{rec.estimated_score_improvement} pts risk reduction
                  </span>
                )}
              </div>
            </div>
          ))}
          {immediateActions.length === 0 && (
            <p className="text-sm text-white/40">
              Run a full audit to generate prioritized actions.
            </p>
          )}
        </div>

        {/* Right: Metrics */}
        <div className="p-6 flex flex-col justify-between">
          <p className="text-[10px] uppercase tracking-widest text-white/30 mb-4">
            Evidence-backed projections
          </p>
          <div className="space-y-4">
            {apQueriesTested !== undefined && (
              <div className="flex justify-between items-center">
                <span className="text-xs text-white/45">AI searches tested</span>
                <span className="text-sm font-mono font-bold text-white">{apQueriesTested}</span>
              </div>
            )}
            {apMentionsFound !== undefined && apQueriesTested !== undefined && (
              <div className="flex justify-between items-center">
                <span className="text-xs text-white/45">You appeared in</span>
                <span
                  className={`text-sm font-mono font-bold ${apMentionsFound === 0 ? 'text-red-400' : 'text-white'}`}
                >
                  {apMentionsFound} / {apQueriesTested}
                </span>
              </div>
            )}
            {totalImpact > 0 && (
              <div className="flex justify-between items-center border-t border-white/6 pt-4">
                <span className="text-xs text-white/45">Projected Outcome (post score-fix)</span>
                <div className="text-right">
                  <span className="text-sm font-mono font-bold text-emerald-400">
                    {projectedScore}/100
                  </span>
                  <span className="text-[10px] text-emerald-400/50 ml-1.5">+{totalImpact} pts</span>
                </div>
              </div>
            )}
          </div>
          <a
            href="#roadmap"
            className="mt-5 flex items-center gap-1.5 text-xs text-cyan-400/70 hover:text-cyan-300 transition-colors font-medium"
          >
            See phased Score-Fix roadmap <ArrowRight className="h-3 w-3" />
          </a>
        </div>
      </div>
    </div>
  );
}

// ─── EvidenceCards ─────────────────────────────────────────────────────────────
// Shows cited and not-cited evidence from answer_presence.evidence.
function EvidenceCards({
  evidence,
  gaps,
  tier,
  userTier,
  platformBasis,
}: {
  evidence: AnalysisResponse['answer_presence'] extends infer A
    ? A extends { evidence: infer E }
      ? E
      : never
    : never;
  gaps: AnalysisResponse['answer_presence'] extends infer A
    ? A extends { gaps: infer G }
      ? G
      : never
    : never;
  tier: Tier;
  userTier: Tier;
  platformBasis?: string;
}) {
  const [expandedCited, setExpandedCited] = useState(false);
  const [expandedGaps, setExpandedGaps] = useState(false);

  const cited = ((evidence ?? []) as any[]).filter((e: any) => e.mentioned);
  const notCited = ((evidence ?? []) as any[]).filter((e: any) => !e.mentioned);
  const visibleCited = expandedCited ? cited : cited.slice(0, 3);
  const visibleGapsArray = Array.isArray(gaps)
    ? expandedGaps
      ? (gaps as any[])
      : (gaps as any[]).slice(0, 3)
    : [];
  const visibleGaps = visibleGapsArray;
  const hasLiveData = tierHasAccess(userTier, 'alignment');

  return (
    <div className="space-y-5">
      {/* Cited evidence */}
      {cited.length > 0 && (
        <div className="rounded-3xl border border-emerald-500/15 bg-emerald-950/10 overflow-hidden">
          <div className="flex items-center justify-between px-4 sm:px-8 py-5 border-b border-emerald-500/10">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-semibold text-white">
                {cited.length} Web Search Mentions
              </h3>
              <ProvenanceBadge source="observed" compact />
            </div>
            <span className="text-[10px] text-emerald-400/60 font-mono uppercase tracking-widest">
              evidence-backed
            </span>
          </div>
          <div className="divide-y divide-emerald-500/8">
            {visibleCited.map(
              (
                ev: {
                  query: string;
                  snippet?: string;
                  citation_strength: number;
                  search_identifier?: string;
                  source: string;
                  position?: number;
                  competitor_sources?: string[];
                  mentioned: boolean;
                },
                i: number
              ) => (
                <div key={i} className="px-4 sm:px-8 py-5">
                  <div className="flex flex-col sm:flex-row sm:items-start gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-2">
                        <span className="text-[9px] uppercase tracking-widest text-emerald-500/60 font-bold">
                          Query
                        </span>
                        {ev.position && (
                          <span className="text-[9px] text-white/35 font-mono">
                            Position #{ev.position}
                          </span>
                        )}
                      </div>
                      <p className="text-sm font-medium text-white/85 mb-2">
                        &ldquo;{ev.query}&rdquo;
                      </p>
                      {ev.snippet && (
                        <p className="text-xs text-white/50 leading-relaxed border-l-2 border-emerald-500/30 pl-3">
                          {(() => {
                            const s = String(ev.snippet ?? '');
                            return (
                              <>
                                &ldquo;{s.slice(0, 200)}
                                {s.length > 200 ? '…' : ''}&rdquo;
                              </>
                            );
                          })()}
                        </p>
                      )}
                    </div>
                    <div className="flex flex-col gap-1.5 text-right shrink-0">
                      <span className="text-[10px] text-white/35 font-mono">
                        {ev.search_identifier ?? ev.source}
                      </span>
                      <div className="flex items-center gap-1.5 justify-end">
                        <span className="text-[10px] text-emerald-400/70">
                          rank #{ev.position ?? '—'} ·{' '}
                          {ev.citation_strength != null
                            ? `${Math.round(ev.citation_strength * 100)}%`
                            : '—'}{' '}
                          signal
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )
            )}
          </div>
          {cited.length > 3 && (
            <button
              type="button"
              onClick={() => setExpandedCited((v) => !v)}
              className="w-full px-4 sm:px-8 py-3.5 border-t border-emerald-500/10 text-xs text-emerald-400/60 hover:text-emerald-300 transition-colors text-left"
            >
              {expandedCited ? 'Show less' : `Show ${cited.length - 3} more citations →`}
            </button>
          )}
        </div>
      )}

      {/* Missing citations / gaps — uses quality-gated gaps array (retrieval failures excluded) */}
      {Array.isArray(gaps) && (gaps as any[]).length > 0 && (
        <div className="rounded-3xl border border-red-500/15 bg-red-950/10 overflow-hidden">
          <div className="flex items-center justify-between px-4 sm:px-8 py-5 border-b border-red-500/10">
            <div className="flex items-center gap-3">
              <XCircle className="h-4 w-4 text-red-400" />
              <h3 className="text-sm font-semibold text-white">
                {(gaps as any[]).length}{' '}
                {platformBasis === 'measured' ? 'Citation' : 'Search Visibility'}{' '}
                {(gaps as any[]).length === 1 ? 'Gap' : 'Gaps'}
              </h3>
            </div>
            <span className="text-[10px] text-red-400/60 font-mono uppercase tracking-widest">
              requires action
            </span>
          </div>
          <div className="divide-y divide-red-500/8">
            {visibleGapsArray.map((gap: any, i: number) => (
              <div key={i} className="px-4 sm:px-8 py-5">
                <div className="flex items-center gap-2 mb-2">
                  <span className="text-[9px] uppercase tracking-widest text-red-500/60 font-bold">
                    {gap.type === 'entity_clarity'
                      ? 'Entity Visibility'
                      : gap.type === 'citation'
                        ? 'Citation Gap'
                        : gap.type === 'authority'
                          ? 'Authority Gap'
                          : gap.type === 'content'
                            ? 'Content Gap'
                            : gap.type.replace(/_/g, ' ')}
                  </span>
                </div>
                {gap.query && (
                  <p className="text-sm font-medium text-white/75 mb-2">
                    &ldquo;{gap.query}&rdquo;
                  </p>
                )}
                <p className="text-xs text-white/50 leading-relaxed mb-3">{gap.description}</p>
                {gap.dominant_sources && gap.dominant_sources.length > 0 && (
                  <div className="flex flex-wrap gap-1 mb-3">
                    <span className="text-[10px] text-white/30 mr-1">
                      Competitors cited instead:
                    </span>
                    {gap.dominant_sources.slice(0, 3).map((src: string) => (
                      <span
                        key={src}
                        className="px-2 py-0.5 rounded-full border border-red-500/20 bg-red-500/[0.04] text-[10px] text-red-300/60"
                      >
                        {src}
                      </span>
                    ))}
                  </div>
                )}
                <div className="flex items-start gap-2 rounded-lg border border-emerald-500/15 bg-emerald-950/15 px-3 py-2">
                  <ArrowRight className="h-3.5 w-3.5 text-emerald-400/70 shrink-0 mt-px" />
                  <p className="text-xs text-emerald-300/75 leading-relaxed">{gap.action}</p>
                </div>
              </div>
            ))}
          </div>
          {((gaps as any[])?.length ?? 0) > 3 && (
            <button
              type="button"
              onClick={() => setExpandedGaps((v) => !v)}
              className="w-full px-4 sm:px-8 py-3.5 border-t border-red-500/10 text-xs text-red-400/60 hover:text-red-300 transition-colors text-left"
            >
              {expandedGaps
                ? 'Show less'
                : `Show ${((gaps as any[])?.length ?? 0) - 3} more gaps →`}
            </button>
          )}

          {!hasLiveData && (
            <div className="px-4 sm:px-8 pb-6">
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/[0.04] px-4 py-3">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-xs text-amber-300/75 leading-relaxed">
                    <span className="font-semibold text-amber-300/90">
                      AI citation testing is a cost intensive feature that require at minimum,
                      Alignment tier.
                    </span>{' '}
                    Live per-model citation rates (ChatGPT, Perplexity, Claude, Gemini) unlocked
                    when you upgrade subscription. Web search presence above is real.
                  </p>
                  <a
                    href="/pricing?tier=alignment&confirm=1"
                    className="shrink-0 mt-0.5 text-[11px] font-bold text-amber-400 hover:text-amber-300 transition-colors whitespace-nowrap"
                  >
                    Unlock Citation Testing→
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── RecommendedNextStep ───────────────────────────────────────────────────────
// Own-product conversion surface for the audit-completion (summary) view. Picks the
// single most relevant next tier/product for the user's current tier + audit state.
// Every feature claim is grounded in shared/billing/plans.ts (alignment = live
// per-model probes; agency/scorefix = githubAutofixPr; signal = multiModelValidation
// + apiAccess). Returns null when there is nothing honest to upsell (top tiers, or
// no actionable signal) — never a fake nudge.
function RecommendedNextStep({
  tier,
  ap,
}: {
  tier: Tier;
  ap: AnalysisResponse['answer_presence'];
}) {
  const rank = TIER_RANK[tier];
  const gapCount = ap?.gaps?.length ?? 0;

  type Rec = { headline: string; body: string; cta: string; href: string; Icon: typeof Zap };
  let rec: Rec | null = null;

  if (rank < TIER_RANK.alignment) {
    // observer/starter: scores are readiness estimates — the defining value is live measurement.
    rec = {
      headline: 'Measure live extraction across model families',
      body: 'Your diagnostic is from structural signals. Alignment runs live probes across ChatGPT, Perplexity, Claude and Gemini to measure actual citation rates — per model, with hash-locked evidence records.',
      cta: 'Unlock live probes',
      href: '/pricing?tier=alignment&confirm=1',
      Icon: Cpu,
    };
  } else if (gapCount > 0 && !tierHasAccess(tier, 'agency')) {
    // alignment/signal with open gaps: move from diagnosis to automated fixing.
    rec = {
      headline: `Deploy semantic remediation for ${gapCount} active failure ${gapCount === 1 ? 'class' : 'classes'}`,
      body: 'Score Fix generates precision semantic repairs targeting the specific failure classes above and opens a GitHub pull request you can review and merge. One-time — no subscription.',
      cta: 'Deploy semantic repair',
      href: '/pricing',
      Icon: Zap,
    };
  } else if (rank === TIER_RANK.alignment) {
    // alignment with no open gaps: deepen confidence with cross-model consensus + API.
    rec = {
      headline: 'Multi-model consensus validation',
      body: 'Signal adds Triple-Check consensus across model families and API access — verify interpretation consistency across engines and wire AiVIS into your evidence pipeline.',
      cta: 'Explore Signal',
      href: '/pricing?tier=signal&confirm=1',
      Icon: TrendingUp,
    };
  }

  if (!rec) return null;
  const { Icon } = rec;

  return (
    <section className="rounded-3xl border border-cyan-500/20 bg-gradient-to-br from-cyan-500/[0.06] via-transparent to-transparent p-6">
      <div className="flex items-start gap-4">
        <div className="rounded-2xl bg-cyan-500/12 p-3 shrink-0">
          <Icon className="h-5 w-5 text-cyan-300" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[10px] uppercase tracking-[0.16em] text-cyan-300/60 font-semibold mb-1.5">
            Recommended next step
          </p>
          <h3 className="text-lg font-semibold tracking-tight text-white">{rec.headline}</h3>
          <p className="mt-1.5 text-sm text-white/55 leading-relaxed">{rec.body}</p>
          <a
            href={rec.href}
            className="inline-flex items-center gap-1.5 mt-4 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/25 px-4 py-2 text-sm font-semibold text-cyan-200 transition-colors"
          >
            {rec.cta} <ArrowRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </section>
  );
}

// ─── PhasedRoadmap ─────────────────────────────────────────────────────────────
// Groups recommendations into Phase 1/2/3 with real impact data.
function PhasedRoadmap({
  recommendations,
  tier,
  userTier,
  evidenceRecords,
}: {
  recommendations: AnalysisResponse['recommendations'];
  tier: Tier;
  userTier: Tier;
  evidenceRecords?: EvidenceRecord[];
}) {
  const [expandedIdx, setExpandedIdx] = useState<Set<string>>(new Set());
  const [proofCopied, setProofCopied] = useState<string | null>(null);

  const phases = useMemo(() => {
    const recs = recommendations ?? [];
    const high = recs.filter((r: any) => r.priority === 'high');
    const medium = recs.filter((r: any) => r.priority === 'medium');
    const low = recs.filter((r: any) => r.priority === 'low');
    const total = recs.length || 1;
    return [
      {
        label: 'Phase 1: Immediate (1–3 days)',
        color: 'red',
        items: high,
        impactPct: Math.round((high.length / total) * 100),
      },
      {
        label: 'Phase 2: Short-term (1 week)',
        color: 'amber',
        items: medium,
        impactPct: Math.round((medium.length / total) * 100),
      },
      {
        label: 'Phase 3: Medium-term (2–4 weeks)',
        color: 'slate',
        items: low,
        impactPct: Math.round((low.length / total) * 100),
      },
    ].filter((p: any) => p.items.length > 0);
  }, [recommendations]);

  const toggle = (key: string) => {
    setExpandedIdx((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const copyFix = (content: string, key: string) => {
    navigator.clipboard.writeText(content).then(() => {
      setProofCopied(key);
      toast.success('Fix copied');
      setTimeout(() => setProofCopied((k) => (k === key ? null : k)), 2000);
    });
  };

  return (
    <div
      id="roadmap"
      className="rounded-3xl border border-white/10 bg-white/[0.015] overflow-hidden"
    >
      <div className="px-4 sm:px-8 pt-7 pb-5 border-b border-white/6">
        <div className="flex items-center gap-3 mb-1">
          <Layers className="h-4 w-4 text-white/40" />
          <h2 className="text-base font-semibold text-white">Remediation Roadmap</h2>
          <ProvenanceBadge source="structural" />
        </div>
        <p className="text-xs text-white/35">
          Ordered by impact. Each fix is tied to evidence found on your page.
        </p>
      </div>

      <div className="p-4 sm:p-8 space-y-8">
        {phases.map((phase: any) => {
          const barColor =
            phase.color === 'red' ? '#ef4444' : phase.color === 'amber' ? '#f59e0b' : '#64748b';
          return (
            <div key={phase.label}>
              <div className="flex items-center gap-3 mb-3">
                <span
                  className="text-[11px] font-bold uppercase tracking-widest"
                  style={{ color: barColor }}
                >
                  {phase.label}
                </span>
                <div className="flex-1 h-px bg-white/6" />
                <span className="text-[10px] text-white/30">{phase.impactPct}% impact</span>
              </div>
              <div className="space-y-2">
                {phase.items.map((rec: any, i: number) => {
                  const key = `${phase.color}-${i}`;
                  const open = expandedIdx.has(key);
                  return (
                    <div
                      key={key}
                      className="rounded-2xl border border-white/10 bg-white/[0.02] overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() => toggle(key)}
                        className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-white/[0.02] transition-colors"
                      >
                        {open ? (
                          <ChevronDown className="h-4 w-4 text-white/40 shrink-0" />
                        ) : (
                          <ChevronRight className="h-4 w-4 text-white/40 shrink-0" />
                        )}
                        <span className="text-sm font-medium text-white/85 flex-1 min-w-0 truncate">
                          {rec.title}
                        </span>
                        {rec.verification_status === 'verified' && (
                          <span className="flex items-center gap-1 text-[10px] text-emerald-300/80 shrink-0">
                            <CheckCircle2 className="h-3 w-3" /> verified
                          </span>
                        )}
                        {rec.estimated_score_improvement && (
                          <span className="text-[10px] font-mono text-emerald-400/60 shrink-0">
                            +{rec.estimated_score_improvement} pts
                          </span>
                        )}
                        {rec.impact && (
                          <span className="text-[10px] font-mono text-white/35 shrink-0 hidden sm:inline">
                            {rec.impact}
                          </span>
                        )}
                      </button>
                      {open && (
                        <div className="px-5 pb-5 pt-1 space-y-3 border-t border-white/8">
                          <p className="text-sm text-white/65 leading-relaxed">{rec.description}</p>
                          {rec.implementation && (
                            <p className="text-xs text-white/45 leading-relaxed">
                              <span className="uppercase tracking-wider text-[9px] text-white/25 mr-1.5">
                                How
                              </span>
                              {rec.implementation}
                            </p>
                          )}
                          {rec.suggested_content && (
                            <div className="rounded-xl border border-white/10 bg-[#0d1014] p-3.5">
                              <div className="flex items-center justify-between mb-2">
                                <p className="text-[9px] uppercase tracking-widest text-white/35">
                                  Copy-paste fix
                                </p>
                                <button
                                  type="button"
                                  onClick={() => copyFix(rec.suggested_content!, key)}
                                  className="flex items-center gap-1 text-[10px] text-white/50 hover:text-white transition-colors"
                                >
                                  {proofCopied === key ? (
                                    <>
                                      <Check className="h-3 w-3 text-emerald-400" /> Copied
                                    </>
                                  ) : (
                                    <>
                                      <ClipboardPaste className="h-3 w-3" /> Copy
                                    </>
                                  )}
                                </button>
                              </div>
                              <pre className="text-[11px] font-mono text-white/70 whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
                                {rec.suggested_content}
                              </pre>
                            </div>
                          )}
                          {Array.isArray(rec.evidence_ids) && rec.evidence_ids.length > 0 && (
                            <div className="space-y-1.5">
                              <p className="text-[9px] uppercase tracking-widest text-white/35">
                                Evidence collected
                              </p>
                              <EvidenceProof ids={rec.evidence_ids} records={evidenceRecords} />
                            </div>
                          )}
                          {rec.brag_id && (
                            <span className="text-[10px] font-mono text-white/25">
                              BRAG {rec.brag_id.slice(0, 14)}…
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
        {(!recommendations || recommendations.length === 0) && (
          <p className="text-sm text-white/40 text-center py-8">
            No recommendations generated yet. Run a full audit to populate this section.
          </p>
        )}
      </div>
    </div>
  );
}

// ─── TechnicalSEOPanel ────────────────────────────────────────────────────────
// Surfaces Geekflare-derived technical SEO signals: backlinks, mixed content,
// Lighthouse scores, TLS, load time, broken links.

type GF = NonNullable<AnalysisResponse['geekflare']>;

function seoScoreColor(score: number): string {
  if (score >= 80) return '#22d3ee';
  if (score >= 50) return '#f59e0b';
  return '#ef4444';
}

function statusDot(ok: boolean) {
  return ok ? (
    <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 shrink-0" />
  ) : (
    <span className="inline-block w-2 h-2 rounded-full bg-red-400 shrink-0" />
  );
}

function TechnicalSEOPanel({ gf }: { gf: GF }) {
  const lh = gf.lighthouse;
  const lt = gf.loadtime;
  const tls = gf.tls;
  const bl = gf.broken_links;
  const mc = gf.mixed_content;
  const bk = gf.backlinks;

  // Only render if we have at least one meaningful signal
  const hasAny = lh || lt || tls || bl !== undefined || mc !== undefined || bk;
  if (!hasAny) return null;

  return (
    <div className="rounded-3xl border border-white/10 bg-white/[0.015] overflow-hidden">
      <div className="px-4 sm:px-8 pt-7 pb-5 border-b border-white/6">
        <div className="flex items-center gap-3 mb-1">
          <Server className="h-4 w-4 text-white/40" />
          <h2 className="text-base font-semibold text-white">Technical SEO Signals</h2>
          <ProvenanceBadge source="observed" />
        </div>
        <p className="text-xs text-white/35">
          Live technical health from Geekflare — Lighthouse, load time, TLS, security, and backlink
          authority.
        </p>
      </div>

      <div className="divide-y divide-white/6">
        {/* Lighthouse scores */}
        {lh && (
          <div className="px-4 sm:px-8 py-5">
            <p className="text-xs font-semibold text-white/50 uppercase tracking-wider mb-4">
              Lighthouse
            </p>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {(
                [
                  ['Performance', lh.performance],
                  ['SEO', lh.seo],
                  ['Accessibility', lh.accessibility],
                  ['Best Practices', lh.best_practices],
                ] as [string, number | undefined][]
              ).map(([label, val]: [string, number | undefined]) => {
                if (val === undefined) return null;
                const color = seoScoreColor(val);
                return (
                  <div
                    key={label}
                    className="flex flex-col items-center p-3 rounded-2xl border border-white/6 bg-white/[0.02]"
                  >
                    <span className="text-2xl font-black font-mono leading-none" style={{ color }}>
                      {val}
                    </span>
                    <span className="text-[10px] text-white/35 mt-1 text-center">{label}</span>
                  </div>
                );
              })}
            </div>
            {/* Core Web Vitals if present */}
            {(lh.largest_contentful_paint_ms || lh.total_blocking_time_ms) && (
              <div className="mt-3 flex flex-wrap gap-3">
                {lh.largest_contentful_paint_ms ? (
                  <span className="text-[11px] text-white/40 bg-white/[0.04] px-2.5 py-1 rounded-lg">
                    LCP {(lh.largest_contentful_paint_ms / 1000).toFixed(1)}s
                  </span>
                ) : null}
                {lh.total_blocking_time_ms ? (
                  <span className="text-[11px] text-white/40 bg-white/[0.04] px-2.5 py-1 rounded-lg">
                    TBT {lh.total_blocking_time_ms}ms
                  </span>
                ) : null}
                {lh.cumulative_layout_shift !== undefined ? (
                  <span className="text-[11px] text-white/40 bg-white/[0.04] px-2.5 py-1 rounded-lg">
                    CLS {Number(lh.cumulative_layout_shift).toFixed(3)}
                  </span>
                ) : null}
              </div>
            )}
          </div>
        )}

        {/* Load time + TLS row */}
        {(lt || tls) && (
          <div className="px-4 sm:px-8 py-5">
            <p className="text-xs font-semibold text-white/50 uppercase tracking-wider mb-4">
              Network &amp; Security
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {lt && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-2">
                    <Clock className="h-3.5 w-3.5 text-white/30" />
                    <span className="text-xs text-white/60 font-medium">Load time</span>
                  </div>
                  <span
                    className={`text-lg font-black font-mono ${(lt.ttfb_ms ?? 9999) > 2000 ? 'text-red-400' : (lt.ttfb_ms ?? 9999) > 800 ? 'text-amber-400' : 'text-emerald-400'}`}
                  >
                    {lt.ttfb_ms}ms TTFB
                  </span>
                  {lt.http_status && (
                    <span className="text-[10px] text-white/30">HTTP {lt.http_status}</span>
                  )}
                </div>
              )}
              {tls && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center gap-2">
                    <Lock className="h-3.5 w-3.5 text-white/30" />
                    <span className="text-xs text-white/60 font-medium">TLS certificate</span>
                  </div>
                  <div className="flex items-center gap-2">
                    {statusDot(!!tls.valid)}
                    <span
                      className={`text-sm font-semibold ${tls.valid ? 'text-emerald-400' : 'text-red-400'}`}
                    >
                      {tls.valid ? 'Valid' : 'Invalid'}
                    </span>
                  </div>
                  {tls.days_remaining !== undefined && (
                    <span className="text-[10px] text-white/30">
                      {tls.protocol} · {tls.days_remaining}d remaining
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Mixed content */}
        {mc !== undefined && (
          <div className="px-4 sm:px-8 py-5">
            <div className="flex items-start justify-between gap-4">
              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-2">
                  <Shield className="h-3.5 w-3.5 text-white/30" />
                  <span className="text-xs text-white/60 font-medium">
                    Mixed content (HTTP on HTTPS)
                  </span>
                </div>
                <div className="flex items-center gap-2 mt-1">
                  {statusDot(!mc.has_mixed_content)}
                  <span
                    className={`text-sm font-semibold ${mc.has_mixed_content ? 'text-red-400' : 'text-emerald-400'}`}
                  >
                    {mc.has_mixed_content
                      ? `${mc.insecure_count} insecure resource${mc.insecure_count !== 1 ? 's' : ''}`
                      : 'Clean — all resources HTTPS'}
                  </span>
                </div>
                {mc.has_mixed_content && mc.insecure_urls && mc.insecure_urls.length > 0 && (
                  <div className="mt-2 flex flex-col gap-1">
                    {mc.insecure_urls.slice(0, 3).map((u: string, i: number) => (
                      <span
                        key={i}
                        className="text-[10px] text-red-400/60 font-mono truncate max-w-xs"
                      >
                        {u}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Broken links */}
        {bl !== undefined && (bl.total_checked ?? 0) > 0 && (
          <div className="px-4 sm:px-8 py-5">
            <div className="flex items-center gap-2 mb-1">
              <XCircle className="h-3.5 w-3.5 text-white/30" />
              <span className="text-xs text-white/60 font-medium">Broken links</span>
            </div>
            <div className="flex items-center gap-2">
              {statusDot((bl.broken_count ?? 0) === 0)}
              <span
                className={`text-sm font-semibold ${(bl.broken_count ?? 0) > 0 ? 'text-red-400' : 'text-emerald-400'}`}
              >
                {bl.broken_count === 0
                  ? `No broken links (${bl.total_checked} checked)`
                  : `${bl.broken_count} broken out of ${bl.total_checked} checked`}
              </span>
            </div>
          </div>
        )}

        {/* Backlink authority */}
        {bk && (
          <div className="px-4 sm:px-8 py-5">
            <p className="text-xs font-semibold text-white/50 uppercase tracking-wider mb-4">
              Backlink Authority
            </p>
            <div className="flex flex-wrap gap-4 items-start">
              <div className="flex flex-col">
                <span className="text-2xl font-black font-mono text-white/90">
                  {(bk.referring_domains ?? 0).toLocaleString()}
                </span>
                <span className="text-[10px] text-white/35 mt-0.5">
                  referring domains{bk.is_estimate ? ' (estimate)' : ''}
                </span>
              </div>
              {bk.total_backlinks !== undefined && (
                <div className="flex flex-col">
                  <span className="text-2xl font-black font-mono text-white/90">
                    {bk.total_backlinks.toLocaleString()}
                  </span>
                  <span className="text-[10px] text-white/35 mt-0.5">total backlinks</span>
                </div>
              )}
              {bk.domain_rank !== undefined && (
                <div className="flex flex-col">
                  <span
                    className="text-2xl font-black font-mono"
                    style={{ color: seoScoreColor(bk.domain_rank) }}
                  >
                    {bk.domain_rank}
                  </span>
                  <span className="text-[10px] text-white/35 mt-0.5">domain rank</span>
                </div>
              )}
            </div>
            {bk.follow_links !== undefined && (
              <div className="mt-3 flex gap-3">
                <span className="text-[11px] text-white/40 bg-white/[0.04] px-2.5 py-1 rounded-lg">
                  {bk.follow_links.toLocaleString()} follow
                </span>
                <span className="text-[11px] text-white/40 bg-white/[0.04] px-2.5 py-1 rounded-lg">
                  {(bk.nofollow_links ?? 0).toLocaleString()} nofollow
                </span>
              </div>
            )}
            {bk.sample_domains && bk.sample_domains.length > 0 && (
              <div className="mt-3">
                <p className="text-[10px] text-white/30 mb-1.5">Sample referring domains</p>
                <div className="flex flex-wrap gap-1.5">
                  {bk.sample_domains.slice(0, 8).map((d: string, i: number) => (
                    <span
                      key={i}
                      className="text-[10px] text-white/50 bg-white/[0.04] border border-white/6 px-2 py-0.5 rounded-md flex items-center gap-1"
                    >
                      <Link2 className="h-2.5 w-2.5 text-white/25" />
                      {d}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {bk.is_estimate && (
              <p className="text-[10px] text-white/25 mt-3 italic">
                Estimate via web search index — add DataForSEO credentials for precise counts.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ─── ModelBreakdown ────────────────────────────────────────────────────────────
// Per-AI-model citation rate breakdown from ai_platform_scores and ai_model_scores.
function ModelBreakdown({
  platformScores,
  platformBasis,
  modelScores,
  tier,
  derivation,
  liveMeasurement,
}: {
  liveMeasurement?: AnalysisResponse['citation_measurement'];
  platformScores: AnalysisResponse['ai_platform_scores'];
  platformBasis: AnalysisResponse['ai_platform_basis'];
  modelScores?: AnalysisResponse['ai_model_scores'];
  tier: Tier;
  /** Present on 'estimated' scores: the page signals and weights behind each engine. */
  derivation?: {
    summary?: string;
    inputs?: Record<string, number | null>;
    weights?: Record<string, Record<string, number>>;
  };
}) {
  const SIGNAL_LABELS: Record<string, string> = {
    extraction: 'content extraction',
    entity: 'entity clarity',
    llmInterpretability: 'interpretability',
    citation: 'citation signals',
    crawlerAccessibility: 'crawler access',
  };
  const MODEL_META: Record<string, { label: string; share: string; desc: string }> = {
    chatgpt: {
      label: 'ChatGPT',
      share: 'High query volume',
      desc: 'General-purpose, high query volume. Best on "best tools" and "comparison" queries.',
    },
    perplexity: {
      label: 'Perplexity',
      share: 'Citation-heavy',
      desc: 'Favors cited sources with strong backlink profiles.',
    },
    claude: {
      label: 'Claude',
      share: 'Technical focus',
      desc: 'Technical deep-dives. Prioritizes clean schema and structured content.',
    },
    google_ai: {
      label: 'Gemini',
      share: 'Google-native',
      desc: 'Favors Google properties and academic sources.',
    },
  };

  const hasScores = platformScores && Object.keys(platformScores).length > 0;
  const isMeasured = platformBasis === 'measured' || platformBasis === 'partial';

  if (!hasScores) return null;

  return (
    <div className="rounded-3xl border border-white/10 bg-white/[0.015] overflow-hidden">
      <div className="px-4 sm:px-8 pt-7 pb-5 border-b border-white/6">
        <div className="flex items-center gap-3 mb-1">
          <BarChart2 className="h-4 w-4 text-white/40" />
          <h2 className="text-base font-semibold text-white">
            {isMeasured ? 'Model-by-Model Citation Rates' : 'Model-by-Model Readiness Estimates'}
          </h2>
          <ProvenanceBadge source={isMeasured ? 'measured' : 'structural'} />
        </div>
        <p className="text-xs text-white/35">
          {isMeasured
            ? 'Live probe results — real queries sent to each model, brand presence checked in the response.'
            : 'Readiness estimates derived from your page signals. These predict citation likelihood — they are not live measurements. Run a probe to get real rates.'}
        </p>
      </div>

      {liveMeasurement && liveMeasurement.answers_judged > 0 && (
        <div className="px-4 sm:px-8 py-5 border-b border-white/6 bg-cyan-400/[0.03]">
          <div className="flex items-center gap-2 mb-1">
            <p className="text-sm font-semibold text-white/90">Live AI answer check</p>
            <ProvenanceBadge source="measured" />
          </div>
          <p className="text-xs text-white/55 leading-relaxed">
            Mentioned in {liveMeasurement.answers_mentioning} of {liveMeasurement.answers_judged}{' '}
            model answers ({liveMeasurement.mention_rate_pct}%) across{' '}
            {liveMeasurement.queries_tested} queries
            {liveMeasurement.models_responded != null && liveMeasurement.models_attempted != null
              ? `, ${liveMeasurement.models_responded} of ${liveMeasurement.models_attempted} models responded`
              : ''}
            . {liveMeasurement.reused ? 'From the most recent check of this URL, ' : 'Measured '}
            {new Date(liveMeasurement.measured_at).toLocaleString()}.
          </p>
          {Object.keys(liveMeasurement.per_model_mention_rate_pct || {}).length > 0 && (
            <ul className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1">
              {Object.entries(liveMeasurement.per_model_mention_rate_pct).map(([model, rate]) => (
                <li key={model} className="flex justify-between text-[11px] text-white/50">
                  <span className="truncate pr-2">{model}</span>
                  <span className="font-mono">{rate}%</span>
                </li>
              ))}
            </ul>
          )}
          {!isMeasured && (
            <p className="mt-2 text-[11px] text-white/35">
              The per-engine numbers below are still readiness estimates from page signals.
            </p>
          )}
        </div>
      )}

      <div className="divide-y divide-white/6">
        {Object.entries(platformScores ?? {}).map(([key, score]: [string, any]) => {
          const meta = MODEL_META[key];
          if (!meta) return null;
          const pct = Math.max(0, Math.min(100, Number(score)));
          const barColor = pct >= 60 ? '#22d3ee' : pct >= 35 ? '#f59e0b' : '#ef4444';
          const trend = modelScores?.find(
            (m: any) => m.model_id === key || m.model_label?.toLowerCase().includes(key)
          );

          return (
            <div key={key} className="px-4 sm:px-8 py-5">
              <div className="flex items-start justify-between gap-4 mb-3">
                <div>
                  <p className="text-sm font-semibold text-white/90">{meta.label}</p>
                  <p className="text-[10px] text-white/35">{meta.share}</p>
                </div>
                <div className="text-right">
                  <p
                    className="text-2xl font-black font-mono leading-none"
                    style={{ color: barColor }}
                  >
                    {pct}
                  </p>
                  <p className="text-[10px] text-white/30 mt-0.5">/ 100</p>
                </div>
              </div>
              {/* Progress bar */}
              <div className="w-full h-1.5 rounded-full bg-white/[0.06] mb-3">
                <div
                  className="h-1.5 rounded-full transition-all"
                  style={{ width: `${pct}%`, background: barColor }}
                />
              </div>
              <p className="text-xs text-white/45 leading-relaxed">{meta.desc}</p>
              {!isMeasured && derivation?.weights?.[key] && (
                <p className="mt-1 text-[11px] text-white/35 leading-relaxed">
                  Derived from:{' '}
                  {Object.entries(derivation.weights[key])
                    .map(([sig, w]) => {
                      const v = derivation.inputs?.[sig];
                      return `${SIGNAL_LABELS[sig] ?? sig} ${Math.round(w * 100)}%${typeof v === 'number' ? ` (signal ${Math.round(v * 100)})` : ''}`;
                    })
                    .join(', ')}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {!isMeasured && !liveMeasurement && (
        <div className="px-4 sm:px-8 pb-6">
          <TierGate
            requiredTier="alignment"
            userTier={tier}
            feature="Live model probe — real citation measurement"
            description="Send real queries to Perplexity, ChatGPT, Gemini, and Claude. Check whether your brand appears in their actual responses — not inferred from your page, measured from the model output."
            price="$49/mo"
          />
        </div>
      )}
    </div>
  );
}

// ─── HistoricalTrend ──────────────────────────────────────────────────────────
// Citation score history — wraps CitationEngineTrendChart when URL is known.
function HistoricalTrend({ url }: { url: string }) {
  if (!url) return null;
  return (
    <div className="rounded-3xl border border-white/10 bg-white/[0.015] overflow-hidden">
      <div className="px-4 sm:px-8 pt-7 pb-5 border-b border-white/6">
        <div className="flex items-center gap-3 mb-1">
          <LineChart className="h-4 w-4 text-white/40" />
          <h2 className="text-base font-semibold text-white">Historical Citation Trend</h2>
          <ProvenanceBadge source="observed" />
        </div>
        <p className="text-xs text-white/35">
          Per-engine citation mention rate over time. Renders when prior citation tests exist for
          this domain.
        </p>
      </div>
      <div className="p-6">
        <CitationEngineTrendChart url={url} />
      </div>
    </div>
  );
}

/** Legacy QueryEvidence.intent values -> canonical intent (shared LEGACY_INTENT_MAP). */
const EVIDENCE_INTENT_MAP: Record<string, QueryIntelligenceRow['intent']> = {
  direct: 'brand',
  intent: 'buyer_intent',
  comparative: 'comparison',
  longtail: 'research',
  category: 'category_leader',
};

function canonicalFromEvidenceIntent(raw: unknown): QueryIntelligenceRow['intent'] | null {
  if (typeof raw !== 'string') return null;
  return EVIDENCE_INTENT_MAP[raw.trim().toLowerCase()] ?? null;
}

const MODEL_COLUMN_PATTERNS: Record<ModelCitation['model'], RegExp> = {
  chatgpt: /gpt|openai/i,
  perplexity: /sonar|perplexity/i,
  google_ai: /gemini|google/i,
  claude: /claude|anthropic/i,
};

/**
 * Which report column an AI probe model belongs to. Returns null when no
 * probed model maps to the column or none of them answered, so the cell shows
 * "no data" rather than a miss.
 */
function modelColumnCited(
  results: Array<{ label?: string; cited?: boolean | null }> | undefined,
  column: ModelCitation['model']
): boolean | null {
  if (!Array.isArray(results)) return null;
  const answered = results.filter(
    (r) =>
      typeof r?.label === 'string' &&
      MODEL_COLUMN_PATTERNS[column].test(r.label) &&
      typeof r.cited === 'boolean'
  );
  if (answered.length === 0) return null;
  return answered.some((r) => r.cited === true);
}

// ─── Main Component ───────────────────────────────────────────────────────────

type LiveChecks = Pick<
  AnalysisResponse,
  | 'answer_presence_status'
  | 'answer_presence'
  | 'citation_measurement_status'
  | 'citation_measurement'
  | 'ai_platform_basis'
  | 'ai_platform_scores'
>;

/**
 * Answer presence and the multi-model probe finish in the background after
 * the audit is returned. Poll the audit's live-check fields until both have
 * settled (about 3 minutes at most) so results appear without re-opening it.
 */
function useLiveChecks(
  auditId: string | undefined,
  result: AnalysisResponse
): Partial<LiveChecks> | null {
  const [live, setLive] = useState<Partial<LiveChecks> | null>(null);
  const apPending = result.answer_presence_status === 'pending';
  const probeRunning = result.citation_measurement_status === 'running';
  useEffect(() => {
    if (!auditId || (!apPending && !probeRunning)) return;
    let cancelled = false;
    let tries = 0;
    const tick = async () => {
      tries += 1;
      try {
        const res = await apiFetch(`/api/audits/${encodeURIComponent(auditId)}/live-checks`);
        if (res.ok) {
          const data = (await res.json()) as Partial<LiveChecks>;
          if (cancelled) return;
          setLive(data);
          const settled =
            data.answer_presence_status !== 'pending' &&
            data.citation_measurement_status !== 'running';
          if (settled) return;
        }
      } catch {
        /* keep polling */
      }
      if (!cancelled && tries < 30) timer = setTimeout(tick, 6000);
    };
    let timer = setTimeout(tick, 4000);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [auditId, apPending, probeRunning]);
  return live;
}

export default function ScanResultScreen({
  result: resultProp,
  tier,
  onRerunAudit,
  auditId,
  analyzedAt,
  shareSlug,
  shareMessage,
  onboardingHintVisible = false,
  onOnboardingNext,
  onOnboardingDismiss,
}: Props) {
  const liveChecks = useLiveChecks(auditId, resultProp);
  const result = useMemo<AnalysisResponse>(
    () => (liveChecks ? ({ ...resultProp, ...liveChecks } as AnalysisResponse) : resultProp),
    [resultProp, liveChecks]
  );
  const { t, i18n } = useTranslation();
  // Prefer the finalized score snapshot when present so the score card and the
  // dimension grid always come from the SAME record. Fall back to the legacy
  // visibility_score field only when no snapshot exists.
  const scoreSnapshot = (result as any).score_snapshot as
    | {
        finalScore: number | null;
        finalGrade?: string;
        dimensions?: Array<{
          key: string;
          status: string;
          normalizedScore: number | null;
          grade: string;
          weight: number;
          evidenceIds?: string[];
        }>;
        calculationHash?: string;
      }
    | undefined;
  const score = scoreSnapshot?.finalScore ?? result.visibility_score ?? 0;
  const band = getScoreBand(score);
  const [shareCopied, setShareCopied] = useState(false);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [shareDialogMsg, setShareDialogMsg] = useState('');
  const [shareDialogUrl, setShareDialogUrl] = useState('');
  const [proofCopiedKey, setProofCopiedKey] = useState<string | null>(null);
  const [ahaVisibleCount, setAhaVisibleCount] = useState(1);
  const [expandedRecs, setExpandedRecs] = useState<Set<number>>(new Set());
  const [activeTab, setActiveTab] = useState<'summary' | 'citations' | 'evidence' | 'remediation'>(
    'summary'
  );

  const isLive = !result.cached;
  const ts = fmtTimestamp(result.analyzed_at);
  // Unmeasured probes (every provider failed) are hidden, not shown as zeros.
  const ap = measuredAnswerPresence(result);

  const engines: Record<string, number> = result.ai_platform_scores
    ? { ...result.ai_platform_scores }
    : {};
  const engineBasis = platformBasisToProvenance(result.ai_platform_basis);

  // Reset share feedback after 2 seconds
  useEffect(() => {
    if (shareCopied) {
      const timeout = setTimeout(() => setShareCopied(false), 2000);
      return () => clearTimeout(timeout);
    }
  }, [shareCopied]);

  const buildShareUrl = () =>
    shareSlug ? `${window.location.origin}/audits/${shareSlug}` : window.location.href;

  const handleShare = () => {
    const url = buildShareUrl();
    // shareMessage from server already contains the URL embedded at the end;
    // fall back to a plain URL-only message if none was generated.
    const msg = shareMessage || `See the full report:\n${url}`;
    setShareDialogUrl(url);
    setShareDialogMsg(msg);
    setShareDialogOpen(true);
  };

  const handleShareCopy = () => {
    navigator.clipboard
      .writeText(shareDialogMsg)
      .then(() => {
        setShareCopied(true);
        setShareDialogOpen(false);
        toast.success('Copied to clipboard');
      })
      .catch(() => {
        toast.error('Failed to copy');
      });
  };

  const handleShareUrlOnly = () => {
    navigator.clipboard
      .writeText(shareDialogUrl)
      .then(() => {
        setShareCopied(true);
        setShareDialogOpen(false);
        toast.success('Link copied');
      })
      .catch(() => {
        toast.error('Failed to copy');
      });
  };

  // ── Prompt-intelligence rows from observed evidence (AI probes or web search).
  // Model columns are filled only from per-model AI probe results; web-search
  // rows keep them null, so search presence is never shown as model citation data.
  const promptRows: QueryIntelligenceRow[] = useMemo(() => {
    const evidence = ap?.evidence ?? [];
    return evidence.map((ev: any, i: number) => {
      const models: ModelCitation[] = (
        ['chatgpt', 'perplexity', 'google_ai', 'claude'] as const
      ).map((model) => ({ model, cited: modelColumnCited(ev.model_results, model) }));
      const serverIntent = canonicalFromEvidenceIntent(ev.intent);
      return {
        query: ev.query,
        // The server stores why each query was generated (legacy values such
        // as "direct" or "comparative"). Map it to the canonical intent instead
        // of showing "Intent unavailable" on every row.
        intent: serverIntent ?? classifyQueryIntent(ev.query),
        intentSource: serverIntent ? ('server' as const) : ('client' as const),
        citation_presence: ev.mentioned
          ? (ev.citation_strength ?? 0) >= 0.6
            ? 'cited'
            : 'partial'
          : 'not_cited',
        models,
        evidence_id: `obs-${ev.search_identifier ?? ev.source}-${String(i + 1).padStart(2, '0')}-${obsHash(ev.query)}`,
        reproducibility: 0, // recomputed by the table from row contents
        confidence: Math.round((ev.citation_strength ?? 0) * 100),
        passage: ev.snippet ?? '',
        competitor_sources: ev.competitor_sources ?? [],
        missing_passage: !ev.mentioned && !(ev.snippet && String(ev.snippet).length > 0),
      };
    });
  }, [ap]);

  // ── Readiness vs observed-citation gap (the 77-vs-2 explainer).
  // Prefer structural_score (page-only, authority excluded) over technical_readiness_score
  // which may include authority/ecosystem families.
  const structuralScore =
    result.structural_score ?? result.technical_readiness_score ?? result.visibility_score ?? 0;
  const observedCitation = ap ? Math.round(ap.citation_coverage_score) : null;
  const scoreGap = observedCitation !== null ? structuralScore - observedCitation : null;

  // ── Aha triggers — every value sourced from a real field; the citation
  // trigger uses real coverage (measured citation_rate first, observed second),
  // never the visibility score as a stand-in.
  const ahaTriggers = useMemo(() => {
    const triggers: Array<{
      key: string;
      title: string;
      value: string;
      helper?: string;
      atSecond?: string;
      tone?: 'default' | 'warning';
      proofQuery?: string;
    }> = [];

    const realCitationSignal =
      result.citation_rate ?? (ap ? Math.round(ap.citation_coverage_score) : null);
    if (realCitationSignal !== null && realCitationSignal <= 20) {
      const proof =
        promptRows.find(
          (r) =>
            r.citation_presence === 'not_cited' &&
            (r.intent === 'buyer_intent' ||
              r.intent === 'comparison' ||
              r.intent === 'category_leader')
        ) ?? promptRows.find((r) => r.citation_presence === 'not_cited');
      triggers.push({
        key: 'low_citation',
        title: 'You are missing from the answers that matter',
        value: `${realCitationSignal}/100 citation coverage`,
        helper:
          result.citation_rate !== undefined
            ? 'Measured across live AI-model citation tests for this domain.'
            : `Observed across ${ap?.queries_tested ?? 0} live web searches: your brand appeared in ${ap?.mentions_found ?? 0} of them.`,
        atSecond: 'Critical',
        tone: 'warning',
        proofQuery: proof?.query,
      });
    }
    if (result.hard_blockers && result.hard_blockers.length > 0) {
      triggers.push({
        key: 'blockers',
        title: 'Hard blockers detected',
        value: `${result.hard_blockers.length} issue${result.hard_blockers.length > 1 ? 's' : ''}`,
        helper: result.hard_blockers[0],
        atSecond: 'Blocking',
        tone: 'warning',
      });
    }
    if (result.visibility_score && result.visibility_score >= 75) {
      const proof = promptRows.find((r) => r.citation_presence === 'cited');
      triggers.push({
        key: 'strong',
        title: 'Strong AI visibility foundation',
        value: `${result.visibility_score}/100`,
        helper:
          'Core structural signals are healthy. Remaining citation gaps are usually content depth or external authority.',
        proofQuery: proof?.query,
      });
    }
    if (result.recommendations && result.recommendations.length > 0) {
      const high = result.recommendations.filter((r: any) => r.priority === 'high');
      if (high.length) {
        triggers.push({
          key: 'top_rec',
          title: 'Top priority fix',
          value: high[0].title,
          helper: high[0].description,
          atSecond: 'High impact',
        });
      }
    }
    return triggers;
  }, [result, ap, promptRows]);

  const handleProofCopy = (key: string, query: string) => {
    navigator.clipboard
      .writeText(query)
      .then(() => {
        setProofCopiedKey(key);
        toast.success('Query copied — paste it into ChatGPT or Perplexity to verify');
        setTimeout(() => setProofCopiedKey((k) => (k === key ? null : k)), 2200);
      })
      .catch(() => toast.error('Failed to copy'));
  };

  const toggleRec = (idx: number) => {
    setExpandedRecs((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx);
      else next.add(idx);
      return next;
    });
  };

  const sortedRecs = useMemo(() => {
    const order: Record<string, number> = { high: 0, medium: 1, low: 2 };
    return [...(result.recommendations ?? [])].sort(
      (a, b) => (order[a.priority] ?? 3) - (order[b.priority] ?? 3)
    );
  }, [result.recommendations]);

  const summaryText = result.text_summary?.intro || result.summary || '';
  const summaryFindings = result.text_summary?.findings ?? [];
  const summaryClosing = result.text_summary?.closing || '';

  const TABS = [
    { id: 'summary' as const, label: 'EXECUTIVE SUMMARY' },
    { id: 'citations' as const, label: 'CITATION REALITY' },
    { id: 'evidence' as const, label: 'EVIDENCE WALL' },
    { id: 'remediation' as const, label: 'REMEDIATION ROADMAP' },
  ];

  return (
    <div className="min-h-screen bg-[#0f1118] pb-28">
      {/* Share Dialog */}
      <AnimatePresence>
        {shareDialogOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center p-4"
            style={{ background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(6px)' }}
            onClick={() => setShareDialogOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.96, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.96, opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#141720] shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between px-6 pt-5 pb-3 border-b border-white/8">
                <div className="flex items-center gap-2">
                  <Share2 className="h-4 w-4 text-[#c8a96e]" />
                  <span className="text-sm font-semibold text-white/90">Share audit report</span>
                </div>
                <button
                  type="button"
                  onClick={() => setShareDialogOpen(false)}
                  className="text-white/30 hover:text-white/70 transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="px-6 py-4 space-y-4">
                <div>
                  <label className="block text-[11px] uppercase tracking-widest text-white/30 mb-2 font-mono">
                    Message
                  </label>
                  <textarea
                    className="w-full rounded-xl border border-white/10 bg-white/[0.04] text-white/80 text-sm px-4 py-3 font-mono resize-none focus:outline-none focus:border-[#c8a96e]/40 transition-colors"
                    rows={5}
                    value={shareDialogMsg}
                    onChange={(e) => setShareDialogMsg(e.target.value)}
                    placeholder="Customize your message..."
                  />
                </div>
                <div>
                  <label className="block text-[11px] uppercase tracking-widest text-white/30 mb-2 font-mono">
                    Link
                  </label>
                  <input
                    type="text"
                    className="w-full rounded-xl border border-white/10 bg-white/[0.04] text-[#c8a96e]/80 text-xs px-4 py-2.5 font-mono focus:outline-none focus:border-[#c8a96e]/40 transition-colors"
                    value={shareDialogUrl}
                    onChange={(e) => setShareDialogUrl(e.target.value)}
                  />
                </div>
              </div>

              <div className="px-6 pb-5 flex gap-3 justify-end">
                <button
                  type="button"
                  onClick={handleShareUrlOnly}
                  className="flex items-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] text-white/50 hover:text-white/80 px-4 py-2 text-xs font-semibold transition-colors"
                >
                  <Link2 className="h-3.5 w-3.5" /> Link only
                </button>
                <button
                  type="button"
                  onClick={handleShareCopy}
                  className="flex items-center gap-2 rounded-xl bg-[#c8a96e] hover:bg-[#e0c080] text-black px-5 py-2 text-xs font-bold transition-colors"
                >
                  <Copy className="h-3.5 w-3.5" /> Copy message + link
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Top Bar — ACI Terminal header */}
      <div className="sticky top-0 z-50 border-b border-[#c8a96e]/20 bg-[#0f1118]/97 backdrop-blur-2xl">
        <div className="max-w-screen-2xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <span className="text-[10px] uppercase tracking-[3px] text-[#c8a96e]/60 font-mono hidden sm:block">
              ACI TERMINAL
            </span>
            <span className="text-[#c8a96e]/25 hidden sm:block">·</span>
            <a
              href={result.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center gap-2 text-sm font-medium text-white/70 hover:text-white transition-colors"
            >
              <ExternalLink className="h-4 w-4 opacity-50 group-hover:opacity-100" />
              <span className="truncate max-w-md">{result.url}</span>
            </a>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <div className="flex items-center gap-0.5 rounded-lg border border-white/8 bg-white/[0.025] overflow-hidden">
              {(['EN', 'RU'] as const).map((lang) => (
                <a
                  key={lang}
                  href={`?lang=${lang.toLowerCase()}`}
                  onClick={(e) => {
                    e.preventDefault();
                    try {
                      void i18n.changeLanguage(lang.toLowerCase());
                    } catch {
                      // non-critical
                    }
                  }}
                  className="px-2.5 py-1 text-[10px] font-bold tracking-widest text-white/35 hover:text-white/70 hover:bg-white/[0.04] transition-colors"
                  title={lang === 'EN' ? 'English' : 'Русский'}
                >
                  {lang}
                </a>
              ))}
            </div>
            <div
              className={`flex items-center gap-1.5 ${isLive ? 'text-emerald-400' : 'text-white/40'}`}
            >
              <div
                className={`w-2 h-2 rounded-full ${isLive ? 'bg-emerald-400 animate-pulse' : 'bg-white/30'}`}
              />
              {isLive ? 'LIVE SCAN' : 'CACHED'}
            </div>
            <span className="font-mono text-white/40">{ts}</span>
          </div>
        </div>

        {/* Tab bar — horizontally scrollable on mobile */}
        <div className="border-t border-white/[0.05] overflow-x-auto scrollbar-none">
          <div className="flex min-w-max px-4 sm:px-6 max-w-screen-2xl mx-auto">
            {TABS.map((tab: any) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setActiveTab(tab.id);
                  if (tab.id === 'evidence') {
                    void emitGrowthBrainEvent({
                      eventType: 'finding_viewed',
                      source: 'evidence_tab',
                      dedupeSessionKey: `evidence_tab_${result.request_id ?? result.timeline_scan_id ?? result.url}`,
                    });
                  }
                }}
                className={`relative px-4 sm:px-6 py-3.5 text-[10px] font-bold tracking-[2px] whitespace-nowrap transition-colors ${
                  activeTab === tab.id ? 'text-[#c8a96e]' : 'text-white/30 hover:text-white/60'
                }`}
              >
                {tab.label}
                {activeTab === tab.id && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#c8a96e]" />
                )}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="max-w-screen-2xl mx-auto px-6 pt-8">
        <AnimatePresence>
          {onboardingHintVisible && (
            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 8 }}
              transition={{ type: 'spring', stiffness: 240, damping: 22 }}
              className="mb-6 overflow-hidden rounded-2xl border border-[#f4b860]/30 bg-[#0f0f0f]/95"
            >
              <motion.div
                className="h-0.5 bg-gradient-to-r from-[#f4b860] via-[#f4b860]/70 to-transparent"
                initial={{ width: '0%' }}
                animate={{ width: '66%' }}
                transition={{ duration: 0.9, ease: 'easeOut' }}
              />
              <div className="flex flex-wrap items-center justify-between gap-3 p-4">
                <div>
                  <p className="text-[10px] uppercase tracking-[0.22em] text-[#f4b860]/80">
                    Guided onboarding · step 2 of 3
                  </p>
                  <p className="mt-1 text-sm font-semibold text-[#fff3df]">
                    Read your evidence trail
                  </p>
                  <p className="mt-1 text-xs leading-5 text-[#ffe5c1]/65">
                    Every score here traces to collected evidence. Review the findings, then move to
                    remediation to apply your first fix.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onOnboardingDismiss}
                    className="rounded-lg border border-white/15 px-3 py-1.5 text-xs text-[#ffe5c1]/70 hover:text-[#fff3df]"
                  >
                    Dismiss
                  </button>
                  <button
                    type="button"
                    onClick={onOnboardingNext}
                    className="flex items-center gap-1 rounded-lg bg-[#f4b860] px-3 py-1.5 text-xs font-semibold text-[#0f0f0f] hover:bg-[#ffe5c1]"
                  >
                    Continue
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence mode="wait">
          {/* ─── EXECUTIVE SUMMARY ─────────────────────────────────────────────── */}
          {activeTab === 'summary' && (
            <motion.div
              key="summary"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="space-y-8 pb-4"
            >
              {/* Hero Score — Bloomberg-terminal editorial layout */}
              <motion.div
                className="relative rounded-3xl border border-white/10 overflow-hidden"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5 }}
                style={{
                  background:
                    'linear-gradient(135deg, #0d0f13 0%, #0a0c0f 55%, rgba(0,212,180,0.025) 100%)',
                }}
              >
                {/* Terminal grid overlay */}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    backgroundImage:
                      'linear-gradient(rgba(255,255,255,0.016) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.016) 1px, transparent 1px)',
                    backgroundSize: '60px 60px',
                  }}
                />

                <div className="relative grid grid-cols-1 lg:grid-cols-[5fr_7fr]">
                  {/* Left: Score panel */}
                  <div className="flex flex-col gap-4 p-8 lg:p-10 lg:border-r border-white/8">
                    <div className="flex items-center gap-2">
                      <span className="text-[9px] uppercase tracking-widest text-white/25 font-mono">
                        {t('scanResults.citationReadiness', 'Extraction Risk Index')}
                      </span>
                      <ProvenanceBadge
                        source={result.score_composition?.blend_applied ? 'measured' : 'structural'}
                        compact
                      />
                    </div>

                    <div className="flex items-end gap-3">
                      <p
                        className="font-black tracking-tighter leading-none text-white"
                        style={{
                          fontSize: 'clamp(56px, 8vw, 88px)',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {score}
                      </p>
                      <div className="pb-2">
                        <p className="text-[11px] text-white/20 font-mono">/ 100</p>
                      </div>
                    </div>

                    <p className="text-lg font-semibold text-white/75">{band.label}</p>

                    {scoreGap !== null && scoreGap >= 20 && (
                      <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-amber-500/20 bg-amber-500/8 w-fit">
                        <TrendingUp className="h-3 w-3 text-amber-400 shrink-0" />
                        <span className="text-[11px] text-amber-300/90 font-medium">
                          {scoreGap}-pt gap vs observed coverage
                        </span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3 text-[10px] text-white/25 font-mono border-t border-white/6 pt-4 mt-auto">
                      <span
                        className={`flex items-center gap-1.5 ${isLive ? 'text-emerald-400/80' : ''}`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${isLive ? 'bg-emerald-400 animate-pulse' : 'bg-white/20'}`}
                        />
                        {isLive
                          ? t('scanResults.liveScore', 'LIVE SCAN')
                          : t('scanResults.cached', 'CACHED')}
                      </span>
                      <span className="text-white/15">·</span>
                      <span>{ts}</span>
                      {auditId && (
                        <>
                          <span className="text-white/15">·</span>
                          <span>#{auditId.slice(0, 8)}</span>
                          <span className="text-white/15">·</span>
                          <a
                            href={`/app/graph/${auditId}`}
                            className="inline-flex items-center gap-1 text-violet-400/70 hover:text-violet-300 font-mono"
                            title="Evidence Graph — LangGraph pipeline trace"
                          >
                            <Activity className="h-2.5 w-2.5" />
                            evidence graph
                          </a>
                          <span className="text-white/15">·</span>
                          <a
                            href={`/app/interpretation-ledger/${auditId}`}
                            className="inline-flex items-center gap-1 text-[#22ff6e]/60 hover:text-[#22ff6e] font-mono"
                            title={`Interpretation Ledger — ${(result as { interpretation_model?: { radar?: unknown[] } })?.interpretation_model?.radar?.length ?? '8'}-family failure profile`}
                          >
                            <Layers className="h-2.5 w-2.5" />
                            interpretation ledger
                          </a>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Right: Platform intelligence + gate */}
                  <div className="flex flex-col gap-5 p-8 lg:p-10">
                    {Object.keys(engines).length > 0 ? (
                      <div>
                        <div className="flex items-center gap-2 mb-3">
                          <Terminal className="h-3 w-3 text-white/25" />
                          <p className="text-[10px] uppercase tracking-widest text-white/30 font-mono">
                            {engineBasis.source === 'measured'
                              ? 'LIVE PROBE RESULT · PER MODEL'
                              : 'READINESS ESTIMATE · NOT MEASURED'}
                          </p>
                          <ProvenanceBadge source={engineBasis.source} compact />
                        </div>
                        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                          {Object.entries(engines).map(([key, val]: [string, any]) => (
                            <EngineChip key={key} name={ENGINE_LABELS[key] ?? key} score={val} />
                          ))}
                        </div>
                        {engineBasis.source === 'unmeasured' && (
                          <p className="text-[11px] text-white/30 mt-3 leading-relaxed">
                            Readiness estimates derived from your page signals — not live model
                            probes.{' '}
                            <a
                              href="/pricing?tier=starter&confirm=1"
                              className="font-semibold text-cyan-300/80 hover:text-cyan-200 transition-colors"
                            >
                              Upgrade to Starter
                            </a>{' '}
                            to trigger real citation measurement.
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="flex items-start gap-3 rounded-2xl border border-white/8 bg-white/[0.02] p-5">
                        <Cpu className="h-4 w-4 text-white/25 shrink-0 mt-0.5" />
                        <div>
                          <p className="text-sm font-medium text-white/65">No platform data yet</p>
                          <p className="text-xs text-white/35 mt-1">
                            Run a full audit to generate per-model citation estimates.
                          </p>
                        </div>
                      </div>
                    )}

                    <TierGate
                      requiredTier="alignment"
                      userTier={tier}
                      feature={t(
                        'tierGate.liveAiTesting',
                        'Live model probe — real citation measurement'
                      )}
                      description={t(
                        'tierGate.liveAiTestingDesc',
                        'Send real queries to Perplexity, ChatGPT, Gemini, and Claude. Check whether your brand appears in their actual responses — not inferred from your page, measured from the model output.'
                      )}
                      price="$49/mo"
                    />
                  </div>
                </div>
              </motion.div>

              {/* Evidence provenance + relevance decay panel */}
              {result.evidence_metrics && (
                <motion.div
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.4, delay: 0.05 }}
                  className="rounded-3xl border border-white/10 overflow-hidden"
                >
                  <div className="px-4 sm:px-8 py-4 border-b border-white/6 bg-white/[0.01] flex items-center gap-3">
                    <ShieldCheck className="h-4 w-4 text-white/35 shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-white/85">
                        Evidence Provenance &amp; Relevance Decay
                      </p>
                      <p className="text-xs text-white/35 mt-0.5">
                        Traceability quality of citation evidence — how defensible the data is, and
                        how quickly it becomes stale.
                      </p>
                    </div>
                    {result.evidence_metrics.weaklyGrounded && (
                      <span className="ml-auto text-[10px] font-bold tracking-widest px-2.5 py-1 rounded-full bg-amber-500/15 text-amber-400 border border-amber-500/20">
                        WEAKLY GROUNDED
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 divide-y md:divide-y-0 md:divide-x divide-white/6">
                    {(
                      [
                        {
                          label: 'Provenance Score',
                          value: `${Math.round(result.evidence_metrics.provenanceScore * 100)}`,
                          unit: '/100',
                          sub: 'Coverage · span · chain · diversity',
                          warn: result.evidence_metrics.weaklyGrounded,
                        },
                        {
                          label: 'Source Coverage',
                          value: `${Math.round(result.evidence_metrics.sourceCoverage * 100)}%`,
                          unit: '',
                          sub: result.evidence_metrics.citationGapRisk
                            ? 'Below 80% — citation gaps likely'
                            : 'Claims with traceable source',
                          warn: result.evidence_metrics.citationGapRisk,
                        },
                        {
                          label: 'Relevance Score',
                          value: `${Math.round(result.evidence_metrics.relevanceScore * 100)}`,
                          unit: '/100',
                          sub: `Decays at λ=${result.evidence_metrics.relevanceDecayRate.toFixed(4)}/day`,
                          warn: result.evidence_metrics.relevanceScore < 0.5,
                        },
                        {
                          label: 'Half-Life',
                          value: `${result.evidence_metrics.halfLifeDays}`,
                          unit: 'd',
                          sub: result.evidence_metrics.refreshFrequently
                            ? 'Under 30 days — refresh often'
                            : 'Days to 50% relevance',
                          warn: result.evidence_metrics.refreshFrequently,
                        },
                      ] as const
                    ).map((cell: any) => (
                      <div key={cell.label} className="px-6 py-5">
                        <p className="text-[10px] uppercase tracking-widest text-white/30 font-mono mb-1">
                          {cell.label}
                        </p>
                        <p
                          className={`text-2xl font-bold font-mono ${cell.warn ? 'text-amber-400' : 'text-white/90'}`}
                        >
                          {cell.value}
                          <span className="text-sm text-white/40">{cell.unit}</span>
                        </p>
                        <p className="text-[11px] text-white/35 mt-1 leading-snug">{cell.sub}</p>
                      </div>
                    ))}
                  </div>
                  {(result.evidence_metrics.hallucRisk ||
                    result.evidence_metrics.chainCompleteness < 0.5) && (
                    <div className="px-4 sm:px-8 py-3 border-t border-white/6 bg-amber-950/10 flex items-center gap-2">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-500/70 shrink-0" />
                      <p className="text-[11px] text-amber-400/70">
                        {result.evidence_metrics.hallucRisk
                          ? `Span precision ${Math.round(result.evidence_metrics.spanPrecision * 100)}% — extractions may be over-broad or hallucinated. `
                          : ''}
                        {result.evidence_metrics.chainCompleteness < 0.5
                          ? `Chain completeness ${Math.round(result.evidence_metrics.chainCompleteness * 100)}% — missing DOM selectors on ${Math.round((1 - result.evidence_metrics.chainCompleteness) * 100)}% of evidence items.`
                          : ''}
                      </p>
                    </div>
                  )}
                </motion.div>
              )}

              {/* Readiness vs Observed gap — magazine 3-column layout */}
              {observedCitation !== null && (
                <motion.div
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, delay: 0.1 }}
                  className={`rounded-3xl border overflow-hidden ${
                    scoreGap !== null && scoreGap >= 25 ? 'border-amber-500/20' : 'border-white/10'
                  }`}
                >
                  {/* Header strip */}
                  <div
                    className={`px-4 sm:px-8 py-4 border-b flex items-center gap-3 ${
                      scoreGap !== null && scoreGap >= 25
                        ? 'border-amber-500/15 bg-amber-950/15'
                        : 'border-white/6 bg-white/[0.01]'
                    }`}
                  >
                    <Activity className="h-4 w-4 text-white/35 shrink-0" />
                    <div>
                      <p className="text-sm font-semibold text-white/85">
                        {t('scanResults.gapExplainerTitle', 'Why two different numbers?')}
                      </p>
                      <p className="text-xs text-white/35 mt-0.5">
                        {t(
                          'scanResults.gapExplainerSub',
                          'Readiness is measured from your code. Coverage is measured from real searches. The gap is the diagnosis.'
                        )}
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-white/6">
                    {/* Readiness score */}
                    <div className="p-6">
                      <div className="flex items-center gap-2 mb-3">
                        <p className="text-[10px] uppercase tracking-widest text-white/35">
                          {t('scanResults.siteReadiness', 'Site readiness')}
                        </p>
                        <ProvenanceBadge source="structural" compact />
                      </div>
                      <p className="text-5xl font-black font-mono text-white tracking-tighter">
                        {structuralScore}
                      </p>
                      <p className="text-xs text-white/40 mt-2 leading-relaxed">
                        {t(
                          'scanResults.siteReadinessSub',
                          "From your page's own code: schema, headings, meta tags, crawl rules."
                        )}
                      </p>
                    </div>

                    {/* Observed citation coverage */}
                    <div className="p-6">
                      <div className="flex items-center gap-2 mb-3">
                        <p className="text-[10px] uppercase tracking-widest text-white/35">
                          {t('scanResults.citationCoverage', 'Citation coverage')}
                        </p>
                        <ProvenanceBadge source="observed" compact />
                      </div>
                      <p
                        className={`text-5xl font-black font-mono tracking-tighter ${
                          observedCitation <= 25 ? 'text-red-400' : 'text-white'
                        }`}
                      >
                        {observedCitation}
                      </p>
                      <p className="text-xs text-white/40 mt-2 leading-relaxed">
                        {t(
                          'scanResults.citationCoverageSub',
                          'How often you appeared in {{count}} live searches during this audit.',
                          { count: ap?.queries_tested ?? 0 }
                        )}
                      </p>
                    </div>

                    {/* Narrative */}
                    <div className="p-6 flex items-center">
                      {scoreGap !== null && scoreGap >= 25 ? (
                        <div>
                          <div className="flex items-center gap-2 mb-2">
                            <span className="text-3xl font-black font-mono text-amber-400">
                              +{scoreGap}
                            </span>
                            <span className="text-[10px] uppercase tracking-widest text-amber-400/60">
                              gap
                            </span>
                          </div>
                          <p className="text-sm text-white/65 leading-relaxed">
                            {result.citation_gap?.summary ??
                              t(
                                'scanResults.scoreGapNarrative',
                                'Your page is structurally ready but not being cited. The gap is almost always authority — the number of credible external sources that cite you — not your code.'
                              )}
                          </p>
                        </div>
                      ) : (
                        <p className="text-sm text-white/55 leading-relaxed">
                          Readiness and observed presence are roughly aligned. Improvements to
                          either side compound over time.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Gap cause attribution — only when there are diagnosed causes and a real gap */}
                  {scoreGap !== null &&
                    scoreGap >= 15 &&
                    result.citation_gap?.causes &&
                    result.citation_gap.causes.length > 0 && (
                      <div className="border-t border-white/6 px-4 sm:px-8 py-5">
                        <p className="text-[10px] uppercase tracking-widest text-white/30 mb-3">
                          Gap causes
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {result.citation_gap.causes
                            .filter((c: any) => c.code !== 'insufficient_data')
                            .map((cause: any) => (
                              <div
                                key={cause.code}
                                className="bg-white/[0.03] rounded-xl p-4 border border-white/[0.06]"
                              >
                                <div className="flex items-start justify-between gap-2 mb-1.5">
                                  <p className="text-xs font-semibold text-white/80">
                                    {cause.label}
                                  </p>
                                  <span
                                    className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono shrink-0 ${
                                      cause.confidence >= 0.8
                                        ? 'bg-red-900/40 text-red-300'
                                        : cause.confidence >= 0.6
                                          ? 'bg-amber-900/40 text-amber-300'
                                          : 'bg-white/10 text-white/40'
                                    }`}
                                  >
                                    {Math.round(cause.confidence * 100)}%
                                  </span>
                                </div>
                                <p className="text-[11px] text-white/40 leading-relaxed mb-2">
                                  {cause.description}
                                </p>
                                <p className="text-[11px] text-emerald-400/70 leading-relaxed">
                                  <span className="font-semibold text-emerald-400/90">Fix: </span>
                                  {cause.remediation}
                                </p>
                              </div>
                            ))}
                        </div>
                      </div>
                    )}
                </motion.div>
              )}

              {/* Impact Summary — "Why this matters" conversion hook */}
              <ImpactSummary
                score={score}
                observedCitation={observedCitation}
                recommendations={result.recommendations ?? []}
                hardBlockers={result.hard_blockers}
                apMentionsFound={ap?.mentions_found}
                apQueriesTested={ap?.queries_tested}
                topCompetitorDomain={ap?.gaps?.[0]?.dominant_sources?.[0]}
              />

              {/* Aha Triggers */}
              {ahaTriggers.length > 0 && (
                <motion.div
                  className="grid grid-cols-1 lg:grid-cols-2 gap-6"
                  variants={containerVariants}
                  initial="hidden"
                  animate="show"
                >
                  {ahaTriggers.slice(0, ahaVisibleCount).map((card: any) => (
                    <motion.div
                      key={card.key}
                      variants={cardVariants}
                      className={`rounded-3xl border p-8 transition-all hover:-translate-y-1 group ${
                        card.tone === 'warning'
                          ? 'border-amber-500/30 bg-gradient-to-br from-amber-950/30 to-transparent'
                          : 'border-white/10 bg-white/[0.015]'
                      }`}
                    >
                      <div className="flex justify-between items-start mb-6">
                        <p className="text-sm font-semibold tracking-tight text-white/90">
                          {card.title}
                        </p>
                        <span className="text-xs font-mono text-white/40">{card.atSecond}</span>
                      </div>
                      <p className="text-2xl leading-tight font-medium text-white mb-4">
                        {card.value}
                      </p>
                      {card.helper && (
                        <p className="text-sm text-white/60 leading-relaxed">{card.helper}</p>
                      )}
                      {card.proofQuery && (
                        <div className="mt-5 rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
                          <p className="text-[10px] uppercase tracking-widest text-white/40 mb-1.5">
                            Verify this yourself
                          </p>
                          <div className="flex items-center justify-between gap-3">
                            <p className="text-sm text-white/80 font-mono truncate">
                              &ldquo;{card.proofQuery}&rdquo;
                            </p>
                            <button
                              type="button"
                              onClick={() => handleProofCopy(card.key, card.proofQuery!)}
                              className="flex items-center gap-1.5 shrink-0 rounded-lg border border-white/15 bg-white/5 px-2.5 py-1.5 text-[11px] text-white/70 hover:bg-white/10 hover:text-white transition-colors"
                              data-testid="proof-query-copy"
                            >
                              {proofCopiedKey === card.key ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-emerald-400" /> Copied
                                </>
                              ) : (
                                <>
                                  <ClipboardPaste className="h-3.5 w-3.5" /> Copy &amp; test in
                                  ChatGPT
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      )}
                    </motion.div>
                  ))}
                  {ahaVisibleCount < ahaTriggers.length && (
                    <button
                      type="button"
                      onClick={() => setAhaVisibleCount(ahaTriggers.length)}
                      className="rounded-3xl border border-dashed border-white/15 bg-white/[0.01] p-8 text-sm text-white/50 hover:text-white/80 hover:border-white/30 transition-all text-left"
                    >
                      Show {ahaTriggers.length - ahaVisibleCount} more insight
                      {ahaTriggers.length - ahaVisibleCount > 1 ? 's' : ''} →
                    </button>
                  )}
                </motion.div>
              )}

              {/* Entity profile: what the site is, from its own pages */}
              {result.entity_profile && <EntityProfilePanel profile={result.entity_profile} />}
              {tierHasAccess(tier, 'starter') && (
                <ScrapedHeadingsPanel records={result.evidence_records} />
              )}

              {/* Executive Summary */}
              {(summaryText || (result.key_takeaways && result.key_takeaways.length > 0)) && (
                <div className="rounded-3xl border border-white/10 bg-white/[0.015] p-8">
                  <SectionHead
                    icon={BookOpen}
                    title={t('scanResults.whatWeFound', 'What we found')}
                    sub={t(
                      'scanResults.whatWeFoundSub',
                      'Plain-language summary of what this audit discovered.'
                    )}
                  />
                  <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                    <div className="lg:col-span-2 space-y-4">
                      {summaryText && (
                        <p className="text-sm text-white/75 leading-relaxed">{summaryText}</p>
                      )}
                      {summaryFindings.length > 0 && (
                        <div className="space-y-3 pt-2">
                          {summaryFindings.map((f: any, i: number) => (
                            <div
                              key={i}
                              className="rounded-xl border border-white/8 bg-white/[0.02] p-4"
                            >
                              <p className="text-sm font-medium text-white/85">{f.title}</p>
                              <p className="text-xs text-white/55 mt-1 leading-relaxed">
                                {f.explanation}
                              </p>
                              {f.fix && (
                                <p className="text-xs text-emerald-300/80 mt-2 leading-relaxed">
                                  <span className="uppercase tracking-wider text-[9px] text-emerald-400/60 mr-1.5">
                                    Fix
                                  </span>
                                  {f.fix}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                      {summaryClosing && (
                        <p className="text-sm text-white/55 leading-relaxed pt-1">
                          {summaryClosing}
                        </p>
                      )}
                    </div>
                    {result.key_takeaways && result.key_takeaways.length > 0 && (
                      <div className="border-l border-white/8 pl-6">
                        <p className="text-[10px] uppercase tracking-widest text-white/40 mb-3">
                          {t('scanResults.keyTakeaways', 'Key takeaways')}
                        </p>
                        <ul className="space-y-2.5">
                          {result.key_takeaways.map((takeaway: any, i: number) => (
                            <li
                              key={i}
                              className="flex items-start gap-2 text-sm text-white/70 leading-relaxed"
                            >
                              <span className="text-white/30 mt-0.5 shrink-0">—</span>
                              {takeaway}
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Dimension grid */}
              {(() => {
                const dims = scoreSnapshot?.dimensions?.length
                  ? scoreSnapshot.dimensions
                  : result.category_grades;
                if (!dims || dims.length === 0) return null;
                return (
                  <div className="rounded-3xl border border-white/10 bg-white/[0.015] p-8">
                    <SectionHead
                      icon={Shield}
                      title={t('scanResults.dimensionsTitle', 'Diagnostic family breakdown')}
                      sub={t(
                        'scanResults.dimensionsSub',
                        'Each diagnostic family is graded from observed page signals — deterministic, hash-locked, same entity same result.'
                      )}
                      badge={<ProvenanceBadge source="structural" />}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      {dims.map((g: any, i: number) => {
                        const grade = String(g.grade || 'N/A');
                        const label = g.key || g.label || '';
                        const displayScore =
                          g.status === 'measured'
                            ? (g.normalizedScore ?? g.score)
                            : g.status === 'pending'
                              ? '…'
                              : g.status === 'failed'
                                ? '—'
                                : g.status === 'skipped_by_plan'
                                  ? 'N/A'
                                  : (g.normalizedScore ?? g.score);
                        return (
                          <div
                            key={i}
                            className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 flex items-start gap-3"
                          >
                            <GradeLetter grade={grade} />
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-medium text-white/80 leading-snug">
                                {label}
                              </p>
                              <p className="text-lg font-mono font-bold text-white mt-0.5">
                                {displayScore}
                              </p>
                              {g.status && g.status !== 'measured' && (
                                <p className="text-[11px] text-white/45 mt-1 leading-relaxed">
                                  {g.status === 'pending'
                                    ? 'Audit in progress'
                                    : g.status === 'failed'
                                      ? 'Not measured — provider failure'
                                      : g.status === 'skipped_by_plan'
                                        ? 'Not included in plan'
                                        : g.status === 'not_applicable'
                                          ? 'Not applicable'
                                          : ''}
                                </p>
                              )}
                              {g.summary && (
                                <p className="text-[11px] text-white/45 mt-1 leading-relaxed">
                                  {g.summary}
                                </p>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()}

              {/* Recommended next step — own-product conversion surface (verified claims only) */}
              <RecommendedNextStep tier={tier} ap={ap} />
            </motion.div>
          )}

          {/* ─── CITATION REALITY ──────────────────────────────────────────────── */}
          {activeTab === 'citations' && (
            <motion.div
              key="citations"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="space-y-8 pb-4"
            >
              {/* Web search presence (OBSERVED) */}
              {ap ? (
                <div className="rounded-3xl border border-white/10 bg-white/[0.015] p-8">
                  <SectionHead
                    icon={Eye}
                    title={t('scanResults.webSearchPresence', 'Search Visibility Check')}
                    sub={t(
                      'scanResults.webSearchPresenceSub',
                      'We ran {{count}} real web searches and checked whether this brand appeared in the results. These are web search results — not AI model answers.',
                      { count: ap.queries_tested }
                    )}
                    badge={<ProvenanceBadge source="observed" />}
                  />
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
                    <StatTile
                      label={t('scanResults.queriesTestd', 'Searches run')}
                      value={ap.queries_tested}
                    />
                    <StatTile
                      label={t('scanResults.mentionsFound', 'Brand appeared in')}
                      value={ap.mentions_found}
                      suffix={`of ${ap.queries_tested}`}
                      tone={
                        ap.mentions_found === 0
                          ? 'bad'
                          : ap.mentions_found >= ap.queries_tested / 2
                            ? 'good'
                            : 'default'
                      }
                    />
                    <StatTile
                      label={t('scanResults.citationCoverageScore', 'Citation coverage')}
                      value={Math.round(ap.citation_coverage_score)}
                      suffix="/100"
                      tone={
                        ap.citation_coverage_score <= 25
                          ? 'bad'
                          : ap.citation_coverage_score >= 60
                            ? 'good'
                            : 'default'
                      }
                    />
                    <StatTile
                      label={t('scanResults.shareOfVoice', 'Share of voice')}
                      value={Math.round(ap.synthesis_inclusion?.ai_share_of_voice ?? 0)}
                      suffix="%"
                    />
                  </div>
                  {ap.citation_coverage_score >= 80 && ap.mentions_found === 0 && (
                    <p className="text-[11px] text-white/40 leading-relaxed mb-4 px-1">
                      {t(
                        'scanResults.coverageVsVisibilityNote',
                        'Citation coverage is high because most misses were low-reliability and not counted against you. The brand still did not appear in the answers we checked, so visibility for these queries is low.'
                      )}
                    </p>
                  )}

                  {/* Three-layer breakdown */}
                  <div className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                      <p className="text-[10px] uppercase tracking-widest text-white/40 mb-1">
                        Your site
                      </p>
                      <p
                        className="text-2xl font-bold"
                        style={{
                          color:
                            (ap?.web_presence_score ?? 0) > 50
                              ? '#22ff6e'
                              : (ap?.web_presence_score ?? 0) > 0
                                ? '#ffb830'
                                : '#ff5757',
                        }}
                      >
                        {ap?.web_presence_score ?? '—'}
                      </p>
                      <p className="text-xs text-white/40 mt-1">
                        Direct domain visibility in results
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                      <p className="text-[10px] uppercase tracking-widest text-white/40 mb-1">
                        Third-party mentions
                      </p>
                      <p
                        className="text-2xl font-bold"
                        style={{
                          color:
                            (ap?.third_party_score ?? 0) > 50
                              ? '#22ff6e'
                              : (ap?.third_party_score ?? 0) > 0
                                ? '#ffb830'
                                : '#ff5757',
                        }}
                      >
                        {ap?.third_party_score ?? '—'}
                      </p>
                      <p className="text-xs text-white/40 mt-1">
                        External sites referencing this brand
                      </p>
                    </div>
                    <div className="rounded-xl border border-white/10 bg-white/[0.02] p-4">
                      <p className="text-[10px] uppercase tracking-widest text-white/40 mb-1">
                        AI citations
                      </p>
                      {ap?.model_presence_score != null ? (
                        <>
                          <p
                            className="text-2xl font-bold"
                            style={{
                              color:
                                ap.model_presence_score > 50
                                  ? '#22ff6e'
                                  : ap.model_presence_score > 0
                                    ? '#ffb830'
                                    : '#ff5757',
                            }}
                          >
                            {ap.model_presence_score}
                          </p>
                          <p className="text-xs text-white/40 mt-1">
                            Rate AI models cited this brand
                          </p>
                        </>
                      ) : (
                        <>
                          <p className="text-2xl font-bold text-white/20">—</p>
                          <p className="text-xs text-white/30 mt-1">
                            Requires Alignment to measure
                          </p>
                        </>
                      )}
                    </div>
                  </div>

                  {/* QTE: Audit Confidence Panel */}
                  {ap?.audit_confidence &&
                    (() => {
                      const ac = ap.audit_confidence;
                      const bandColor =
                        ac.score >= 80 ? '#22ff6e' : ac.score >= 60 ? '#ffb830' : '#ff5757';
                      const totalQueries =
                        ac.total_query_count ?? ac.trusted_query_count + ac.rejected_query_count;
                      return (
                        <div className="mt-5 rounded-2xl border border-white/10 bg-white/[0.02] p-4">
                          <div className="flex items-center justify-between mb-3">
                            <p className="text-[10px] uppercase tracking-widest text-white/40">
                              Audit Confidence
                            </p>
                            <span className="text-sm font-bold" style={{ color: bandColor }}>
                              {ac.score}/100
                            </span>
                          </div>
                          <p className="text-xs text-white/60 mb-3 leading-relaxed">
                            {ac.human_readable}
                          </p>
                          <div className="grid grid-cols-3 gap-2 mb-3">
                            <div className="text-center">
                              <p
                                className="text-lg font-bold"
                                style={{
                                  color:
                                    ac.qqs_average >= 70
                                      ? '#22ff6e'
                                      : ac.qqs_average >= 50
                                        ? '#ffb830'
                                        : '#ff5757',
                                }}
                              >
                                {ac.qqs_average}
                              </p>
                              <p className="text-[9px] text-white/30 uppercase tracking-wider mt-0.5">
                                Query Quality
                              </p>
                            </div>
                            <div className="text-center">
                              <p
                                className="text-lg font-bold"
                                style={{
                                  color:
                                    ac.ccs >= 80 ? '#22ff6e' : ac.ccs >= 60 ? '#ffb830' : '#ff5757',
                                }}
                              >
                                {ac.ccs}
                              </p>
                              <p className="text-[9px] text-white/30 uppercase tracking-wider mt-0.5">
                                Coverage
                              </p>
                            </div>
                            <div className="text-center">
                              <p
                                className="text-lg font-bold"
                                style={{
                                  color:
                                    ac.sis_average >= 70
                                      ? '#22ff6e'
                                      : ac.sis_average >= 40
                                        ? '#ffb830'
                                        : '#ff5757',
                                }}
                              >
                                {ac.sis_average}
                              </p>
                              <p className="text-[9px] text-white/30 uppercase tracking-wider mt-0.5">
                                Signal Integrity
                              </p>
                            </div>
                          </div>
                          {ac.rejected_query_count > 0 && (
                            <p className="text-[10px] text-white/30 mb-2">
                              {ac.trusted_query_count} of {totalQueries} queries qualified —{' '}
                              {ac.rejected_query_count} excluded as too broad
                            </p>
                          )}
                          {ac.warnings.map((w: any, i: number) => (
                            <div key={i} className="flex items-start gap-1.5 mt-1.5">
                              <span className="text-amber-400 text-xs shrink-0">⚠</span>
                              <p className="text-[10px] text-white/40 leading-relaxed">{w}</p>
                            </div>
                          ))}
                        </div>
                      );
                    })()}

                  {/* Debug flags: false zero / entity collision / model under-retrieval */}
                  {(ap?.false_zero || ap?.entity_collision || ap?.model_under_retrieval) && (
                    <div className="mt-3 space-y-2">
                      {ap?.false_zero && (
                        <div className="flex items-start gap-2 rounded-lg border border-amber-400/20 bg-amber-400/[0.05] px-3 py-2.5">
                          <span className="text-amber-400 shrink-0 text-sm">⚠</span>
                          <div>
                            <p className="text-xs font-semibold text-amber-300">
                              False Zero Detected
                            </p>
                            <p className="text-xs text-amber-200/60 mt-0.5">
                              Brand matches were found but scored 0 — classification or weighting
                              issue, not true absence.
                            </p>
                          </div>
                        </div>
                      )}
                      {ap?.model_under_retrieval && (
                        <div className="flex items-start gap-2 rounded-lg border border-sky-400/20 bg-sky-400/[0.05] px-3 py-2.5">
                          <span className="text-sky-400 shrink-0 text-sm">⚠</span>
                          <div>
                            <p className="text-xs font-semibold text-sky-300">
                              Model Under-Retrieval
                            </p>
                            <p className="text-xs text-sky-200/60 mt-0.5">
                              AI models returned no citations but your brand exists in web results —
                              models are not yet indexing you.
                            </p>
                          </div>
                        </div>
                      )}
                      {ap?.entity_collision && (
                        <div className="flex items-start gap-2 rounded-lg border border-red-400/20 bg-red-400/[0.05] px-3 py-2.5">
                          <span className="text-red-400 shrink-0 text-sm">⚠</span>
                          <div>
                            <p className="text-xs font-semibold text-red-300">Entity Collision</p>
                            <p className="text-xs text-red-200/60 mt-0.5">
                              Competitor results dominate search — your brand is being displaced.
                              Disambiguation and entity clarity work needed.
                            </p>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Queries debug panel with per-query trace */}
                  {ap?.queries_debug && ap.queries_debug.length > 0 && (
                    <details className="mt-4 rounded-lg border border-white/8 bg-white/[0.015]">
                      <summary className="px-4 py-2.5 text-xs font-semibold text-white/50 cursor-pointer hover:text-white/70 select-none">
                        {ap.queries_tested === 0
                          ? 'No results — see which searches were run'
                          : `See all ${ap.queries_debug.length} searches run in this audit`}
                      </summary>
                      <div className="px-4 pb-3 space-y-1.5">
                        {ap.queries_debug.map((q: any, i: number) => {
                          const trace = ap.debug_trace?.[i];
                          const conf = trace?.topConfidence;
                          const confColor =
                            conf === 'exact'
                              ? '#22ff6e'
                              : conf === 'high'
                                ? '#88ff99'
                                : conf === 'partial'
                                  ? '#ffb830'
                                  : conf === 'false_positive'
                                    ? '#ff5757'
                                    : conf === 'true_negative'
                                      ? 'rgba(255,255,255,0.4)'
                                      : 'inherit';
                          return (
                            <div key={i} className="flex items-center gap-2 text-xs text-white/50">
                              <span className="shrink-0 rounded px-1 py-0.5 text-[10px] font-mono bg-white/5 text-white/40">
                                {q.intent}
                              </span>
                              <span className="font-mono truncate">{q.text}</span>
                              {conf && (
                                <span
                                  className="shrink-0 text-[10px] font-semibold"
                                  style={{ color: confColor }}
                                >
                                  {conf === 'true_negative'
                                    ? 'not mentioned'
                                    : conf.replace(/_/g, ' ')}
                                </span>
                              )}
                              {trace && (
                                <span className="shrink-0 text-[10px] text-white/25">
                                  {trace.matchedCount}/{trace.rawResultCount}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </details>
                  )}

                  {ap.gaps &&
                    ap.gaps.length > 0 &&
                    (() => {
                      // Deduplicate gaps by type — show one card per gap type, keep the first occurrence
                      const seenTypes = new Set<string>();
                      const deduped = ap.gaps.filter((g: any) => {
                        if (seenTypes.has(g.type)) return false;
                        seenTypes.add(g.type);
                        return true;
                      });
                      const gapLabel = (type: string) =>
                        type === 'entity_clarity'
                          ? 'Entity identity is incomplete'
                          : type === 'citation'
                            ? 'Missing from search results'
                            : type === 'authority'
                              ? 'Low third-party authority'
                              : 'Content gap detected';
                      return (
                        <div className="mt-2">
                          <p className="text-[10px] uppercase tracking-widest text-white/40 mb-3">
                            {t('scanResults.gapsFoundTitle', 'What to fix')}
                          </p>
                          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                            {deduped.map((gap: any, i: number) => (
                              <div
                                key={i}
                                className="rounded-2xl border border-red-500/15 bg-red-500/[0.03] p-4"
                              >
                                <div className="flex items-center gap-2 mb-2">
                                  <AlertTriangle className="h-3.5 w-3.5 text-red-400/70 shrink-0" />
                                  <span className="text-[11px] font-semibold text-red-300/80">
                                    {gapLabel(gap.type)}
                                  </span>
                                </div>
                                <p className="text-sm text-white/75 leading-relaxed">
                                  {gap.description}
                                </p>
                                {gap.dominant_sources && gap.dominant_sources.length > 0 && (
                                  <div className="flex flex-wrap gap-1 mt-2.5">
                                    <span className="text-[10px] text-white/30 mr-1">
                                      Currently winning:
                                    </span>
                                    {gap.dominant_sources.map((src: string) => (
                                      <span
                                        key={src}
                                        className="px-2 py-0.5 rounded-full border border-white/10 bg-white/[0.04] text-[10px] text-white/55"
                                      >
                                        {src}
                                      </span>
                                    ))}
                                  </div>
                                )}
                                <p className="text-xs text-emerald-300/85 mt-3 leading-relaxed border-t border-white/6 pt-2.5">
                                  <span className="text-[9px] font-bold uppercase tracking-wider text-emerald-500/60 mr-1.5">
                                    Fix this first:
                                  </span>
                                  {gap.action}
                                </p>
                                {gap.query && (
                                  <p className="text-[10px] font-mono text-white/25 mt-1.5">
                                    Found via: &ldquo;{gap.query}&rdquo;
                                  </p>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                </div>
              ) : (
                <CitationStatusPanel
                  status={deriveCitationStatus(ap, result.answer_presence_status, tier)}
                  detail={
                    result.answer_presence_status === 'pending'
                      ? 'Citation testing is running in the background. This report updates by itself when it finishes.'
                      : result.answer_presence_status === 'failed'
                        ? 'Citation testing could not complete for this audit. Re-run the audit to retry.'
                        : answerPresenceNotMeasured(result)
                          ? 'Every AI answer probe failed for this run (the providers did not respond), so citation presence was not measured. This is not a finding about your site. Re-run the audit to retry.'
                          : undefined
                  }
                />
              )}

              {/* Evidence Cards — cited and not-cited evidence from answer_presence */}
              {ap && (ap.evidence.length > 0 || ap.gaps.length > 0) && (
                <EvidenceCards
                  evidence={ap.evidence}
                  gaps={ap.gaps}
                  tier={tier}
                  userTier={tier}
                  platformBasis={result.ai_platform_basis}
                />
              )}

              {/* Query Intelligence — evidence-first with live model testing gate */}
              {promptRows.length > 0 && (
                <div className="rounded-3xl border border-white/10 bg-[#0a0c0f] overflow-hidden">
                  {/* Section header */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-4 sm:px-8 pt-7 pb-5 border-b border-white/6">
                    <div className="flex items-center gap-3">
                      <div className="flex items-center justify-center w-8 h-8 rounded-lg border border-white/10 bg-white/[0.04]">
                        <Terminal className="h-4 w-4 text-white/55" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h2 className="text-base font-semibold tracking-tight text-white">
                            {t(
                              'scanResults.queryIntelligenceTitle',
                              'Queries tested in this audit'
                            )}
                          </h2>
                          <ProvenanceBadge source="observed" />
                        </div>
                        <p className="text-xs text-white/35 mt-0.5">
                          {t(
                            'scanResults.queryIntelligenceSub',
                            '{{count}} real searches run · expand any row to see what appeared',
                            { count: promptRows.length }
                          )}
                        </p>
                      </div>
                    </div>

                    {/* Live model testing gate chip */}
                    {!tierHasAccess(tier, 'alignment') && (
                      <div className="flex items-center gap-3 px-3.5 py-2 rounded-xl border border-amber-500/20 bg-amber-500/[0.04]">
                        <Cpu className="h-3.5 w-3.5 text-amber-400/70 shrink-0" />
                        <div>
                          <p className="text-[10px] text-amber-300/85 font-semibold leading-tight">
                            {t('scanResults.liveModelTestingLocked', 'AI model testing · locked')}
                          </p>
                          <p className="text-[10px] text-amber-200/40 mt-0.5">
                            {t(
                              'scanResults.liveModelTestingLockedDesc',
                              'Alignment plan · ChatGPT / Perplexity / Claude / Gemini'
                            )}
                          </p>
                        </div>
                        <a
                          href="/pricing"
                          className="shrink-0 text-[10px] font-bold text-amber-400 hover:text-amber-300 transition-colors ml-1"
                        >
                          Unlock →
                        </a>
                      </div>
                    )}
                  </div>

                  {/* Evidence source banner */}
                  <div className="flex items-start gap-3 px-4 sm:px-8 py-3.5 border-b border-white/6 bg-white/[0.008]">
                    <Eye className="h-3.5 w-3.5 text-white/25 shrink-0 mt-px" />
                    <p className="text-[11px] text-white/40 leading-relaxed">
                      Each row below shows whether this brand appeared in a real web search. The GPT
                      / Perplexity / Claude / Gemini columns show{' '}
                      {tierHasAccess(tier, 'alignment') ? (
                        'live citation rates from actual AI model probes run for this domain.'
                      ) : (
                        <>
                          whether an AI model cited this brand — available on the{' '}
                          <a
                            href="/pricing"
                            className="text-amber-400/70 hover:text-amber-300 font-medium underline underline-offset-2"
                          >
                            Alignment plan
                          </a>
                          . We never fill these with guesses.
                        </>
                      )}
                    </p>
                  </div>

                  <div className="p-4 sm:p-8 pt-5">
                    <PromptIntelligenceTable
                      rows={promptRows}
                      domain={getDomain(result.url ?? '')}
                      userTier={tier}
                    />
                  </div>
                </div>
              )}
            </motion.div>
          )}

          {/* ─── EVIDENCE WALL ─────────────────────────────────────────────────── */}
          {activeTab === 'evidence' && (
            <motion.div
              key="evidence"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="space-y-8 pb-4"
            >
              {/* Content Forensics */}
              {result.content_forensics && (
                <ContentForensicsPanel report={result.content_forensics} />
              )}

              {/* Score Decay & Forecast */}
              {result.url && (
                <div className="rounded-3xl border border-white/10 bg-white/[0.015] overflow-hidden">
                  <div className="px-4 sm:px-8 pt-7 pb-5 border-b border-white/6">
                    <div className="flex items-center gap-3 mb-1">
                      <Activity className="h-4 w-4 text-white/40" />
                      <h2 className="text-base font-semibold text-white">
                        Score Decay &amp; Forecast
                      </h2>
                      <ProvenanceBadge source="observed" />
                    </div>
                    <p className="text-xs text-white/35">
                      Extraction Risk Index trend from past diagnostics with 30-day linear forecast.
                      Renders when ≥2 audit snapshots exist for this URL.
                    </p>
                  </div>
                  <div className="p-6">
                    <ScoreDecayChart url={result.url} />
                  </div>
                </div>
              )}

              {/* Historical Citation Trend */}
              {result.url && <HistoricalTrend url={result.url} />}

              {/* Model-by-Model Breakdown */}
              <ModelBreakdown
                platformScores={result.ai_platform_scores}
                platformBasis={result.ai_platform_basis}
                derivation={(result as { ai_platform_derivation?: any }).ai_platform_derivation}
                liveMeasurement={result.citation_measurement}
                modelScores={result.ai_model_scores}
                tier={tier}
              />
            </motion.div>
          )}

          {/* ─── REMEDIATION ROADMAP ───────────────────────────────────────────── */}
          {activeTab === 'remediation' && (
            <motion.div
              key="remediation"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              className="space-y-8 pb-4"
            >
              <PhasedRoadmap
                recommendations={result.recommendations ?? []}
                evidenceRecords={
                  tierHasAccess(tier, 'starter') ? result.evidence_records : undefined
                }
                tier={tier}
                userTier={tier}
              />

              {result.geekflare && <TechnicalSEOPanel gf={result.geekflare} />}

              {/* Referral CTA */}
              <div className="rounded-3xl border border-white/8 bg-white/[0.01] px-6 py-5 flex flex-col sm:flex-row items-start sm:items-center gap-4">
                <div className="flex items-center justify-center w-9 h-9 rounded-xl border border-white/10 bg-white/[0.04] shrink-0">
                  <Globe className="h-4 w-4 text-white/35" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-white/75">
                    {t('referral.shareTitle', 'Share your audit · earn free months')}
                  </p>
                  <p className="text-xs text-white/35 mt-0.5">
                    {t(
                      'referral.shareDesc',
                      'When someone subscribes using your link, you get a month free. No minimum.'
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleShare}
                  className="flex items-center gap-2 shrink-0 rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] text-white/60 hover:text-white/90 px-4 py-2 text-xs font-semibold transition-colors"
                >
                  {shareCopied ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />{' '}
                      {t('referral.linkCopied', 'Link copied')}
                    </>
                  ) : (
                    <>
                      <Share2 className="h-3.5 w-3.5" /> {t('referral.copyLink', 'Copy audit link')}
                    </>
                  )}
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Bottom Action Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-50 border-t border-[#c8a96e]/15 bg-[#0f1118]/97 backdrop-blur-2xl px-4 sm:px-6 py-3 sm:py-4">
        <div className="max-w-screen-2xl mx-auto flex flex-col sm:flex-row gap-2 sm:gap-3 sm:justify-between sm:items-center">
          {/* Tab pills — scrollable row on mobile */}
          <div className="overflow-x-auto scrollbar-none">
            <div className="flex gap-1 min-w-max">
              {TABS.map((tab: any) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`shrink-0 px-2.5 sm:px-3 py-1.5 rounded-lg text-[8px] sm:text-[9px] font-bold tracking-widest transition-colors ${
                    activeTab === tab.id
                      ? 'bg-[#c8a96e]/15 text-[#c8a96e]'
                      : 'text-white/25 hover:text-white/50'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex gap-2 sm:gap-3">
            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.985 }}
              onClick={onRerunAudit}
              className="flex flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl bg-[#c8a96e] text-black px-4 sm:px-6 py-2.5 text-sm font-bold hover:bg-[#e0c080] transition-all"
            >
              <RefreshCcw className="h-4 w-4" />
              Re-scan
            </motion.button>
            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.985 }}
              onClick={handleShare}
              className="flex flex-1 sm:flex-none items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/[0.04] text-white/70 px-4 sm:px-5 py-2.5 text-sm font-semibold hover:bg-white/[0.08] transition-all"
            >
              {shareCopied ? (
                <>
                  <Check className="h-4 w-4 text-emerald-400" /> {t('common.copied', 'Copied!')}
                </>
              ) : (
                <>
                  <Share2 className="h-4 w-4" /> {t('referral.copyLink', 'Share')}
                </>
              )}
            </motion.button>
          </div>
        </div>
      </div>
    </div>
  );
}

export { ScanResultScreen };
