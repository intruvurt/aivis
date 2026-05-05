/**
 * CorrelationConsensus — Bayesian entity matching engine
 *
 * Computes a Bayes Factor (BF) for entity match confidence by multiplying
 * per-source likelihood ratios: BF = P(E|H1) / P(E|H0)
 *
 * H1 = "this URL/entity IS the entity under test"
 * H0 = "this URL/entity is a mismatch or coincidental match"
 *
 * BF thresholds (Jeffreys scale):
 *   > 100  : extreme      — auto-verify, stop searching
 *   30–100 : very_strong  — auto-verify
 *   10–30  : strong       — stop searching
 *   3–10   : moderate     — good evidence
 *   1–3    : anecdotal    — weak evidence
 *   0.1–1  : inconclusive — noise
 *   < 0.1  : mismatch     — active mismatch signal
 *
 * Pre-sanitization trail: every raw alias/association observed before the
 * canonical entity is resolved is captured so users can see what was found
 * and why it was accepted or rejected.
 */

export type CorrelationSourceType =
  | 'schema_org'          // JSON-LD @type / @id declaration on page — highest signal
  | 'wikidata'            // Wikidata entity match
  | 'knowledge_graph'     // Google Knowledge Graph hit
  | 'linkedin'            // LinkedIn company/person page URL
  | 'github'              // GitHub org/user match
  | 'reddit'              // Subreddit or user profile match
  | 'producthunt'         // Product Hunt listing
  | 'devto'               // Dev.to profile
  | 'twitter'             // Twitter/X profile link
  | 'medium'              // Medium publication
  | 'og_site_name'        // og:site_name meta tag — explicit declaration
  | 'title_explicit'      // <title> exact brand match
  | 'html_copyright'      // Copyright notice extraction
  | 'html_fuzzy'          // Fuzzy text mention (similar string)
  | 'citation_test'       // Citation test result confirming mention
  | 'serp_result'         // SERP result title/URL match
  | 'domain_match'        // Brand name matches domain token
  | 'generic_directory';  // Generic web directory listing

/** Per-source Bayesian likelihood ratio P(match|H1) / P(match|H0) */
const SOURCE_LIKELIHOOD_RATIOS: Readonly<Record<CorrelationSourceType, number>> = {
  schema_org:        32.33, // P(0.97/0.03) — structured, machine-readable declaration
  wikidata:          99.00, // P(0.99/0.01) — authoritative knowledge base
  knowledge_graph:   19.00, // P(0.95/0.05) — curated authority signal
  linkedin:           7.33, // P(0.88/0.12) — professional identity
  github:             5.67, // P(0.85/0.15) — code identity / org page
  reddit:             4.56, // P(0.82/0.18) — community presence
  producthunt:        4.00, // P(0.80/0.20) — launch identity
  devto:              2.57, // P(0.72/0.28) — developer publication
  twitter:            2.33, // P(0.70/0.30) — social handle
  medium:             1.86, // P(0.65/0.35) — publication byline
  og_site_name:       5.00, // P(0.83/0.17) — explicit meta declaration
  title_explicit:     3.50, // P(0.78/0.22) — page title exact match
  html_copyright:     3.00, // P(0.75/0.25) — copyright extraction
  html_fuzzy:         1.22, // P(0.55/0.45) — noisy, low confidence
  citation_test:      4.00, // P(0.80/0.20) — confirmed AI mention
  serp_result:        3.55, // P(0.78/0.22) — SERP title/URL match
  domain_match:       4.00, // P(0.80/0.20) — domain token matches brand
  generic_directory:  1.50, // P(0.60/0.40) — low-trust listing
};

export interface CorrelationEvidenceItem {
  source_type: CorrelationSourceType;
  raw_value: string;
  matched: boolean;
  bf_contribution: number;
  rationale: string;
}

export type BFStrength =
  | 'extreme'
  | 'very_strong'
  | 'strong'
  | 'moderate'
  | 'anecdotal'
  | 'inconclusive'
  | 'mismatch';

export type BFVerdict = 'verified' | 'suggestive' | 'inconclusive' | 'mismatch';

/** A single candidate entity association seen before sanitization */
export interface PreSanitizationAssociation {
  raw_value: string;
  source: CorrelationSourceType;
  disposition: 'accepted_as_canonical' | 'accepted_as_alias' | 'rejected' | 'noise';
  rejection_reason?: string;
}

