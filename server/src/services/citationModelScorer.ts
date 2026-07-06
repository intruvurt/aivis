/**
 * Citation Model Scorer
 *
 * Probabilistic citation-readiness ranker. Takes normalised 0-100 dimension
 * inputs (derived from the canonical 7-dimension CITE LEDGER scoring result)
 * and produces a multi-signal CitationModelResult: ledger score, trust,
 * retrieval, citation probability, stability, final rank, grade, and an
 * eligibility gate.
 *
 * This is a predictive layer, not a replacement for the deterministic
 * scoreEvidence() function. It is called *after* scoreEvidence() and
 * its outputs are appended to the audit JSON under citation_model_rank.
 */

import type { ScoringCategory, ScoringResult } from '@aivis/shared-types';

// ─── Public interfaces ────────────────────────────────────────────────────

export interface LedgerInput {
  schema: number;       // 0-100  – schema_structured_data
  semantic: number;     // 0-100  – content_depth
  technical: number;    // 0-100  – technical_seo
  authority: number;    // 0-100  – security_trust
  citation: number;     // 0-100  – meta_tags_og (citation-readiness proxy)
  retrieval: number;    // 0-100  – ai_readability
  freshness: number;    // 0-100  – heading_structure / technical composite
  // optional realtime enrichment signals
  crawlability?: number;    // technical SEO crawlability signal
  chunkClarity?: number;    // heading_structure (chunk clarity)
  entityDensity?: number;   // entity density from schema analysis
  citationLinks?: number;   // external citation link count
  aiMentions?: number;      // AI system mentions from mention tracker
}

export interface CitationModelResult {
  ledgerScore: number;
  trustScore: number;
  retrievalScore: number;
  citationProbability: number;
  stabilityScore: number;
  finalModelRank: number;
  grade: string;
  eligibleForCitation: boolean;
}

// ─── Weight constants ─────────────────────────────────────────────────────

const WEIGHTS = {
  schema: 0.14,
  semantic: 0.16,
  technical: 0.15,
  authority: 0.15,
  citation: 0.16,
  retrieval: 0.16,
  freshness: 0.08,
} as const;

const THRESHOLDS = {
  MIN_RETRIEVAL: 55,
  MIN_AUTHORITY: 50,
  MIN_CITATION: 50,
  MIN_TECHNICAL: 60,
} as const;

// ─── Core scorer ──────────────────────────────────────────────────────────

export function scoreCitationModel(input: LedgerInput): CitationModelResult {
  const ledgerScore =
    input.schema * WEIGHTS.schema +
    input.semantic * WEIGHTS.semantic +
    input.technical * WEIGHTS.technical +
    input.authority * WEIGHTS.authority +
    input.citation * WEIGHTS.citation +
    input.retrieval * WEIGHTS.retrieval +
    input.freshness * WEIGHTS.freshness;

  const trustScore =
    input.authority * 0.35 +
    input.technical * 0.25 +
    input.citation * 0.25 +
    input.schema * 0.15;

  const chunkBonus = (input.chunkClarity ?? 0) * 0.15;
  const entityBonus = (input.entityDensity ?? 0) * 0.10;
  const retrievalScore =
    input.retrieval * 0.55 +
    input.semantic * 0.20 +
    input.schema * 0.10 +
    chunkBonus +
    entityBonus;

  let citationProbability =
    trustScore * 0.35 +
    retrievalScore * 0.40 +
    input.citation * 0.25;

  if ((input.aiMentions ?? 0) > 20) citationProbability += 5;
  if ((input.citationLinks ?? 0) > 50) citationProbability += 4;
  if (input.technical < 50) citationProbability -= 10;
  if (input.schema < 40) citationProbability -= 6;
  citationProbability = Math.max(0, Math.min(100, citationProbability));

  const stabilityScore =
    input.freshness * 0.25 +
    input.authority * 0.35 +
    input.citation * 0.20 +
    input.technical * 0.20;

  const finalModelRank =
    ledgerScore * 0.35 +
    citationProbability * 0.40 +
    stabilityScore * 0.25;

  const eligibleForCitation =
    input.retrieval >= THRESHOLDS.MIN_RETRIEVAL &&
    input.authority >= THRESHOLDS.MIN_AUTHORITY &&
    input.citation >= THRESHOLDS.MIN_CITATION &&
    input.technical >= THRESHOLDS.MIN_TECHNICAL;

  let grade = 'F';
  if (finalModelRank >= 95) grade = 'A+';
  else if (finalModelRank >= 90) grade = 'A';
  else if (finalModelRank >= 85) grade = 'A-';
  else if (finalModelRank >= 80) grade = 'B+';
  else if (finalModelRank >= 75) grade = 'B';
  else if (finalModelRank >= 70) grade = 'B-';
  else if (finalModelRank >= 65) grade = 'C+';
  else if (finalModelRank >= 60) grade = 'C';
  else if (finalModelRank >= 55) grade = 'D';

  return {
    ledgerScore: round(ledgerScore),
    trustScore: round(trustScore),
    retrievalScore: round(retrievalScore),
    citationProbability: round(citationProbability),
    stabilityScore: round(stabilityScore),
    finalModelRank: round(finalModelRank),
    grade,
    eligibleForCitation,
  };
}

