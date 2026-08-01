import {
  TIER_LIMITS as CANONICAL_TIER_LIMITS,
  TRIAL_LIMIT_MODIFIER as CANONICAL_TRIAL_LIMIT_MODIFIER,
  UI_DISPLAY_NAMES,
  uiTierFromCanonical as canonicalUiTierFromCanonical,
  getTierDisplayName,
  getTierPositioning,
  getTierAudience,
  getTierLimitsForUser,
  getTierLimits,
} from "./types/index.js";
// Runtime JS from shared/src is copied directly into dist/, where type shims live
// at dist/types/*. Top-level runtime shims must therefore import ./types/*.
// The TypeScript source keeps source-tree-relative imports separately.

// Keep legacy surface area while sourcing values from the canonical contract.
export const CANONICAL_TIERS = [
  "observer",
  "starter",
  "alignment",
  "signal",
  "agency",
  "scorefix",
];

export const TIER_LIMITS = CANONICAL_TIER_LIMITS;
export const TRIAL_LIMIT_MODIFIER = CANONICAL_TRIAL_LIMIT_MODIFIER;

export function uiTierFromCanonical(tier) {
  const normalized = canonicalUiTierFromCanonical(tier);
  return CANONICAL_TIERS.includes(normalized) ? normalized : "unknown";
}

export {
  UI_DISPLAY_NAMES,
  getTierDisplayName,
  getTierPositioning,
  getTierAudience,
  getTierLimitsForUser,
  getTierLimits,
};

export default {
  CANONICAL_TIERS,
  TIER_LIMITS,
  uiTierFromCanonical,
  TRIAL_LIMIT_MODIFIER,
};
