// Compatibility facade — delegate legacy utils API to the canonical services scorer.
// This file intentionally re-exports legacy-named symbols from the canonical
// `services/scoringEngine` so existing imports continue to work while the
// runtime migrates to the canonical implementation.

export {
  // Legacy consumer-facing names kept for backward compat
  scoreEvidence as calculateScores,
  computeBlendedAIVisibilityScore as determineVisibilityStatus,
  computeCitationDivergence,
  computeFactorFreshness,
  // Expose the canonical scorer as-is for advanced consumers
} from '../services/scoringEngine.js';

export { };

