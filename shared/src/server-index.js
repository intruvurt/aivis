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

export default undefined;