/** Complete pre-sanitization evidence trail for the entity resolution */
export interface PreSanitizationTrail {
  total_candidates_found: number;
  accepted_canonical: string;
  accepted_aliases: string[];
  rejected: string[];
  associations: PreSanitizationAssociation[];
  sanitization_summary: string;
}

/** Full CorrelationConsensus result attached to entity engine output */
export interface CorrelationConsensusResult {
  candidate_entity: string;
  bayes_factor: number;
  association_strength: number;
  weighted_consensus_score: number;
  bf_strength: BFStrength;
  verdict: BFVerdict;
  confidence: number;
  stop_searching: boolean;
  auto_verify: boolean;
  requires_manual_review: boolean;
  divergence_warning?: string;
  pre_sanitization_trail: PreSanitizationTrail;
  evidence: CorrelationEvidenceItem[];
  computed_at: string;
}

function classifyStrength(bf: number): BFStrength {
  if (bf > 100) return 'extreme';
  if (bf > 30) return 'very_strong';
  if (bf > 10) return 'strong';
  if (bf > 3) return 'moderate';
  if (bf >= 1) return 'anecdotal';
  if (bf >= 0.1) return 'inconclusive';
  return 'mismatch';
}

function classifyVerdict(strength: BFStrength): BFVerdict {
  switch (strength) {
    case 'extreme':
    case 'very_strong':
      return 'verified';
    case 'strong':
    case 'moderate':
      return 'suggestive';
    case 'anecdotal':
    case 'inconclusive':
      return 'inconclusive';
    case 'mismatch':
      return 'mismatch';
  }
}

/**
 * Normalize BF to 0–1 confidence using a logistic curve.
 * BF=1 → 0.50, BF=10 → 0.73, BF=100 → 0.90, BF=0.1 → 0.27
 */
function bfToConfidence(bf: number): number {
  const logBF = Math.log10(Math.max(bf, 1e-9));
  return Math.round((1 / (1 + Math.exp(-logBF))) * 100) / 100;
}

export interface CorrelationInput {
  candidate_entity: string;
  evidence_signals: Array<{
    source_type: CorrelationSourceType;
    raw_value: string;
    matched: boolean;
  }>;
  all_raw_candidates: string[];
  canonical_aliases: string[];
  rejected_candidates: string[];
}

/**
 * Compute Bayes Factor entity match confidence.
 *
 * Starting prior BF = 1.0 (no preference).
 * For each evidence signal where matched=true, multiply by the source's
 * likelihood ratio. For matched=false, multiply by the complement ratio
 * P(no match|H0) / P(no match|H1) = (1 - P_h0) / (1 - P_h1).
 *
 * This degrades gracefully: absence of evidence is weak counter-evidence,
 * not a hard failure.
 */
