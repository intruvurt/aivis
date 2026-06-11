/**
 * ScanResultScreen — evidence-first audit results.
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
import { motion } from 'framer-motion';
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
  Brain,
  Activity,
} from 'lucide-react';
import toast from 'react-hot-toast';
import type { AnalysisResponse } from '@shared/types';
import { getScoreBand } from '../utils/scoreUtils';
import ContentForensicsPanel from './ContentForensicsPanel';
import PromptIntelligenceTable, {
  classifyQueryIntent,
  type QueryIntelligenceRow,
  type ModelCitation,
} from './PromptIntelligenceTable';
import ProvenanceBadge, { platformBasisToProvenance } from './ui/ProvenanceBadge';

// ─── Types ────────────────────────────────────────────────────────────────────

type Tier = 'observer' | 'starter' | 'alignment' | 'signal' | 'agency' | 'scorefix';

interface Props {
  result: AnalysisResponse;
  tier: Tier;
  onRerunAudit?: () => void;
  auditId?: string;
  analyzedAt?: string;
  onboardingHintVisible?: boolean;
  onOnboardingNext?: () => void;
  onOnboardingDismiss?: () => void;
}

// ─── Utilities ────────────────────────────────────────────────────────────────

function getDomain(url: string): string {
  try { return new URL(url.startsWith('http') ? url : `https://${url}`).hostname.replace(/^www\./, ''); }
  catch { return url; }
}

function fmtTimestamp(iso?: string | null): string {
  if (!iso) return '—';
  try { return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(iso)); }
  catch { return iso; }
}

/** Deterministic short hash for observed-row display ids (not a ledger pointer). */
function obsHash(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) { h = ((h << 5) - h + s.charCodeAt(i)) | 0; }
  return Math.abs(h).toString(16).padStart(8, '0').slice(0, 8);
}

// ─── Local sub-components ─────────────────────────────────────────────────────

const ENGINE_LABELS: Record<string, string> = {
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  claude: 'Claude',
  google_ai: 'Gemini',
};

function ScoreRing({ score }: { score: number }) {
  const r = 54;
  const circ = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, score)) / 100;
  const color = score >= 75 ? '#22d3ee' : score >= 50 ? '#f59e0b' : '#ef4444';
  return (
    <div className="relative flex items-center justify-center w-36 h-36">
      <svg viewBox="0 0 120 120" className="absolute inset-0 w-full h-full -rotate-90">
        <circle cx="60" cy="60" r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="8" />
        <circle cx="60" cy="60" r={r} fill="none" stroke={color} strokeWidth="8"
          strokeDasharray={`${circ * pct} ${circ}`} strokeLinecap="round" />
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
    grade === 'A' ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10'
    : grade === 'B' ? 'text-cyan-300 border-cyan-500/30 bg-cyan-500/10'
    : grade === 'C' ? 'text-amber-300 border-amber-500/30 bg-amber-500/10'
    : grade === 'D' ? 'text-orange-300 border-orange-500/30 bg-orange-500/10'
    : 'text-red-300 border-red-500/30 bg-red-500/10';
  return (
    <span className={`inline-flex items-center justify-center w-8 h-8 rounded-lg border font-bold text-sm ${color}`}>
      {grade}
    </span>
  );
}