// ─── Bridge: ScoringResult → LedgerInput ─────────────────────────────────
//
// Maps the canonical avs-v3 scoring result (10 families) to the LedgerInput
// shape used by scoreCitationModel(). This mapping consolidates multiple
// technical and content-focused families into the LedgerInput fields used by
// the probabilistic citation model.
//
// Mapping summary:
//   schema_structured_data       → schema
//   content_depth                → semantic
//   crawlability_bot_access      → technical (primary)
//   renderability_page_speed     → technical (secondary)
//   indexability_link_graph      → technical (tertiary)
//   authority_eeat               → authority
//   citation_signal_quality +
//   meta_tags_open_graph         → citation (proxy)
//   content_depth + entity_heading_signals → retrieval (proxy)
//   entity_heading_signals       → chunkClarity (heading/structure clarity)
//   freshness (LedgerInput.freshness) is computed as a composite when the
//   direct crawlability measure is absent.
export function mapScoringResultToLedgerInput(
  scoring: ScoringResult,
  opts?: {
    entityDensity?: number;
    citationLinks?: number;
    aiMentions?: number;
  },
): LedgerInput {
  const get = (cat: ScoringCategory): number =>
    scoring.categories.find((c) => c.category === cat)?.score_0_100 ?? 0;
  // Extract canonical family scores
  const schemaScore = get('schema_structured_data');
  const contentDepthScore = get('content_depth');
  const crawlabilityScore = get('crawlability_bot_access');
  const renderabilityScore = get('renderability_page_speed');
  const indexabilityScore = get('indexability_link_graph');
  const authorityScore = get('authority_eeat');
  const citationSignalScore = get('citation_signal_quality');
  const metaTagsScore = get('meta_tags_open_graph');
  const headingSignalsScore = get('entity_heading_signals');

  // Technical composite: weighted mix of crawlability, renderability, indexability
  const technicalScore = round(
    crawlabilityScore * 0.5 + renderabilityScore * 0.3 + indexabilityScore * 0.2,
  );

  // Citation proxy: blend citation-like signals and meta tags
  const citationProxy = round(citationSignalScore * 0.6 + metaTagsScore * 0.4);

  // Retrieval proxy: content depth plus heading clarity
  const retrievalProxy = round(contentDepthScore * 0.6 + headingSignalsScore * 0.4);

  // Freshness: prefer explicit crawlability measure, else blend heading + technical
  const freshnessComposite = round(headingSignalsScore * 0.6 + technicalScore * 0.4);

  return {
    schema: schemaScore,
    semantic: contentDepthScore,
    technical: technicalScore,
    authority: authorityScore,
    citation: citationProxy,
    retrieval: retrievalProxy,
    freshness: crawlabilityScore || freshnessComposite,
    chunkClarity: headingSignalsScore,
    entityDensity: opts?.entityDensity,
    citationLinks: opts?.citationLinks,
    aiMentions: opts?.aiMentions,
  };
}

// ─── Internal helpers ─────────────────────────────────────────────────────

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

