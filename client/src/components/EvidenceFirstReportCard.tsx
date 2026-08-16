/**
 * EVIDENCE-FIRST REPORT CARD — Corporate Edition
 *
 * Redesigned for executive-grade readability: every score surfaces with
 * the evidence that produced it, and every gap surfaces with the
 * recommendation that closes it.
 *
 * Layout order:
 *  1. Domain hero + live score
 *  2. Category grades (A-F with summaries)
 *  3. Evidence coverage metrics
 *  4. Recommendations (summary chunks cross-linked to evidence)
 *  5. Evidence preview (with recommendation back-links)
 *  6. Attribution health / drift signals
 *  7. Actions
 */

import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Eye,
  Info,
  Lock,
  RotateCcw,
  Shield,
  TrendingDown,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type {
  AnalysisResponse,
  AuditEvidenceRecord,
  AuditResult,
  CategoryGrade,
  CanonicalTier,
  Recommendation,
} from '@aivis/shared-types';
import { meetsMinimumTier } from '@aivis/shared-types';

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

interface EvidenceFirstReportCardProps {
  result: AnalysisResponse | AuditResult;
  auditId?: string;
  onReanalyze?: () => void;
  onViewEvidence?: () => void;
  onCompare?: () => void;
  className?: string;
  hideHero?: boolean;
  hideActions?: boolean;
  userTier?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// DATA EXTRACTION UTILITIES
// ─────────────────────────────────────────────────────────────────────────────

function getDomainFromUrl(url: string): string {
  try {
    return new URL(url).hostname || url;
  } catch {
    return url;
  }
}

function getScore(result: AnalysisResponse | AuditResult): number {
  if ('visibility_score' in result) return Math.round(result.visibility_score ?? 0);
  return 0;
}

function getAVS(result: AnalysisResponse | AuditResult) {
  return 'avs' in result ? result.avs : undefined;
}

function getRecommendations(result: AnalysisResponse | AuditResult): Recommendation[] {
  const r = result as unknown as { recommendations?: Recommendation[] };
  return Array.isArray(r.recommendations) ? r.recommendations : [];
}

function getCategoryGrades(result: AnalysisResponse | AuditResult): CategoryGrade[] {
  const r = result as unknown as { category_grades?: CategoryGrade[] };
  return Array.isArray(r.category_grades) ? r.category_grades : [];
}

function getEvidence(result: AnalysisResponse | AuditResult): AuditEvidenceRecord[] {
  return 'evidence' in result && Array.isArray(result.evidence) ? result.evidence : [];
}

/** Canonical confidence accessor: uses confidence_score (primary) or confidence (legacy alias). */
function evConf(ev: AuditEvidenceRecord): number {
  return ev.confidence_score ?? ev.confidence ?? 0;
}

/** Canonical type accessor. */
function evType(ev: AuditEvidenceRecord): string {
  return ev.type ?? ev.source_type ?? 'unknown';
}

/** Canonical extract accessor. */
function evExtract(ev: AuditEvidenceRecord): string {
  return (
    (ev as unknown as { extract?: string }).extract ??
    ev.interpretation ??
    ev.extracted_signal ??
    ''
  );
}

/** Canonical source accessor. */
function evSource(ev: AuditEvidenceRecord): string {
  return (ev as unknown as { source?: string }).source ?? ev.url ?? '';
}

/** Score band below which we surface an "invisible to AI" drift signal. */
const LOW_VISIBILITY_THRESHOLD = 35;

function detectDriftSignals(result: AnalysisResponse | AuditResult): string[] {
  const signals: string[] = [];
  if ('scrape_warning' in result && result.scrape_warning) {
    signals.push(`Crawl limitation: ${result.scrape_warning}`);
  }
  if ('thin_content_warning' in result && result.thin_content_warning) {
    signals.push(`Content concern: ${result.thin_content_warning}`);
  }
  if (
    'analysis_integrity' in result &&
    result.analysis_integrity?.mode &&
    result.analysis_integrity.mode !== 'live'
  ) {
    signals.push(
      `Analysis mode: ${result.analysis_integrity.mode} (not live — results may differ from a live crawl)`
    );
  }
  if ('analysis_integrity' in result && Array.isArray(result.analysis_integrity?.warnings)) {
    for (const w of result.analysis_integrity?.warnings ?? []) {
      if (w) signals.push(w);
    }
  }
  const avs = getAVS(result);
  if (avs && avs.confidence.label === 'low') {
    signals.push(
      `Low confidence (${avs.confidence.score}%) — insufficient crawl depth or evidence agreement`
    );
  } else if (getScore(result) < LOW_VISIBILITY_THRESHOLD) {
    signals.push(
      `Visibility score ${getScore(result)}/100 — entity is likely absent from AI citation systems`
    );
  }
  return signals;
}

type SchemaComplianceView = { score: number; grade: string; notes: string[] };

function getSchemaCompliance(result: AnalysisResponse | AuditResult): SchemaComplianceView | null {
  const candidate = (result as unknown as Record<string, unknown>).google_schema_compliance;
  if (!candidate || typeof candidate !== 'object') return null;
  const c = candidate as Record<string, unknown>;
  const score = Math.max(0, Math.min(100, Math.round(Number(c.score))));
  if (!Number.isFinite(score)) return null;
  const grade = typeof c.grade === 'string' ? c.grade.toUpperCase() : 'N/A';
  const notes = Array.isArray(c.notes)
    ? (c.notes as unknown[]).map(String).filter(Boolean).slice(0, 3)
    : [];
  return { score, grade, notes };
}

// ─────────────────────────────────────────────────────────────────────────────
// VISUAL HELPERS
// ─────────────────────────────────────────────────────────────────────────────

function scoreColor(s: number): string {
  if (s >= 80) return 'text-emerald-300';
  if (s >= 65) return 'text-cyan-400';
  if (s >= 45) return 'text-amber-300';
  return 'text-rose-400';
}

function scoreBg(s: number): string {
  if (s >= 80) return 'from-emerald-500 to-cyan-400';
  if (s >= 65) return 'from-cyan-500 to-cyan-400';
  if (s >= 45) return 'from-amber-500 to-orange-400';
  return 'from-rose-500 to-orange-400';
}

function scoreLabel(s: number): string {
  if (s >= 80) return 'High AI citation probability';
  if (s >= 65) return 'Moderate citation likelihood';
  if (s >= 45) return 'Limited AI visibility detected';
  return 'Minimal AI presence detected';
}

// Covers AuditGrade = 'A' | 'B' | 'C' | 'D' | 'F' and unknown values (N/A fallback)
function gradeColor(g: string): { border: string; bg: string; text: string } {
  const gr = (g ?? '').toUpperCase();
  if (gr === 'A')
    return { border: 'border-emerald-400/30', bg: 'bg-emerald-400/10', text: 'text-emerald-300' };
  if (gr === 'B')
    return { border: 'border-cyan-400/30', bg: 'bg-cyan-400/10', text: 'text-cyan-300' };
  if (gr === 'C')
    return { border: 'border-amber-400/30', bg: 'bg-amber-400/10', text: 'text-amber-300' };
  if (gr === 'D')
    return { border: 'border-orange-400/30', bg: 'bg-orange-400/10', text: 'text-orange-300' };
  // 'F' and any unknown (N/A) both get the failure style
  return { border: 'border-rose-400/30', bg: 'bg-rose-400/10', text: 'text-rose-400' };
}

function priorityBadge(p?: string): { label: string; classes: string } {
  if (p === 'high')
    return { label: 'High', classes: 'bg-rose-500/20 text-rose-300 border-rose-500/40' };
  if (p === 'medium')
    return { label: 'Medium', classes: 'bg-amber-500/20 text-amber-300 border-amber-500/40' };
  return { label: 'Low', classes: 'bg-slate-500/20 text-slate-300 border-slate-500/40' };
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENT 1: DOMAIN HERO
// ─────────────────────────────────────────────────────────────────────────────

function DomainHero({ result }: { result: AnalysisResponse | AuditResult }) {
  const url = 'url' in result ? (result.url ?? '') : '';
  const domain = getDomainFromUrl(url);
  const score = getScore(result);
  const avs = getAVS(result);
  const timestamp = 'analyzed_at' in result ? result.analyzed_at : new Date().toISOString();

  return (
    <div className="relative overflow-hidden border-b border-white/8">
      {/* Background gradient */}
      <div className="absolute inset-0 bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950" />
      <div
        className="absolute inset-0 opacity-20"
        style={{
          background: `radial-gradient(ellipse 80% 60% at 50% -10%, ${score >= 80 ? '#10b981' : score >= 65 ? 'var(--signal)' : score >= 45 ? '#f59e0b' : '#ef4444'} 0%, transparent 70%)`,
        }}
      />

      <div className="relative px-6 py-8 flex items-center gap-6">
        {/* Score dial */}
        <div className="relative w-28 h-28 shrink-0">
          <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
            <circle
              cx="50"
              cy="50"
              r="44"
              fill="none"
              stroke="rgba(255,255,255,0.05)"
              strokeWidth="9"
            />
            <circle
              cx="50"
              cy="50"
              r="44"
              fill="none"
              stroke="url(#heroGrad)"
              strokeWidth="9"
              strokeDasharray={`${score * 2.765} 276.5`}
              strokeLinecap="round"
            />
            <defs>
              <linearGradient id="heroGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop
                  offset="0%"
                  stopColor={
                    score >= 80
                      ? '#10b981'
                      : score >= 65
                        ? '#00e6b8'
                        : score >= 45
                          ? '#f59e0b'
                          : '#ef4444'
                  }
                />
                <stop
                  offset="100%"
                  stopColor={
                    score >= 80
                      ? '#00e6b8'
                      : score >= 65
                        ? '#3b82f6'
                        : score >= 45
                          ? '#f97316'
                          : '#f97316'
                  }
                />
              </linearGradient>
            </defs>
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className={`text-3xl font-black leading-none ${scoreColor(score)}`}>{score}</span>
            <span className="text-[10px] text-slate-400 mt-0.5 tracking-wide">/ 100</span>
          </div>
        </div>

        {/* Identity */}
        <div className="flex-1 min-w-0">
          <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500 mb-1">
            AI Visibility Audit
          </p>
          <h2 className="text-xl font-bold text-white truncate mb-1" title={domain}>
            {domain}
          </h2>
          <p className={`text-sm font-semibold ${scoreColor(score)} mb-2`}>{scoreLabel(score)}</p>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
            <span>
              {new Date(timestamp).toLocaleDateString(undefined, {
                year: 'numeric',
                month: 'short',
                day: 'numeric',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
            {avs && (
              <span className="inline-flex items-center gap-1 rounded-full border border-cyan-400/20 bg-cyan-400/8 px-2.5 py-0.5 text-[11px] text-cyan-300">
                <Zap className="w-3 h-3" /> {avs.confidence.score}% confidence
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENT 2: CATEGORY GRADES
// ─────────────────────────────────────────────────────────────────────────────

function CategoryGradesPanel({ result }: { result: AnalysisResponse | AuditResult }) {
  const grades = getCategoryGrades(result);
  const avs = getAVS(result);
  const [expandedIdx, setExpandedIdx] = useState<number | null>(null);

  // Build display items from category_grades (preferred) or AVS pillars (fallback)
  type GradeItem = {
    label: string;
    grade: string;
    score: number;
    summary: string;
    strengths: string[];
    improvements: string[];
  };
  const items: GradeItem[] = useMemo(() => {
    if (grades.length > 0)
      return grades.map((g) => ({
        label: g.label ?? g.category ?? 'Category',
        grade: g.grade ?? 'N/A',
        score: Math.round(g.score ?? 0),
        summary: g.summary ?? '',
        strengths: Array.isArray(g.strengths) ? g.strengths : [],
        improvements: Array.isArray(g.improvements) ? g.improvements : [],
      }));
    if (avs)
      return Object.values(avs.pillars).map((p) => ({
        label: p.label,
        grade:
          p.score / p.maxPoints >= 0.8
            ? 'A'
            : p.score / p.maxPoints >= 0.65
              ? 'B'
              : p.score / p.maxPoints >= 0.5
                ? 'C'
                : p.score / p.maxPoints >= 0.35
                  ? 'D'
                  : 'F',
        score: Math.round((p.score / Math.max(1, p.maxPoints)) * 100),
        summary: p.summary,
        strengths: [],
        improvements: [],
      }));
    return [];
  }, [grades, avs]);

  if (items.length === 0) return null;

  return (
    <div className="px-6 py-6 border-b border-white/8">
      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500 mb-4">
        Category Breakdown
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {items.map((item, idx) => {
          const gc = gradeColor(item.grade);
          const isOpen = expandedIdx === idx;
          const hasDetail =
            item.summary || item.strengths.length > 0 || item.improvements.length > 0;
          return (
            <div
              key={`cg-${idx}`}
              className={`rounded-xl border ${gc.border} ${gc.bg} overflow-hidden`}
            >
              <div
                className={`flex items-center gap-3 px-4 py-3 ${hasDetail ? 'cursor-pointer' : ''}`}
                onClick={() => hasDetail && setExpandedIdx(isOpen ? null : idx)}
              >
                {/* Grade badge */}
                <div
                  className={`flex-shrink-0 w-10 h-10 rounded-lg flex items-center justify-center border ${gc.border} bg-slate-950/40`}
                >
                  <span className={`text-base font-black ${gc.text}`}>{item.grade}</span>
                </div>

                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{item.label}</p>
                  {/* mini bar */}
                  <div className="mt-1.5 h-1.5 rounded-full bg-slate-800 overflow-hidden w-full">
                    <div
                      className={`h-full rounded-full bg-gradient-to-r ${scoreBg(item.score)}`}
                      style={{ width: `${item.score}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <span className={`text-base font-bold ${gc.text}`}>{item.score}</span>
                  {hasDetail && (
                    <span className="text-slate-600">
                      {isOpen ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </span>
                  )}
                </div>
              </div>

              {isOpen && hasDetail && (
                <div className="border-t border-white/8 px-4 py-3 space-y-3">
                  {item.summary && (
                    <p className="text-xs text-slate-300 leading-relaxed">{item.summary}</p>
                  )}
                  {item.strengths.length > 0 && (
                    <div>
                      <p className="text-[10px] uppercase tracking-wide text-emerald-400/70 mb-1.5">
                        What's working
                      </p>
                      <ul className="space-y-1">
                        {item.strengths.map((s, i) => (
                          <li key={i} className="flex gap-2 text-xs text-slate-300">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                            {s}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {item.improvements.length > 0 && (
                    <div>
                      <p className="text-[10px] uppercase tracking-wide text-amber-400/70 mb-1.5">
                        Gaps to close
                      </p>
                      <ul className="space-y-1">
                        {item.improvements.map((s, i) => (
                          <li key={i} className="flex gap-2 text-xs text-slate-300">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                            {s}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENT 3: EVIDENCE COVERAGE METRICS
// ─────────────────────────────────────────────────────────────────────────────

function EvidenceCoverageRow({ result }: { result: AnalysisResponse | AuditResult }) {
  const evidence = getEvidence(result);
  const schemaCompliance = getSchemaCompliance(result);
  const [schemaOpen, setSchemaOpen] = useState(false);

  const highConf = evidence.filter((e) => evConf(e) >= 0.8).length;
  const medConf = evidence.filter((e) => evConf(e) >= 0.5 && evConf(e) < 0.8).length;

  // Canonical source_type values — any absent type is an attribution gap.
  // We collect both source_type and legacy type alias to handle old and new records.
  const presentSourceTypes = new Set(evidence.map((e) => e.source_type));
  const presentLegacyTypes = new Set(evidence.map((e) => e.type).filter(Boolean));
  const CANONICAL_SOURCE_TYPES: AuditEvidenceRecord['source_type'][] = [
    'citation_engine',
    'trust_layer',
    'entity_graph',
    'ai_provider',
    'mention_tracker',
    'serp_service',
    'rule_engine',
  ];
  // Map to user-readable labels for display
  const SOURCE_TYPE_LABELS: Record<AuditEvidenceRecord['source_type'], string> = {
    citation_engine: 'citation',
    trust_layer: 'trust',
    entity_graph: 'entity graph',
    ai_provider: 'AI provider',
    mention_tracker: 'mention',
    serp_service: 'SERP',
    rule_engine: 'rules',
    pdf: 'PDF',
    image: 'image',
    video: 'video',
    audio: 'audio',
    ocr_text: 'OCR text',
    transcript: 'transcript',
  };
  // A type is "present" if found in either canonical or legacy records
  const LEGACY_TYPE_ALIASES: Record<AuditEvidenceRecord['source_type'], string[]> = {
    citation_engine: ['schema', 'html'],
    trust_layer: ['directory', 'social'],
    entity_graph: ['entity'],
    ai_provider: ['ai'],
    mention_tracker: ['mention'],
    serp_service: ['serp'],
    rule_engine: ['rule'],
    pdf: ['pdf'],
    image: ['image'],
    video: ['video'],
    audio: ['audio'],
    ocr_text: ['ocr'],
    transcript: ['transcript'],
  };
  const missingTypes = CANONICAL_SOURCE_TYPES.filter((st) => {
    if (presentSourceTypes.has(st)) return false;
    const aliases = LEGACY_TYPE_ALIASES[st] ?? [];
    return !aliases.some((a) => presentLegacyTypes.has(a));
  });

  const sc = schemaCompliance;
  const scTone =
    !sc || sc.score < 45
      ? 'border-rose-400/25 from-rose-500/8 to-rose-600/4 text-rose-300'
      : sc.score < 70
        ? 'border-amber-400/25 from-amber-500/8 to-amber-600/4 text-amber-300'
        : 'border-emerald-400/25 from-emerald-500/8 to-emerald-600/4 text-emerald-300';

  return (
    <div className="px-6 py-5 grid grid-cols-2 lg:grid-cols-4 gap-3 border-b border-white/8">
      {/* Total evidence */}
      <div className="rounded-xl border border-emerald-400/20 bg-gradient-to-br from-emerald-500/8 to-transparent p-4">
        <div className="flex items-center gap-2 mb-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          <p className="text-[10px] uppercase tracking-wide text-slate-500">Evidence Collected</p>
        </div>
        <p className="text-3xl font-black text-emerald-300">{evidence.length}</p>
        <div className="mt-2 flex gap-1.5 flex-wrap">
          {highConf > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/20 text-emerald-300">
              High ×{highConf}
            </span>
          )}
          {medConf > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-500/20 text-amber-300">
              Med ×{medConf}
            </span>
          )}
        </div>
      </div>

      {/* Attribution gaps */}
      <div className="rounded-xl border border-amber-400/20 bg-gradient-to-br from-amber-500/8 to-transparent p-4">
        <div className="flex items-center gap-2 mb-2">
          <AlertCircle className="w-4 h-4 text-amber-400" />
          <p className="text-[10px] uppercase tracking-wide text-slate-500">Attribution Gaps</p>
        </div>
        <p className="text-3xl font-black text-amber-300">{missingTypes.length}</p>
        {missingTypes.length > 0 && (
          <p className="mt-2 text-[10px] text-slate-500 leading-relaxed">
            Missing: {missingTypes.map((t) => SOURCE_TYPE_LABELS[t]).join(', ')}
          </p>
        )}
      </div>

      {/* Drift signals */}
      {(() => {
        const signals = detectDriftSignals(result);
        return (
          <div className="rounded-xl border border-rose-400/20 bg-gradient-to-br from-rose-500/8 to-transparent p-4">
            <div className="flex items-center gap-2 mb-2">
              <TrendingDown className="w-4 h-4 text-rose-400" />
              <p className="text-[10px] uppercase tracking-wide text-slate-500">Drift Signals</p>
            </div>
            <p className="text-3xl font-black text-rose-300">{signals.length}</p>
            <p className="mt-2 text-[10px] text-slate-500">
              {signals.length === 0
                ? 'No consistency issues'
                : `${signals.length} issue${signals.length > 1 ? 's' : ''} detected`}
            </p>
          </div>
        );
      })()}

      {/* Schema compliance */}
      <div className={`relative rounded-xl border bg-gradient-to-br ${scTone} p-4`}>
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 opacity-70" />
            <p className="text-[10px] uppercase tracking-wide text-slate-500">Schema Score</p>
          </div>
          {sc && sc.notes.length > 0 && (
            <div
              className="relative"
              onMouseEnter={() => setSchemaOpen(true)}
              onMouseLeave={() => setSchemaOpen(false)}
            >
              <button
                type="button"
                onClick={() => setSchemaOpen((o) => !o)}
                className="w-5 h-5 flex items-center justify-center rounded-full border border-white/15 text-slate-400 hover:text-white"
              >
                <Info className="w-3 h-3" />
              </button>
              {schemaOpen && (
                <div className="absolute right-0 top-6 z-30 w-64 rounded-lg border border-slate-700 bg-slate-950/95 p-3 shadow-2xl text-xs text-slate-200">
                  <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-2">
                    Schema Notes
                  </p>
                  <ul className="space-y-1.5">
                    {sc.notes.map((n, i) => (
                      <li key={i} className="leading-relaxed">
                        {n}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
        <p className={`text-3xl font-black ${sc ? '' : 'text-slate-500'}`}>
          {sc ? sc.score : '--'}
        </p>
        {sc ? (
          <div className="mt-2 flex items-center gap-2">
            <span className="px-2 py-0.5 rounded-full text-[10px] bg-slate-950/40 border border-white/10">
              {sc.grade}
            </span>
            <span className="text-[10px] text-slate-500">
              {sc.notes.length > 0
                ? `${sc.notes.length} fix cue${sc.notes.length > 1 ? 's' : ''}`
                : 'No major gaps'}
            </span>
          </div>
        ) : (
          <p className="mt-2 text-[10px] text-slate-500">Not available</p>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENT 4: RECOMMENDATIONS (summary chunks cross-linked to evidence)
// ─────────────────────────────────────────────────────────────────────────────

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          /* noop */
        }
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }}
      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/15 bg-slate-900/60 text-[11px] text-slate-300 hover:text-white hover:border-white/30 transition-colors"
    >
      <Copy className="w-3 h-3" />
      {copied ? 'Copied!' : 'Copy fix'}
    </button>
  );
}

function RecommendationsPanel({
  result,
  evidenceMap,
  isPaid,
}: {
  result: AnalysisResponse | AuditResult;
  evidenceMap: Map<string, AuditEvidenceRecord>;
  isPaid: boolean;
}) {
  const recs = getRecommendations(result);
  const [showAll, setShowAll] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  if (recs.length === 0) return null;

  // Sort high → medium → low (canonical RecommendationPriority values)
  const PRIORITY_ORDER: Record<string, number> = { high: 0, medium: 1, low: 2 };
  const sorted = [...recs].sort(
    (a, b) => (PRIORITY_ORDER[a.priority] ?? 9) - (PRIORITY_ORDER[b.priority] ?? 9)
  );
  const displayed = showAll ? sorted : sorted.slice(0, 5);

  return (
    <div className="px-6 py-6 border-b border-white/8">
      <div className="flex items-center justify-between mb-5">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
            Action Plan
          </p>
          <p className="text-sm font-semibold text-white mt-0.5">
            {recs.length} Recommendation{recs.length !== 1 ? 's' : ''} — Evidence-Backed
          </p>
        </div>
        {recs.length > 5 && (
          <button
            onClick={() => setShowAll((s) => !s)}
            className="text-xs text-cyan-400 hover:text-cyan-300 transition-colors flex items-center gap-1"
          >
            {showAll ? 'Show fewer' : `Show all ${recs.length}`}
            {showAll ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>
        )}
      </div>

      <div className="space-y-3">
        {displayed.map((rec, idx) => {
          const key = rec.id ?? `rec-${idx}`;
          const isOpen = expandedId === key;
          const badge = priorityBadge(rec.priority);
          const linkedEvidence = (rec.evidence_ids ?? [])
            .slice(0, 2)
            .map((id) => evidenceMap.get(id))
            .filter(Boolean) as AuditEvidenceRecord[];

          return (
            <div
              key={key}
              className="rounded-xl border border-white/8 bg-slate-900/40 overflow-hidden hover:border-white/15 transition-colors"
            >
              {/* Header row */}
              <div
                className="flex items-start gap-3 px-4 py-4 cursor-pointer"
                onClick={() => setExpandedId(isOpen ? null : key)}
              >
                {/* Priority indicator */}
                <div className="shrink-0 mt-0.5">
                  {rec.priority === 'high' ? (
                    <AlertTriangle className="w-4 h-4 text-rose-400" />
                  ) : rec.priority === 'medium' ? (
                    <AlertCircle className="w-4 h-4 text-amber-400" />
                  ) : (
                    <Info className="w-4 h-4 text-slate-500" />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${badge.classes}`}
                    >
                      {badge.label}
                    </span>
                    <span className="text-[10px] text-slate-600 uppercase tracking-wide">
                      {rec.category}
                    </span>
                    {rec.estimatedVisibilityLoss && (
                      <span className="text-[10px] text-rose-400/80">
                        −{rec.estimatedVisibilityLoss} visibility
                      </span>
                    )}
                    {rec.estimated_score_improvement && (
                      <span className="text-[10px] text-emerald-400/80">
                        +{rec.estimated_score_improvement} pts if fixed
                      </span>
                    )}
                  </div>
                  <p className="text-sm font-semibold text-white leading-snug">{rec.title}</p>
                  <p className="text-xs text-slate-400 mt-1 leading-relaxed line-clamp-2">
                    {rec.description}
                  </p>

                  {/* Linked evidence chips */}
                  {linkedEvidence.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      <span className="text-[10px] text-slate-600 mr-1">Evidence:</span>
                      {linkedEvidence.map((ev, ei) => (
                        <span
                          key={ei}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-800 text-[10px] text-slate-400 border border-slate-700/50"
                        >
                          <span className="font-mono text-slate-500">{evType(ev)}</span>
                          <span>{Math.round(evConf(ev) * 100)}%</span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <span className="text-slate-600 shrink-0 mt-0.5">
                  {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </span>
              </div>

              {/* Expanded detail */}
              {isOpen && (
                <div className="border-t border-white/8 px-4 py-4 space-y-4">
                  {/* Impact + difficulty */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="rounded-lg bg-slate-950/60 border border-white/6 p-3">
                      <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-1">
                        Expected Impact
                      </p>
                      <p className="text-xs text-slate-200 leading-relaxed">{rec.impact}</p>
                    </div>
                    <div className="rounded-lg bg-slate-950/60 border border-white/6 p-3">
                      <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-1">
                        Effort
                      </p>
                      <p className="text-xs text-slate-200 leading-relaxed capitalize">
                        {rec.difficulty || 'Unknown'}
                        {rec.estimatedTimeMinutes ? ` · ~${rec.estimatedTimeMinutes} min` : ''}
                      </p>
                    </div>
                  </div>

                  {/* Consequence statement */}
                  {rec.consequenceStatement && (
                    <div className="flex gap-2 rounded-lg border border-rose-400/15 bg-rose-500/5 px-3 py-2.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0 mt-0.5" />
                      <p className="text-xs text-rose-200/80 leading-relaxed">
                        {rec.consequenceStatement}
                      </p>
                    </div>
                  )}

                  {/* Implementation guide */}
                  {rec.implementation && (
                    <div>
                      <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-1.5">
                        How to Fix
                      </p>
                      <p className="text-xs text-slate-300 leading-relaxed">{rec.implementation}</p>
                    </div>
                  )}

                  {/* Copy-paste fix */}
                  {rec.suggested_content && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <p className="text-[10px] uppercase tracking-wide text-emerald-400/80">
                          Copy-Paste Fix
                        </p>
                        <CopyButton text={rec.suggested_content} />
                      </div>
                      <pre className="rounded-lg bg-slate-950/80 border border-white/8 p-3 text-[11px] text-emerald-300/90 font-mono overflow-x-auto whitespace-pre-wrap leading-relaxed">
                        {rec.suggested_content}
                      </pre>
                    </div>
                  )}

                  {/* Full linked evidence */}
                  {linkedEvidence.length > 0 && (
                    <div>
                      <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-2">
                        Supporting Evidence
                      </p>
                      <div className="space-y-2">
                        {linkedEvidence.map((ev, ei) => (
                          <div
                            key={ei}
                            className="rounded-lg bg-slate-950/60 border border-white/6 p-3"
                          >
                            <div className="flex items-center gap-2 mb-1">
                              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-slate-400">
                                {evType(ev)}
                              </span>
                              <span className="text-[10px] text-slate-500">
                                {Math.round(evConf(ev) * 100)}% confidence
                              </span>
                            </div>
                            {evExtract(ev) && (
                              <p className="text-xs text-slate-300 line-clamp-2 leading-relaxed">
                                {evExtract(ev)}
                              </p>
                            )}
                            {evSource(ev) && (
                              <p className="text-[10px] text-slate-600 mt-1 truncate font-mono">
                                {evSource(ev)}
                              </p>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Tier gate for full detail */}
                  {!isPaid && (
                    <div className="flex items-center gap-3 rounded-lg border border-white/10 bg-slate-900/60 px-3 py-2.5">
                      <Lock className="w-3.5 h-3.5 text-slate-500" />
                      <p className="text-xs text-slate-400 flex-1">
                        Full remediation detail + one-click fix available on Alignment plan
                      </p>
                      <Link
                        to="/pricing"
                        className="shrink-0 rounded-md bg-[#22ff6e]/15 px-3 py-1 text-[11px] font-bold text-[#22ff6e] hover:bg-[#22ff6e]/25 transition-colors"
                      >
                        Upgrade
                      </Link>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {!showAll && recs.length > 5 && (
        <button
          onClick={() => setShowAll(true)}
          className="mt-4 w-full rounded-xl border border-white/8 bg-slate-900/40 hover:border-white/15 px-4 py-3 text-sm text-slate-400 hover:text-white transition-colors flex items-center justify-center gap-2"
        >
          <ChevronDown className="w-4 h-4" /> View {recs.length - 5} more recommendations
        </button>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENT 5: EVIDENCE PREVIEW
// ─────────────────────────────────────────────────────────────────────────────

function EvidencePreview({
  result,
  recsByEvidenceId,
}: {
  result: AnalysisResponse | AuditResult;
  recsByEvidenceId: Map<string, Recommendation[]>;
}) {
  const evidence = getEvidence(result);
  const [expanded, setExpanded] = useState(false);
  const displayed = expanded ? evidence : evidence.slice(0, 4);

  if (evidence.length === 0) {
    return (
      <div className="px-6 py-6 border-b border-white/8">
        <p className="text-[10px] uppercase tracking-[0.18em] text-slate-500 mb-3">
          Evidence Records
        </p>
        <p className="text-sm text-slate-500 italic">
          No evidence records available for this audit
        </p>
      </div>
    );
  }

  return (
    <div className="px-6 py-6 border-b border-white/8">
      <div className="flex items-center justify-between mb-4">
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
          Evidence Records
        </p>
        <span className="text-[10px] text-slate-600">{evidence.length} total</span>
      </div>

      <div className="space-y-2.5">
        {displayed.map((ev, idx) => {
          const conf = Math.round(evConf(ev) * 100);
          const confColor =
            conf >= 80 ? 'text-emerald-300' : conf >= 50 ? 'text-amber-300' : 'text-rose-300';
          const linkedRecs = ev.id ? (recsByEvidenceId.get(ev.id) ?? []) : [];
          const src = evSource(ev);
          const extract = evExtract(ev);

          return (
            <div
              key={`ev-${idx}`}
              className="rounded-xl border border-white/8 bg-slate-900/30 hover:border-white/15 transition-colors overflow-hidden"
            >
              <div className="flex items-start gap-3 px-4 py-3">
                {/* Type badge */}
                <span className="shrink-0 mt-0.5 px-2 py-1 rounded-md bg-slate-800 text-[10px] font-mono text-slate-400 border border-slate-700/50">
                  {evType(ev)}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1.5">
                    <span className={`text-[10px] font-semibold ${confColor}`}>
                      {conf}% confidence
                    </span>
                    {src && (
                      <span className="text-[10px] text-slate-600 truncate font-mono">{src}</span>
                    )}
                    <ExternalLink className="w-3 h-3 text-slate-700 shrink-0" />
                  </div>
                  {extract && (
                    <p className="text-xs text-slate-300 leading-relaxed line-clamp-2">{extract}</p>
                  )}
                  {/* Back-link to recommendations */}
                  {linkedRecs.length > 0 && (
                    <div className="mt-2 flex items-center gap-1.5 flex-wrap">
                      <ArrowRight className="w-3 h-3 text-cyan-500/70" />
                      <span className="text-[10px] text-slate-600">Informs:</span>
                      {linkedRecs.slice(0, 2).map((r, ri) => (
                        <span
                          key={ri}
                          className="text-[10px] text-cyan-400/80 border border-cyan-400/20 bg-cyan-400/5 rounded px-1.5 py-0.5 truncate max-w-[160px]"
                        >
                          {r.title}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {evidence.length > 4 && (
        <button
          onClick={() => setExpanded((e) => !e)}
          className="mt-3 w-full rounded-xl border border-white/8 bg-slate-900/30 hover:border-white/15 px-4 py-2.5 text-xs text-slate-400 hover:text-white transition-colors flex items-center justify-center gap-2"
        >
          {expanded ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" /> Collapse
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" /> View all {evidence.length} evidence records
            </>
          )}
        </button>
      )}
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENT 6: ATTRIBUTION HEALTH
// ─────────────────────────────────────────────────────────────────────────────

function AttributionHealth({ result }: { result: AnalysisResponse | AuditResult }) {
  const signals = detectDriftSignals(result);
  if (signals.length === 0) {
    return (
      <div className="px-6 py-5 border-b border-white/8 flex items-center gap-3">
        <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" />
        <div>
          <p className="text-sm font-semibold text-emerald-300">No drift signals detected</p>
          <p className="text-xs text-slate-500 mt-0.5">
            Content is consistent and structurally ready for AI citation.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="px-6 py-5 border-b border-white/8">
      <div className="flex items-center gap-2 mb-3">
        <AlertCircle className="w-4 h-4 text-amber-400" />
        <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
          Attribution Health
        </p>
      </div>
      <div className="space-y-2">
        {signals.map((s, i) => (
          <div
            key={i}
            className="flex gap-3 rounded-lg border border-amber-400/15 bg-amber-500/5 px-3 py-2.5"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
            <p className="text-xs text-amber-200/80 leading-relaxed">{s}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENT 7: AVS CONFIDENCE BREAKDOWN
// ─────────────────────────────────────────────────────────────────────────────

function ConfidenceBreakdown({ result }: { result: AnalysisResponse | AuditResult }) {
  const avs = getAVS(result);
  if (!avs) return null;

  const topReasons = avs.reasons.slice(0, 3);

  return (
    <div className="px-6 py-6 border-b border-white/8">
      <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500 mb-4">
        Score Rationale
      </p>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Top deductions */}
        {topReasons.length > 0 && (
          <div className="rounded-xl border border-white/8 bg-slate-900/30 p-4">
            <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-3">
              Top Score Deductions
            </p>
            <div className="space-y-2.5">
              {topReasons.map((r, i) => (
                <div key={i} className="rounded-lg border border-rose-400/10 bg-rose-500/5 p-3">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-sm font-semibold text-white leading-snug">{r.issue}</p>
                    <span className="text-xs font-bold text-rose-300 shrink-0">
                      −{r.impact.toFixed(1)}
                    </span>
                  </div>
                  <p className="text-[10px] uppercase tracking-wide text-slate-600 mt-0.5 mb-1">
                    {r.pillar}
                  </p>
                  <p className="text-xs text-slate-400 leading-relaxed">{r.rationale}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Confidence basis */}
        <div className="rounded-xl border border-white/8 bg-slate-900/30 p-4">
          <p className="text-[10px] uppercase tracking-wide text-slate-500 mb-3">
            Confidence Basis
          </p>
          <div className="space-y-3">
            {[
              { label: 'Data Completeness', value: avs.confidence.components.dataCompleteness },
              { label: 'Crawl Depth', value: avs.confidence.components.crawlDepth },
              { label: 'Evidence Agreement', value: avs.confidence.components.evidenceAgreement },
            ].map(({ label, value }) => (
              <div key={label}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-slate-400">{label}</span>
                  <span className={`font-semibold ${scoreColor(value)}`}>{value}%</span>
                </div>
                <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full rounded-full bg-gradient-to-r ${scoreBg(value)}`}
                    style={{ width: `${value}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs text-slate-500 leading-relaxed">{avs.confidence.basis}</p>
          {avs.methodology && (
            <p className="mt-2 text-[10px] text-slate-600 leading-relaxed">{avs.methodology}</p>
          )}
        </div>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// COMPONENT 8: ACTIONS
// ─────────────────────────────────────────────────────────────────────────────

function ActionBar({
  onReanalyze,
  onViewEvidence,
  onCompare,
}: {
  onReanalyze?: () => void;
  onViewEvidence?: () => void;
  onCompare?: () => void;
}) {
  return (
    <div className="px-6 py-5 flex gap-2.5 flex-wrap">
      <button
        onClick={onReanalyze}
        disabled={!onReanalyze}
        className="flex-1 min-w-[120px] px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
      >
        <RotateCcw className="w-3.5 h-3.5" /> Re-analyze
      </button>
      <button
        onClick={onViewEvidence}
        disabled={!onViewEvidence}
        className="flex-1 min-w-[120px] px-4 py-2.5 rounded-xl border border-white/12 bg-slate-800/60 hover:bg-slate-700/60 text-white text-sm font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
      >
        <Eye className="w-3.5 h-3.5" /> Evidence Registry
      </button>
      <button
        onClick={onCompare}
        disabled={!onCompare}
        className="flex-1 min-w-[120px] px-4 py-2.5 rounded-xl border border-white/12 bg-slate-800/60 hover:bg-slate-700/60 text-white text-sm font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2"
      >
        <Zap className="w-3.5 h-3.5" /> Compare Scores
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// MAIN EXPORT
// ─────────────────────────────────────────────────────────────────────────────

export function EvidenceFirstReportCard({
  result,
  auditId: _auditId,
  onReanalyze,
  onViewEvidence,
  onCompare,
  className = '',
  hideHero = false,
  hideActions = false,
  userTier = 'observer',
}: EvidenceFirstReportCardProps) {
  const isPaid = meetsMinimumTier(userTier as CanonicalTier, 'alignment');

  // Build cross-link maps once
  const { evidenceMap, recsByEvidenceId } = useMemo(() => {
    const evidence = getEvidence(result);
    const recs = getRecommendations(result);

    const eMap = new Map<string, AuditEvidenceRecord>();
    evidence.forEach((ev) => {
      if (ev.id) eMap.set(ev.id, ev);
    });

    const rByE = new Map<string, Recommendation[]>();
    recs.forEach((rec) => {
      (rec.evidence_ids ?? []).forEach((eid) => {
        if (!rByE.has(eid)) rByE.set(eid, []);
        rByE.get(eid)!.push(rec);
      });
    });

    return { evidenceMap: eMap, recsByEvidenceId: rByE };
  }, [result]);

  return (
    <div
      className={`rounded-2xl border border-white/8 overflow-hidden bg-slate-950/60 backdrop-blur shadow-2xl ${className}`}
    >
      {/* 1. Hero */}
      {!hideHero && <DomainHero result={result} />}

      {/* 2. Category grades */}
      <CategoryGradesPanel result={result} />

      {/* 3. Evidence metrics */}
      <EvidenceCoverageRow result={result} />

      {/* 4. Score rationale (AVS) */}
      <ConfidenceBreakdown result={result} />

      {/* 5. Recommendations with evidence cross-links */}
      <RecommendationsPanel result={result} evidenceMap={evidenceMap} isPaid={isPaid} />

      {/* 6. Evidence preview with rec back-links */}
      {isPaid ? (
        <EvidencePreview result={result} recsByEvidenceId={recsByEvidenceId} />
      ) : (
        <div className="border-t border-white/8 px-6 py-5">
          <div className="relative rounded-xl border border-white/8 overflow-hidden">
            <div className="blur-sm pointer-events-none select-none p-4 space-y-2">
              <div className="h-3 w-3/4 rounded bg-white/8" />
              <div className="h-3 w-1/2 rounded bg-white/8" />
              <div className="h-3 w-2/3 rounded bg-white/8" />
            </div>
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-slate-950/60 backdrop-blur-sm">
              <p className="text-xs font-semibold text-white/70">
                Evidence records — Alignment tier
              </p>
              <Link
                to="/pricing"
                className="rounded-lg bg-[#22ff6e] px-4 py-1.5 text-xs font-bold text-black hover:bg-[#1ae060] transition-colors"
              >
                Unlock evidence detail
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* 7. Attribution health */}
      <AttributionHealth result={result} />

      {/* 8. Actions */}
      {!hideActions && (
        <ActionBar
          onReanalyze={onReanalyze}
          onViewEvidence={onViewEvidence}
          onCompare={onCompare}
        />
      )}
    </div>
  );
}

export default EvidenceFirstReportCard;
