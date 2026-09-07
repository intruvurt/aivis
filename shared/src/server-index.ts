// Server-safe shared entrypoint
// This file generates server-index.d.ts during the shared build step.
// The actual runtime is server-index.js (hand-tuned for ESM compatibility).

// Re-export full runtime surface used by backend code
export * from "./index.js";

// Provide lightweight runtime shims for subpath imports the server expects.
// These modules are NOT re-exported by ./index.js so they are safe to add here.
export * from "./audit.js";
export * from "./auditObservability.js";
export * from "./evidence.js";
export * from "./telemetry.js";
export * from "./analytics.js";
export * from "./bragContract.js";
export * from "./entityTemplates.js";

// Export billing values explicitly to avoid reintroducing the legacy
// getRequiredPlanForBillingFeature star-export collision.
export {
  BILLING_FEATURE_REQUIRED_PLAN,
  WEBHOOK_EVENT_TYPES,
  DATASET_VERTICALS,
} from "./billing.js";

// Re-export comprehensive billing plan exports for server consumers
// These are not star-re-exported from index.js to avoid collisions
// Note: ./plans.js is a runtime stub; ./types/plans has the full type declarations
export {
  CANONICAL_BILLING_PLANS,
  canonicalizeBillingTier,
  getPlanPriceId,
  findPlanByStripePriceId,
  getPlan,
  getRequiredPlanForBillingFeature,
  hasPlanFeature,
} from "./types/plans";

export default undefined;
