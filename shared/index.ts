// Package root barrel: export public runtime modules and types.
export * from './types/index.js';

export * from './domain.js';
export * from './auditDegradation.js';
export * from './entitlements.js';
export * from './entityTemplates.js';
export * from './queryTrustTypes.js';
export * from './auditObservability.js';
export * from './canonicalEvidence.js';
// Avoid re-exporting `serviceAvailability.js` at the runtime barrel because
// it defines a `RedisClient` type that is also exported from
// `auditObservability.js`. Re-exporting both with `export *` can cause
// duplicate-symbol errors when generating .d.ts bundles. Type consumers
// should import cache-specific types from the types bundle instead.

// Re-export billing constant from runtime file (dist/billing.js after build)
export { BILLING_FEATURE_REQUIRED_PLAN } from './billing.js';
