// Server-safe shared entrypoint
// This file generates server-index.d.ts during the shared build step.
// The actual runtime is server-index.js (hand-tuned for ESM compatibility).
//
// IMPORTANT: ./index.js already re-exports the full type surface from
// ../types/index.js including plans, scoring, billing, audit types, etc.
// Do NOT star-re-export additional modules here or Node ESM will throw
// "conflicting star exports" at runtime.

// Re-export the root barrel which includes all canonical types
export * from "./index.js";

// Export billing values explicitly to avoid reintroducing the legacy
// getRequiredPlanForBillingFeature star-export collision.
export {
  BILLING_FEATURE_REQUIRED_PLAN,
  WEBHOOK_EVENT_TYPES,
  DATASET_VERTICALS,
} from "./billing.js";

// Re-export billing plan exports for server consumers from the source location
// (./plans.ts compiles to ./plans.js, NOT ./types/plans.js)
export {
  CANONICAL_BILLING_PLANS,
  canonicalizeBillingTier,
  getPlanPriceId,
  findPlanByStripePriceId,
  getPlan,
  getRequiredPlanForBillingFeature,
  hasPlanFeature,
} from "./plans.js";
export type {
  BillingInterval,
  BillingFeatureKey,
  BillingFeatures,
  PlanKey,
} from "./plans.js";

export default undefined;
