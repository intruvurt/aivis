/**
 * evidenceMetrics.ts — Provenance quality and relevance decay scoring.
 *
 * Provenance measures the integrity of the claim→source chain:
 *   P = 0.35·coverage + 0.25·spanPrecision + 0.20·chainCompleteness + 0.20·sourceDiversity
 *
 * Relevance decay models how fast evidence stops being useful:
 *   R(t) = R₀ · e^(-λt)   where t is days since extraction/validation
 *
 * Both are pure functions — no DB, no env — so they can run at any checkpoint
 * in the crawl/probe state machine and be unit-tested in isolation.
 */

import type { EvidenceItem, EvidenceLedger } from './evidenceLedger.js';
import type { CitationPersistenceMetrics } from '../citationPersistenceService.js';

// ── Public types ─────────────────────────────────────────────────────────────

export interface EvidenceMetrics {
  // Provenance sub-scores (each 0-1)
  sourceCoverage: number;
  spanPrecision: number;
  chainCompleteness: number;
  sourceDiversity: number;
  /** Composite: P = 0.35·coverage + 0.25·span + 0.20·chain + 0.20·diversity */
  provenanceScore: number;

  // Relevance decay
  /** Current relevance, decayed from R₀ by λ·t */
  relevanceScore: number;
  /** λ: decay rate per day, fitted from historical half-life or defaulted */
  relevanceDecayRate: number;
  /** Days until relevance drops to 0.5 × R₀ */
  halfLifeDays: number;
  /** ISO timestamp of the last source validation */
  lastValidatedAt: string;

  // Thresholds (for caller alerting)
  weaklyGrounded: boolean;      // provenanceScore < 0.7
  refreshFrequently: boolean;   // halfLifeDays < 30
  citationGapRisk: boolean;     // sourceCoverage < 0.8
  hallucRisk: boolean;          // spanPrecision < 0.6
}

export interface ProvenanceInput {
  ledger: EvidenceLedger;
  /** Optional: historical citation persistence for decay fitting */
  persistence?: Pick<CitationPersistenceMetrics, 'citationHalfLifeDays' | 'persistenceRate'> | null;
  /** Override: explicit R₀ (default 1.0) */
  initialRelevance?: number;
  /** Override: ISO timestamp for "now" (default: Date.now()) */
  now?: string;
}

// ── Constants ────────────────────────────────────────────────────────────────

/** Provenance sub-score weights (must sum to 1.0) */
const W_COVERAGE   = 0.35;
const W_SPAN       = 0.25;
const W_CHAIN      = 0.20;
const W_DIVERSITY  = 0.20;

/** Default content half-life when no historical data exists (days) */
const DEFAULT_HALF_LIFE_DAYS = 45;

/** Maximum plausible half-life for content relevance (days) */
const MAX_HALF_LIFE_DAYS = 365;

// ── Provenance sub-scores ────────────────────────────────────────────────────

/**
 * Source coverage: fraction of evidence items that have at least one source.
 * Items with status='error' are excluded from the denominator (extraction failed,
 * not a coverage gap we can measure).
 */
function computeSourceCoverage(items: EvidenceItem[]): number {
  const measurable = items.filter((i) => i.status !== 'error');
  if (measurable.length === 0) return 0;
  const withSource = measurable.filter((i) => typeof i.source === 'string' && i.source.trim().length > 0);
  return withSource.length / measurable.length;
}

/**
 * Span precision: average confidence of items that are 'present' or 'partial'.
 * Confidence is already 0–1 and captures how tightly the extracted text maps to
 * the claim. Items with status='absent' do not contribute (no span to assess).
 */
function computeSpanPrecision(items: EvidenceItem[]): number {
  const scored = items.filter((i) => i.status === 'present' || i.status === 'partial');
  if (scored.length === 0) return 0;
  const total = scored.reduce((s, i) => s + i.confidence, 0);
  return total / scored.length;
}

