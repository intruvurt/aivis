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
// Maps the canonical 7-dimension AiVIS Cite Ledger scoring result to the LedgerInput
// shape used by scoreCitationModel(). Call this immediately after
// scoreEvidence() and pass the result straight into scoreCitationModel().
//
// Dimension mapping:
//   schema_structured_data → schema
//   content_depth          → semantic
//   technical_seo          → technical
//   security_trust         → authority
//   meta_tags_og           → citation  (citation-readiness proxy)
//   ai_readability         → retrieval
//   heading_structure      → freshness composite + chunkClarity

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

  const headingScore = get('answer_readiness');
  const technicalScore = get('retrieval_crawl_authority');

  // freshness composite: answer readiness clarity (0.6) + crawl authority (0.4)
  const freshnessComposite = round(headingScore * 0.6 + technicalScore * 0.4);

  return {
    schema: get('structured_data_quality'),
    semantic: get('answer_readiness'),
    technical: technicalScore,
    authority: get('external_corroboration'),
    citation: get('interpretation_stability'),
    retrieval: get('answer_readiness'),
    freshness: get('freshness_maintenance') || freshnessComposite,
    chunkClarity: headingScore,
    entityDensity: opts?.entityDensity,
    citationLinks: opts?.citationLinks,
    aiMentions: opts?.aiMentions,
  };
}

// ─── Internal helpers ─────────────────────────────────────────────────────

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

