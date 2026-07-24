// Package root barrel: export public runtime modules and types.
export * from './types/index.js';

export * from './domain.js';
export * from './auditDegradation.js';
export * from './entitlements.js';
export * from './entityTemplates.js';
export * from './queryTrustTypes.js';
export * from './auditObservability.js';
export * from './serviceAvailability.js';

// Re-export billing constant from runtime file (dist/billing.js after build)
export { BILLING_FEATURE_REQUIRED_PLAN } from './billing.js';