/**
 * Chain completeness: fraction of items that have BOTH a source AND a selector
 * (or attribute). A full evidence chain needs: claim → source URL → DOM selector
 * (structural) or attribute path. Missing selector = extraction without a
 * traceable DOM anchor = incomplete chain.
 */
function computeChainCompleteness(items: EvidenceItem[]): number {
  const present = items.filter((i) => i.status === 'present' || i.status === 'partial');
  if (present.length === 0) return 0;
  const complete = present.filter(
    (i) =>
      typeof i.source === 'string' &&
      i.source.trim().length > 0 &&
      (typeof i.selector === 'string' && i.selector.trim().length > 0 ||
       typeof i.attribute === 'string' && i.attribute.trim().length > 0),
  );
  return complete.length / present.length;
}

/**
 * Source diversity: evidence from multiple distinct source domains is harder to
 * hallucinate and more defensible. Score is based on unique source hostnames
 * relative to the number of sourced items.
 *
 * 1 unique source   → 0.2 (single page, high correlation risk)
 * 2 unique sources  → 0.5
 * 3 unique sources  → 0.75
 * 4+                → 1.0
 *
 * Items with no source don't contribute to diversity (already penalised by
 * sourceCoverage).
 */
function computeSourceDiversity(items: EvidenceItem[]): number {
  const sources = items
    .map((i) => i.source)
    .filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
  if (sources.length === 0) return 0;

  const hostnames = new Set(
    sources.map((s) => {
      try { return new URL(s).hostname; } catch { return s; }
    }),
  );

  const count = hostnames.size;
  if (count >= 4) return 1.0;
  if (count === 3) return 0.75;
  if (count === 2) return 0.5;
  return 0.2;
}

// ── Relevance decay ──────────────────────────────────────────────────────────

/** Convert half-life (days) to exponential decay rate λ = ln(2) / halfLife */
function halfLifeToDecayRate(halfLifeDays: number): number {
  return Math.LN2 / Math.max(halfLifeDays, 1);
}

/**
 * Compute relevance at time t: R(t) = R₀ · e^(-λ·t)
 * t is in days, clamped to [0, ∞).
 */
function decayedRelevance(r0: number, decayRate: number, ageDays: number): number {
  return r0 * Math.exp(-decayRate * Math.max(ageDays, 0));
}

/**
 * Fit half-life from historical citation persistence data.
 * Uses citationHalfLifeDays when available; falls back to DEFAULT_HALF_LIFE_DAYS.
 * Clamps to MAX_HALF_LIFE_DAYS to avoid absurdly long forecasts.
 */
function fitHalfLife(
  persistence: Pick<CitationPersistenceMetrics, 'citationHalfLifeDays' | 'persistenceRate'> | null | undefined,
): number {
  if (persistence?.citationHalfLifeDays != null && persistence.citationHalfLifeDays > 0) {
    return Math.min(persistence.citationHalfLifeDays, MAX_HALF_LIFE_DAYS);
  }
  // No historical half-life: infer from persistence rate if available.
  // If persistence is 0.9, decay is slow; if 0.3, decay is fast.
  if (persistence?.persistenceRate != null && persistence.persistenceRate > 0) {
    // Treat one 90-day window as t=90 and solve: rate = e^(-λ·90)
    const λ = -Math.log(persistence.persistenceRate) / 90;
    if (λ > 0) return Math.min(Math.LN2 / λ, MAX_HALF_LIFE_DAYS);
  }
  return DEFAULT_HALF_LIFE_DAYS;
}

// ── Main computation ─────────────────────────────────────────────────────────

/**
 * Compute full EvidenceMetrics from a ledger and optional persistence history.
 *
 * Checkpoints in the crawl/probe pipeline where this should be called:
 *   1. After crawl — ledger from HTML extraction.
 *   2. After probe query generation — same ledger, same score reflects signal quality.
 *   3. After citation evaluation — attach persistence metrics for decay fit.
 *
 * Compare checkpoints to diagnose:
 *   - Stable P, falling R  → content traceable but no longer useful, refresh source.
 *   - Both falling          → source is stale or extraction drifting.
 *   - Strong R, weak P     → answer may be useful but not defensible.
 */
