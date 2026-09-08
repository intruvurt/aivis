// src/index.ts — package runtime barrel.
//
// The canonical type surface AND runtime constants live in `shared/types/index.ts`
// (the aggregated types barrel). That barrel already re-exports plans, telemetry
// types, scoring constants, queryTrustTypes, entityTemplates, domain,
// entitlements, extension, auditDegradation, billing (BILLING_FEATURE_REQUIRED_PLAN),
// and defines CanonicalTier/TIER_LIMITS/PRICING/TOOL_CREDIT_COSTS/MILESTONES
// inline. Re-exporting those same modules here would produce duplicate-export
// errors during declaration emit.
//
// This barrel simply re-exports the root types barrel so the package root
// exposes the full type + runtime surface. The scoring default export is
// preserved for legacy consumers.

// Re-export the compiled types barrel and an explicit compatibility
// surface for named types the server imports directly. Keep the
// compatibility barrel minimal and additive only.
export * from '../types/index.js';

// Explicitly re-export the billing contract used by server consumers. The root
// package barrel must include these named types even though they are also
// aggregated by ../types/index.js; explicit exports avoid the TypeScript
// ambiguity that otherwise drops them from the generated .d.ts surface.
export {
    CANONICAL_BILLING_PLANS,
    canonicalizeBillingTier,
    getPlanPriceId,
    findPlanByStripePriceId,
    getPlan,
    getRequiredPlanForBillingFeature,
    hasPlanFeature,
} from './plans.js';
export type {
    BillingInterval,
    BillingFeatureKey,
    BillingFeatures,
    PlanKey,
    LegacyPlanShape,
} from './plans.js';

// NOTE: compatibility barrel `src/types/index-exports.ts` contained named-type
// re-exports that are already exported by ../types/index.ts. Re-exporting it
// here causes duplicate-export errors during declaration emit. If additional
// compatibility-only names are required in future, add explicit named exports
// below instead of `export *` to avoid collisions.

// Default export for legacy consumers
export { default as scoring } from './scoring.js';

// Canonical entity identity and intent taxonomy
export * from './canonicalEntity.js';
export * from './canonicalIntent.js';