function StatTile({ label, value, suffix, tone = 'default' }: {
  label: string; value: string | number; suffix?: string;
  tone?: 'default' | 'good' | 'bad';
}) {
  const valColor = tone === 'good' ? 'text-emerald-300' : tone === 'bad' ? 'text-red-300' : 'text-white';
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

// ─── Main Component ───────────────────────────────────────────────────────────

export default function ScanResultScreen({
  result,
  tier,
  onRerunAudit,
  auditId,
  analyzedAt,
  onboardingHintVisible = false,
  onOnboardingNext,
  onOnboardingDismiss,
}: Props) {
  const score = result.visibility_score ?? 0;
  const band = getScoreBand(score);
  const [shareCopied, setShareCopied] = useState(false);
  const [proofCopiedKey, setProofCopiedKey] = useState<string | null>(null);
  const [ahaVisibleCount, setAhaVisibleCount] = useState(1);
  const [expandedRecs, setExpandedRecs] = useState<Set<number>>(new Set());

  const isLive = !result.cached;
  const ts = fmtTimestamp(result.analyzed_at);
  const ap = result.answer_presence;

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

  const handleShare = () => {
    const shareUrl = result.url || window.location.href;
    navigator.clipboard.writeText(shareUrl).then(() => {
      setShareCopied(true);
      toast.success('Audit URL copied');
    }).catch(() => {
      toast.error('Failed to copy');
    });
  };

  // ── Prompt-intelligence rows from OBSERVED web-search evidence.
  // Model columns are intentionally null: no AI model was probed for these rows,
  // and we never present search presence as model citation data.
  const promptRows: QueryIntelligenceRow[] = useMemo(() => {
    const evidence = ap?.evidence ?? [];
    return evidence.map((ev, i) => {
      const models: ModelCitation[] = [
        { model: 'chatgpt', cited: null },
        { model: 'perplexity', cited: null },
        { model: 'google_ai', cited: null },
        { model: 'claude', cited: null },
      ];
      return {
        query: ev.query,
        intent: classifyQueryIntent(ev.query),
        citation_presence: ev.mentioned
          ? (ev.citation_strength >= 0.6 ? 'cited' : 'partial')
          : 'not_cited',
        models,
        evidence_id: `obs-${ev.search_identifier ?? ev.source}-${String(i + 1).padStart(2, '0')}-${obsHash(ev.query)}`,
        reproducibility: 0, // recomputed by the table from row contents
        confidence: Math.round((ev.citation_strength ?? 0) * 100),
        passage: ev.snippet,
        competitor_sources: ev.competitor_sources,
        missing_passage: !ev.mentioned && !ev.snippet,
      };
    });
  }, [ap]);

  // ── Readiness vs observed-citation gap (the 77-vs-2 explainer).
  const structuralScore = result.technical_readiness_score ?? result.visibility_score ?? 0;
  const observedCitation = ap ? Math.round(ap.citation_coverage_score) : null;
  const scoreGap = observedCitation !== null ? structuralScore - observedCitation : null;

  // ── Aha triggers — every value sourced from a real field; the citation
  // trigger uses real coverage (measured citation_rate first, observed second),
  // never the visibility score as a stand-in.
  const ahaTriggers = useMemo(() => {
    const triggers: Array<{
      key: string; title: string; value: string; helper?: string;
      atSecond?: string; tone?: 'default' | 'warning'; proofQuery?: string;
    }> = [];

    const realCitationSignal = result.citation_rate ?? (ap ? Math.round(ap.citation_coverage_score) : null);
    if (realCitationSignal !== null && realCitationSignal <= 20) {
      const proof = promptRows.find(
        (r) => r.citation_presence === 'not_cited'
          && (r.intent === 'buyer_intent' || r.intent === 'comparison' || r.intent === 'category_leader'),
      ) ?? promptRows.find((r) => r.citation_presence === 'not_cited');
      triggers.push({
        key: 'low_citation',
        title: 'You are missing from the answers that matter',
        value: `${realCitationSignal}/100 citation coverage`,
        helper: result.citation_rate !== undefined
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
        helper: 'Core structural signals are healthy. Remaining citation gaps are usually content depth or external authority.',
        proofQuery: proof?.query,
      });
    }
    if (result.recommendations && result.recommendations.length > 0) {
      const high = result.recommendations.filter((r) => r.priority === 'high');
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
    navigator.clipboard.writeText(query).then(() => {
      setProofCopiedKey(key);
      toast.success('Query copied — paste it into ChatGPT or Perplexity to verify');
      setTimeout(() => setProofCopiedKey((k) => (k === key ? null : k)), 2200);
    }).catch(() => toast.error('Failed to copy'));
  };

  const toggleRec = (idx: number) => {
    setExpandedRecs((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) next.delete(idx); else next.add(idx);
      return next;
    });
  };

  const sortedRecs = useMemo(() => {
    const order: Record<string, number> = { high: 0, medium: 1, low: 2 };
    return [...(result.recommendations ?? [])].sort(
      (a, b) => (order[a.priority] ?? 3) - (order[b.priority] ?? 3),
    );
  }, [result.recommendations]);

  const summaryText = result.text_summary?.intro || result.summary || '';
  const summaryFindings = result.text_summary?.findings ?? [];
  const summaryClosing = result.text_summary?.closing || '';

  return (
    <div className="min-h-screen bg-[#0a0c0f] pb-28">
      {/* Top Bar */}
      <div className="sticky top-0 z-50 border-b border-white/10 bg-[#0a0c0f]/95 backdrop-blur-2xl">
        <div className="max-w-screen-2xl mx-auto px-6 py-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <a
              href={result.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex items-center gap-2 text-sm font-medium text-white/80 hover:text-white transition-colors"
            >
              <ExternalLink className="h-4 w-4 opacity-60 group-hover:opacity-100" />
              <span className="truncate max-w-md">{result.url}</span>
            </a>
          </div>

          <div className="flex items-center gap-4 text-xs">
            <div
              className={`flex items-center gap-1.5 ${isLive ? 'text-emerald-400' : 'text-white/40'}`}
            >
              <div
                className={`w-2 h-2 rounded-full ${isLive ? 'bg-emerald-400 animate-pulse' : 'bg-white/30'}`}
              />
              {isLive ? 'LIVE' : 'CACHED'}
            </div>
            <span className="font-mono text-white/40">{ts}</span>
          </div>
        </div>
      </div>

      <div className="max-w-screen-2xl mx-auto px-6 pt-10 space-y-10">
        {/* Hero Score */}
        <motion.div
          className="relative rounded-3xl border border-white/10 bg-gradient-to-br from-zinc-950 to-[#0a0c0f] p-10 shadow-2xl overflow-hidden"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
        >
          <div className="flex flex-col lg:flex-row gap-12 items-center">
            <div className="flex-shrink-0">
              <ScoreRing score={score} />
            </div>

            <div className="flex-1 space-y-6 w-full">
              <div>
                <div className="flex items-center gap-2.5 mb-2 flex-wrap">
                  <p className="uppercase tracking-[0.125em] text-xs text-white/50">
                    CITATION READINESS
                  </p>
                  <ProvenanceBadge
                    source={result.score_composition?.blend_applied ? 'measured' : 'structural'}
                    qualifier={result.score_composition?.blend_applied ? 'blended with on-page score' : undefined}
                  />
                </div>
                <p className="text-5xl font-semibold tracking-tighter text-white">{band.label}</p>
              </div>

              {Object.keys(engines).length > 0 && (
                <div>
                  <div className="flex items-center gap-2.5 mb-2.5 flex-wrap">
                    <p className="text-[10px] uppercase tracking-widest text-white/40">
                      {engineBasis.source === 'measured'
                        ? 'Measured citation rate by model'
                        : 'Citation readiness by platform'}
                    </p>
                    <ProvenanceBadge source={engineBasis.source} qualifier={engineBasis.qualifier} compact />
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    {Object.entries(engines).map(([key, val]) => (
                      <EngineChip key={key} name={ENGINE_LABELS[key] ?? key} score={val} />
                    ))}
                  </div>
                  {engineBasis.source === 'unmeasured' && (
                    <p className="text-[11px] text-white/40 mt-2.5 leading-relaxed">
                      These are readiness estimates computed from your page structure — no live
                      AI-model test has run for this URL yet. When a live citation test completes,
                      these become measured per-model rates.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </motion.div>

        {/* Readiness vs Citation gap explainer */}
        {observedCitation !== null && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45, delay: 0.1 }}
            className={`rounded-3xl border p-8 ${
              scoreGap !== null && scoreGap >= 25
                ? 'border-amber-500/25 bg-gradient-to-br from-amber-950/20 to-transparent'
                : 'border-white/10 bg-white/[0.015]'
            }`}
          >
            <SectionHead
              icon={Activity}
              title="Why two different numbers?"
              sub="Your code readiness and your real-world citation presence are measured separately — the gap between them is the diagnosis."
            />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
              <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
                <div className="flex items-center gap-2 mb-1.5">
                  <p className="text-[10px] uppercase tracking-widest text-white/45">Site readiness</p>
                  <ProvenanceBadge source="structural" compact />
                </div>
                <p className="text-4xl font-bold font-mono text-white">{structuralScore}</p>
                <p className="text-xs text-white/50 mt-1.5 leading-relaxed">
                  From your page&apos;s own code: schema, headings, meta tags, crawl rules.
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-5">
                <div className="flex items-center gap-2 mb-1.5">
                  <p className="text-[10px] uppercase tracking-widest text-white/45">Citation coverage</p>
                  <ProvenanceBadge source="observed" compact />
                </div>
                <p className={`text-4xl font-bold font-mono ${observedCitation <= 25 ? 'text-red-300' : 'text-white'}`}>
                  {observedCitation}
                </p>
                <p className="text-xs text-white/50 mt-1.5 leading-relaxed">
                  How often you actually appeared across {ap?.queries_tested ?? 0} live web searches
                  run for this audit.
                </p>
              </div>
              <div>
                {scoreGap !== null && scoreGap >= 25 ? (
                  <p className="text-sm text-white/70 leading-relaxed">
                    Your site is technically ready to be cited, but the live searches show you far
                    less often than your structure deserves. That gap is usually{' '}
                    <span className="text-amber-300 font-medium">authority and trust</span> — how
                    often other credible places on the web mention you — not your code. The roadmap
                    below starts with the fixes that close it.
                  </p>
                ) : (
                  <p className="text-sm text-white/60 leading-relaxed">
                    Your structural readiness and observed search presence are roughly aligned.
                    Improvements to either side will move both over time.
                  </p>
                )}
              </div>
            </div>
          </motion.div>
        )}

        {/* Aha Triggers */}
        {ahaTriggers.length > 0 && (
          <motion.div
            className="grid grid-cols-1 lg:grid-cols-2 gap-6"
            variants={containerVariants}
            initial="hidden"
            animate="show"
          >
            {ahaTriggers.slice(0, ahaVisibleCount).map((card) => (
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
                  <p className="text-sm font-semibold tracking-tight text-white/90">{card.title}</p>
                  <span className="text-xs font-mono text-white/40">{card.atSecond}</span>
                </div>
                <p className="text-2xl leading-tight font-medium text-white mb-4">{card.value}</p>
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
                            <ClipboardPaste className="h-3.5 w-3.5" /> Copy &amp; test in ChatGPT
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

        {/* Executive Summary */}
        {(summaryText || (result.key_takeaways && result.key_takeaways.length > 0)) && (
          <div className="rounded-3xl border border-white/10 bg-white/[0.015] p-8">
            <SectionHead
              icon={BookOpen}
              title="What we found"
              sub="Plain-language summary of this audit's findings."
            />
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
              <div className="lg:col-span-2 space-y-4">
                {summaryText && (
                  <p className="text-sm text-white/75 leading-relaxed">{summaryText}</p>
                )}
                {summaryFindings.length > 0 && (
                  <div className="space-y-3 pt-2">
                    {summaryFindings.map((f, i) => (
                      <div key={i} className="rounded-xl border border-white/8 bg-white/[0.02] p-4">
                        <p className="text-sm font-medium text-white/85">{f.title}</p>
                        <p className="text-xs text-white/55 mt-1 leading-relaxed">{f.explanation}</p>
                        {f.fix && (
                          <p className="text-xs text-emerald-300/80 mt-2 leading-relaxed">
                            <span className="uppercase tracking-wider text-[9px] text-emerald-400/60 mr-1.5">Fix</span>
                            {f.fix}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                {summaryClosing && (
                  <p className="text-sm text-white/55 leading-relaxed pt-1">{summaryClosing}</p>
                )}
              </div>
              {result.key_takeaways && result.key_takeaways.length > 0 && (
                <div className="border-l border-white/8 pl-6">
                  <p className="text-[10px] uppercase tracking-widest text-white/40 mb-3">Key takeaways</p>
                  <ul className="space-y-2.5">
                    {result.key_takeaways.map((t, i) => (
                      <li key={i} className="flex items-start gap-2 text-sm text-white/70 leading-relaxed">
                        <span className="text-white/30 mt-0.5 shrink-0">—</span>
                        {t}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Dimension grid */}
        {result.category_grades && result.category_grades.length > 0 && (
          <div className="rounded-3xl border border-white/10 bg-white/[0.015] p-8">
            <SectionHead
              icon={Shield}
              title="Where your score comes from"
              sub="Each dimension is computed from your page's actual code — same page, same score, every time."
              badge={<ProvenanceBadge source="structural" />}
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {result.category_grades.map((g, i) => (
                <div key={i} className="rounded-2xl border border-white/10 bg-white/[0.02] p-4 flex items-start gap-3">
                  <GradeLetter grade={String(g.grade)} />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-white/80 leading-snug">{g.label}</p>
                    <p className="text-lg font-mono font-bold text-white mt-0.5">{g.score}</p>
                    {g.summary && (
                      <p className="text-[11px] text-white/45 mt-1 leading-relaxed">{g.summary}</p>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Web search presence (OBSERVED) */}
        {ap && (
          <div className="rounded-3xl border border-white/10 bg-white/[0.015] p-8">
            <SectionHead
              icon={Eye}
              title="Web search presence"
              sub={`${ap.queries_tested} real queries were run in live web search for "${ap.primary_entity}". This is search presence — not AI-model answers.`}
              badge={<ProvenanceBadge source="observed" />}
            />
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-6">
              <StatTile label="Queries tested" value={ap.queries_tested} />
              <StatTile
                label="You appeared in"
                value={ap.mentions_found}
                suffix={`of ${ap.queries_tested}`}
                tone={ap.mentions_found === 0 ? 'bad' : ap.mentions_found >= ap.queries_tested / 2 ? 'good' : 'default'}
              />
              <StatTile
                label="Citation coverage"
                value={Math.round(ap.citation_coverage_score)}
                suffix="/100"
                tone={ap.citation_coverage_score <= 25 ? 'bad' : ap.citation_coverage_score >= 60 ? 'good' : 'default'}
              />
              <StatTile
                label="Share of voice"
                value={Math.round(ap.synthesis_inclusion?.ai_share_of_voice ?? 0)}
                suffix="%"
              />
            </div>

            {ap.gaps && ap.gaps.length > 0 && (
              <div>
                <p className="text-[10px] uppercase tracking-widest text-white/40 mb-3">
                  Gaps found — and what to do about each
                </p>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                  {ap.gaps.map((gap, i) => (
                    <div key={i} className="rounded-2xl border border-red-500/15 bg-red-500/[0.03] p-4">
                      <div className="flex items-center gap-2 mb-1.5">
                        <AlertTriangle className="h-3.5 w-3.5 text-red-400/70 shrink-0" />
                        <span className="text-[9px] font-bold uppercase tracking-widest text-red-300/70">
                          {gap.type.replace(/_/g, ' ')}
                        </span>
                      </div>
                      <p className="text-sm text-white/80 leading-relaxed">{gap.description}</p>
                      {gap.query && (
                        <p className="text-xs font-mono text-white/45 mt-2">
                          Revealed by: &ldquo;{gap.query}&rdquo;
                        </p>
                      )}
                      {gap.dominant_sources && gap.dominant_sources.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-2">
                          {gap.dominant_sources.map((src) => (
                            <span key={src} className="px-2 py-0.5 rounded-full border border-white/10 bg-white/[0.04] text-[10px] text-white/55">
                              {src}
                            </span>
                          ))}
                        </div>
                      )}
                      <p className="text-xs text-emerald-300/80 mt-2.5 leading-relaxed">
                        <span className="uppercase tracking-wider text-[9px] text-emerald-400/60 mr-1.5">Action</span>
                        {gap.action}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Prompt Intelligence */}
        {promptRows.length > 0 && (
          <div className="rounded-3xl border border-white/10 bg-white/[0.015] p-8">
            <SectionHead
              icon={Brain}
              title="Query intelligence"
              sub="Every query below was actually run — expand a row to see what was found, who appeared instead, and the exact passage matched on your page."
              badge={<ProvenanceBadge source="observed" />}
            />
            <div className="rounded-xl border border-sky-500/15 bg-sky-500/[0.04] px-4 py-3 mb-4">
              <p className="text-xs text-sky-200/70 leading-relaxed">
                <span className="font-semibold text-sky-200">Data source:</span> live web search
                results ({promptRows.length} queries). The four model columns show
                &ldquo;no data&rdquo; because no AI model was probed for these rows — when a live
                citation test runs for this domain, real per-model results appear here. We never
                fill those columns with guesses.
              </p>
            </div>
            <PromptIntelligenceTable rows={promptRows} domain={getDomain(result.url ?? '')} />
          </div>
        )}

        {/* Remediation Roadmap */}
        {sortedRecs.length > 0 && (
          <div className="rounded-3xl border border-white/10 bg-white/[0.015] p-8">
            <SectionHead
              icon={Zap}
              title="What to fix, in order"
              sub="Ordered by impact. Each fix is tied to evidence found on your page during this audit."
            />
            <div className="space-y-2.5">
              {sortedRecs.map((rec, i) => {
                const open = expandedRecs.has(i);
                const prColor =
                  rec.priority === 'high' ? 'border-red-500/30 bg-red-500/10 text-red-300'
                  : rec.priority === 'medium' ? 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                  : 'border-white/15 bg-white/[0.05] text-white/55';
                return (
                  <div key={rec.id ?? i} className="rounded-2xl border border-white/10 bg-white/[0.02] overflow-hidden">
                    <button
                      type="button"
                      onClick={() => toggleRec(i)}
                      className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-white/[0.02] transition-colors"
                    >
                      {open
                        ? <ChevronDown className="h-4 w-4 text-white/40 shrink-0" />
                        : <ChevronRight className="h-4 w-4 text-white/40 shrink-0" />}
                      <span className={`px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase tracking-widest shrink-0 ${prColor}`}>
                        {rec.priority}
                      </span>
                      <span className="text-sm font-medium text-white/85 flex-1 min-w-0 truncate">
                        {rec.title}
                      </span>
                      {rec.verification_status === 'verified' && (
                        <span className="flex items-center gap-1 text-[10px] text-emerald-300/80 shrink-0">
                          <CheckCircle2 className="h-3 w-3" /> evidence verified
                        </span>
                      )}
                      {rec.verification_status === 'partial' && (
                        <span className="flex items-center gap-1 text-[10px] text-amber-300/80 shrink-0">
                          <AlertCircle className="h-3 w-3" /> partially verified
                        </span>
                      )}
                      {rec.impact && (
                        <span className="text-[10px] font-mono text-white/40 shrink-0 hidden sm:inline">
                          {rec.impact}
                        </span>
                      )}
                    </button>
                    {open && (
                      <div className="px-5 pb-5 pt-1 space-y-3 border-t border-white/8">
                        <p className="text-sm text-white/65 leading-relaxed">{rec.description}</p>
                        {rec.consequenceStatement && (
                          <p className="text-xs text-amber-200/70 leading-relaxed">
                            <span className="uppercase tracking-wider text-[9px] text-amber-400/60 mr-1.5">If ignored</span>
                            {rec.consequenceStatement}
                          </p>
                        )}
                        {rec.implementation && (
                          <p className="text-xs text-white/55 leading-relaxed">
                            <span className="uppercase tracking-wider text-[9px] text-white/35 mr-1.5">How</span>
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
                                onClick={() => {
                                  navigator.clipboard.writeText(rec.suggested_content!).then(
                                    () => toast.success('Fix copied'),
                                    () => toast.error('Failed to copy'),
                                  );
                                }}
                                className="flex items-center gap-1 text-[10px] text-white/50 hover:text-white transition-colors"
                              >
                                <ClipboardPaste className="h-3 w-3" /> Copy
                              </button>
                            </div>
                            <pre className="text-[11px] font-mono text-white/70 whitespace-pre-wrap break-words max-h-48 overflow-y-auto">
                              {rec.suggested_content}
                            </pre>
                          </div>
                        )}
                        <div className="flex items-center gap-4 text-[10px] text-white/35 pt-1">
                          {rec.difficulty && <span>Difficulty: {rec.difficulty}</span>}
                          {typeof rec.total_evidence_refs === 'number' && rec.total_evidence_refs > 0 && (
                            <span>
                              {rec.verified_evidence_count ?? 0}/{rec.total_evidence_refs} evidence refs verified
                            </span>
                          )}
                          {rec.brag_id && <span className="font-mono">BRAG {rec.brag_id.slice(0, 14)}…</span>}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Content Forensics (deterministic deep-read, when present) */}
        {result.content_forensics && (
          <ContentForensicsPanel report={result.content_forensics} />
        )}

        {/* Bottom Action Bar */}
        <div className="fixed bottom-0 left-0 right-0 z-50 border-t border-white/10 bg-[#0a0c0f]/95 backdrop-blur-2xl px-6 py-5">
          <div className="max-w-screen-2xl mx-auto flex flex-wrap gap-3 justify-center sm:justify-end">
            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.985 }}
              onClick={onRerunAudit}
              className="flex items-center gap-3 rounded-2xl bg-white text-black px-8 py-3.5 font-semibold hover:bg-white/90 transition-all"
            >
              <RefreshCcw className="h-5 w-5" />
              Re-scan Page
            </motion.button>

            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.985 }}
              onClick={handleShare}
              className="flex items-center gap-3 rounded-2xl border border-white/20 bg-white/5 text-white px-6 py-3.5 font-semibold hover:bg-white/10 transition-all"
            >
              {shareCopied ? (
                <>
                  <Check className="h-5 w-5 text-emerald-400" />
                  Copied
                </>
              ) : (
                <>
                  <Share2 className="h-5 w-5" />
                  Share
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