export function computeEvidenceMetrics(input: ProvenanceInput): EvidenceMetrics {
  const { ledger, persistence, initialRelevance = 1.0, now } = input;
  const items = ledger.items;

  // ── Provenance sub-scores ──
  const sourceCoverage    = computeSourceCoverage(items);
  const spanPrecision     = computeSpanPrecision(items);
  const chainCompleteness = computeChainCompleteness(items);
  const sourceDiversity   = computeSourceDiversity(items);

  const provenanceScore =
    W_COVERAGE  * sourceCoverage +
    W_SPAN      * spanPrecision +
    W_CHAIN     * chainCompleteness +
    W_DIVERSITY * sourceDiversity;

  // ── Relevance decay ──
  const halfLifeDays     = fitHalfLife(persistence);
  const relevanceDecayRate = halfLifeToDecayRate(halfLifeDays);

  const extractedAt  = new Date(ledger.extractedAt);
  const nowDate      = now ? new Date(now) : new Date();
  const ageDays      = (nowDate.getTime() - extractedAt.getTime()) / (1000 * 60 * 60 * 24);

  const relevanceScore = decayedRelevance(initialRelevance, relevanceDecayRate, ageDays);
  const lastValidatedAt = ledger.extractedAt;

  return {
    sourceCoverage:      round(sourceCoverage),
    spanPrecision:       round(spanPrecision),
    chainCompleteness:   round(chainCompleteness),
    sourceDiversity:     round(sourceDiversity),
    provenanceScore:     round(provenanceScore),
    relevanceScore:      round(relevanceScore),
    relevanceDecayRate:  round(relevanceDecayRate, 6),
    halfLifeDays:        Math.round(halfLifeDays),
    lastValidatedAt,
    weaklyGrounded:      provenanceScore < 0.7,
    refreshFrequently:   halfLifeDays < 30,
    citationGapRisk:     sourceCoverage < 0.8,
    hallucRisk:          spanPrecision < 0.6,
  };
}

function round(n: number, decimals = 4): number {
  const factor = 10 ** decimals;
  return Math.round(n * factor) / factor;
}

// ── Checkpoint comparison ────────────────────────────────────────────────────

export interface MetricsCheckpoint {
  label: 'crawl' | 'extraction' | 'probe_generation' | 'citation_evaluation';
  metrics: EvidenceMetrics;
  timestamp: string;
}

export type ProvenanceDecayDiagnosis =
  | 'healthy'
  | 'content_stale_not_untraceable'  // P stable, R falling
  | 'source_drift'                    // both falling
  | 'useful_but_undefensible'         // R strong, P weak
  | 'degraded';                       // both weak from the start

/**
 * Compare two checkpoints and return a qualitative diagnosis.
 * Used by the pipeline to decide whether to re-crawl or flag low-confidence.
 */
export function diagnoseProvenanceDecay(
  earlier: MetricsCheckpoint,
  later: MetricsCheckpoint,
): ProvenanceDecayDiagnosis {
  const pDelta = later.metrics.provenanceScore - earlier.metrics.provenanceScore;
  const rDelta = later.metrics.relevanceScore  - earlier.metrics.relevanceScore;

  const pFalling = pDelta < -0.05;
  const rFalling = rDelta < -0.05;

  if (!pFalling && !rFalling) return 'healthy';
  if (!pFalling && rFalling)  return 'content_stale_not_untraceable';
  if (pFalling  && rFalling)  return 'source_drift';

  // P falling but R not: useful but losing traceability
  if (later.metrics.relevanceScore >= 0.7 && later.metrics.provenanceScore < 0.7) {
    return 'useful_but_undefensible';
  }

  if (later.metrics.provenanceScore < 0.5 && later.metrics.relevanceScore < 0.5) {
    return 'degraded';
  }

  return 'source_drift';
}
