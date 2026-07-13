// Compatibility facade — delegate legacy utils API to the canonical services scorer.
// This file intentionally re-exports legacy-named symbols from the canonical
// `services/scoringEngine` so existing imports continue to work while the
// runtime migrates to the canonical implementation.

import { scoreEvidence, computeBlendedAIVisibilityScore, computeCitationDivergence, computeFactorFreshness } from '../services/scoringEngine.js';
import { computeScores as legacyComputeScores, computeScoresLegacy } from '../lib/utils/scoringRecommendations.js';

/**
 * Backwards-compatible `calculateScores` adapter.
 * Calls the legacy adapter which delegates to the canonical scorer and
 * returns the legacy-shaped components expected by older callers/tests.
 */
export function calculateScores(...args: any[]) {
  // If callers pass in the full evidence array as the first arg, the legacy
  // adapter expects (evidence, discoveryData, technicalData, contentData).
  // Prefer legacy top-level shape when available
  if (typeof computeScoresLegacy === 'function') {
    return computeScoresLegacy(args[0] ?? [], args[1], args[2], args[3]);
  }
  return legacyComputeScores(args[0] ?? [], args[1], args[2], args[3]);
}

export {
  // Expose canonical helpers for advanced callers under their canonical names
  computeBlendedAIVisibilityScore,
  computeCitationDivergence,
  computeFactorFreshness,
  scoreEvidence as scoreEvidenceCanonical,
};

/**
 * Legacy helper: determineVisibilityStatus
 * Maps an overall numeric score into a legacy visibility status string.
 * Kept as a small compatibility shim so callers like the forensic pipeline
 * receive the expected `visible|risky|invisible` string.
 */
export function determineVisibilityStatus(overallScore: number): string {
  if (overallScore >= 75) return 'visible';
  if (overallScore >= 45) return 'risky';
  return 'invisible';
}

/**
 * Normalize a canonical scoring result into the legacy shape used by older
 * consumers. This function performs an explicit, auditable mapping and
 * intentionally does NOT mutate the canonical result. Callers should prefer
 * to consume the canonical shape when possible; this adapter exists to
 * preserve API compatibility during gradual migration.
 */
export function normalizeLegacyScoreResult(canonicalResult: any) {
  const findCategory = (key: string) => {
    const cat = (canonicalResult?.categories || []).find((c: any) => c.category === key);
    return cat ? (cat.score_0_100 ?? 0) : 0;
  };

  const technicalScore = Math.round(
    // average of crawlability, renderability and security families
    (findCategory('crawlability_bot_access') + findCategory('renderability_page_speed') + findCategory('security_trust_signals')) / 3,
  );

  const authorityScore = Math.round(findCategory('authority_eeat') || findCategory('indexability_link_graph') || 0);

  const contentScore = Math.round(findCategory('content_depth') || 0);

  // Visibility status: map from overall_score using legacy thresholds.
  const overall = canonicalResult?.overall_score ?? 0;
  const visibilityStatus = overall >= 75 ? 'visible' : overall >= 45 ? 'risky' : 'invisible';

  return {
    technicalScore,
    authorityScore,
    contentScore,
    visibilityStatus,
    // preserve the canonical payload for callers that need full detail
    canonical: canonicalResult,
  };
}

