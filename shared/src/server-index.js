/* Server-safe shared entrypoint
 * Re-export full runtime surface used by backend code. Keep .js extensions
 * to be compatible with Node ESM resolution (nodenext) at runtime.
 */

export * from "./index.js";
export * from "./plans.js";
export * from "./billing.js";
export { BILLING_FEATURE_REQUIRED_PLAN } from "./billing.js";
export * from "./scoring.js";
export * from "./dimensions.js";
export * from "./tiers.js";
export * from "./audit/evidence.js";
export * from "./telemetry/types.js";

// Note: server consumers can still import deep modules like
// `@aivis/shared-types/entityTemplates` or `@aivis/shared-types/queryTrustTypes`
// which are expected to resolve via the package's exports to runtime files
// under `dist/` after the shared build step.

// Provide lightweight runtime shims for subpath imports the server expects.
// These files are mostly type-only at compile time but Node resolution
// requires an emission under `dist/` for package subpath imports.
export * from "./audit.js";
export * from "./auditObservability.js";
export * from "./evidence.js";
export * from "./queryTrustTypes.js";
export * from "./entityTemplates.js";
export * from "./telemetry.js";
export * from "./analytics.js";
export * from "./bragContract.js";

export default undefined;