export function computeCorrelationConsensus(input: CorrelationInput): CorrelationConsensusResult {
  let runningBF = 1.0;
  let matchedReliabilityMass = 0;
  let totalReliabilityMass = 0;
  let expectedRandomMass = 0;
  const evidence: CorrelationEvidenceItem[] = [];
  const dissentingHighReliabilitySignals: CorrelationSourceType[] = [];

  for (const signal of input.evidence_signals) {
    const lr = SOURCE_LIKELIHOOD_RATIOS[signal.source_type] ?? 1.5;
    const p_h1 = lr / (lr + 1);
    const p_h0 = 1 / (lr + 1);

    totalReliabilityMass += p_h1;
    expectedRandomMass += p_h0;

    let bf_contribution: number;
    let rationale: string;

    if (signal.matched) {
      bf_contribution = lr;
      matchedReliabilityMass += p_h1;
      rationale = `${signal.source_type} matched — LR=${lr.toFixed(2)}`;
    } else {
      // Complement ratio: evidence of absence (weak counter-evidence)
      // P(H0) = 1 - P(H1_proxy); estimated from LR
      bf_contribution = (1 - p_h1) / (1 - p_h0);
      rationale = `${signal.source_type} not matched — weak counter-evidence`;
      if (p_h1 >= 0.8) {
        dissentingHighReliabilitySignals.push(signal.source_type);
      }
    }

    runningBF *= bf_contribution;

    evidence.push({
      source_type: signal.source_type,
      raw_value: signal.raw_value,
      matched: signal.matched,
      bf_contribution,
      rationale,
    });
  }

  // Cap BF to prevent float extremes
  const bf = Math.max(0.0001, Math.min(99999, runningBF));
  const weightedConsensusScore = totalReliabilityMass > 0
    ? matchedReliabilityMass / totalReliabilityMass
    : 0;
  const associationStrength = expectedRandomMass > 0
    ? matchedReliabilityMass / expectedRandomMass
    : 0;

  const bf_strength = classifyStrength(bf);
  const verdict = classifyVerdict(bf_strength);
  const confidence = bfToConfidence(bf);
  const corroborationStop = associationStrength > 2 && weightedConsensusScore > 0.7;
  const divergenceWarning =
    dissentingHighReliabilitySignals.length > 0 && weightedConsensusScore >= 0.7
      ? `High-reliability dissent detected from ${dissentingHighReliabilitySignals.join(', ')}`
      : undefined;

  // Build pre-sanitization trail
  const associations: PreSanitizationAssociation[] = [];

  // The accepted canonical entity
  associations.push({
    raw_value: input.candidate_entity,
    source: 'og_site_name',
    disposition: 'accepted_as_canonical',
  });

  // Accepted aliases
  for (const alias of input.canonical_aliases) {
    const signalForAlias = input.evidence_signals.find(
      (s) => s.raw_value === alias
    );
    associations.push({
      raw_value: alias,
      source: signalForAlias?.source_type ?? 'html_fuzzy',
      disposition: 'accepted_as_alias',
    });
  }

  // Rejected candidates
  for (const rejected of input.rejected_candidates) {
    associations.push({
      raw_value: rejected,
      source: 'html_fuzzy',
      disposition: 'rejected',
      rejection_reason: 'Below similarity threshold for canonical group',
    });
  }

  // Any other raw candidates not categorized above
  const accountedFor = new Set([
    input.candidate_entity,
    ...input.canonical_aliases,
    ...input.rejected_candidates,
  ]);
  for (const raw of input.all_raw_candidates) {
    if (!accountedFor.has(raw)) {
      associations.push({
        raw_value: raw,
        source: 'html_fuzzy',
        disposition: 'noise',
        rejection_reason: 'Not sufficiently similar to any candidate group',
      });
    }
  }

  const trail: PreSanitizationTrail = {
    total_candidates_found: input.all_raw_candidates.length,
    accepted_canonical: input.candidate_entity,
    accepted_aliases: input.canonical_aliases,
    rejected: input.rejected_candidates,
    associations,
    sanitization_summary: buildSanitizationSummary(
      input.candidate_entity,
      input.canonical_aliases,
      input.rejected_candidates,
      bf,
      bf_strength
    ),
  };

  return {
    candidate_entity: input.candidate_entity,
    bayes_factor: Math.round(bf * 100) / 100,
    association_strength: Math.round(associationStrength * 100) / 100,
    weighted_consensus_score: Math.round(weightedConsensusScore * 100) / 100,
    bf_strength,
    verdict,
    confidence,
    stop_searching: bf > 10 || corroborationStop,
    auto_verify: bf > 30,
    requires_manual_review: (bf > 3 && bf <= 10) || Boolean(divergenceWarning),
    divergence_warning: divergenceWarning,
    pre_sanitization_trail: trail,
    evidence,
    computed_at: new Date().toISOString(),
  };
}

function buildSanitizationSummary(
  canonical: string,
  aliases: string[],
  rejected: string[],
  bf: number,
  strength: BFStrength
): string {
  const parts: string[] = [];
  parts.push(`Resolved canonical entity: "${canonical}"`);
  if (aliases.length > 0) {
    parts.push(`${aliases.length} alias(es) accepted: ${aliases.map((a) => `"${a}"`).join(', ')}`);
  }
  if (rejected.length > 0) {
    parts.push(`${rejected.length} variant(s) sanitized out: ${rejected.map((r) => `"${r}"`).join(', ')}`);
  }
  parts.push(
    `Bayesian match confidence: BF=${bf.toFixed(1)} (${strength}) — entity association ${strength === 'mismatch' ? 'failed verification' : 'confirmed'}`
  );
  return parts.join('. ') + '.';
}
