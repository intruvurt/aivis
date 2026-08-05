/* Server-safe shared entrypoint
 * Re-export full runtime surface used by backend code. Keep .js extensions
 * to be compatible with Node ESM resolution (nodenext) at runtime.
 *
 * IMPORTANT: ./index.js already re-exports: billing.js, scoring.js,
 * dimensions.js, tiers.js, telemetry/types.js, audit/evidence.js,
 * plans.js, queryTrustTypes.js, toolCredits.js, milestones.js,
 * interpretationDriftPolicy.js, privateExposureScanPackaging.js,
 * runtimeShims.js. Do NOT star-re-export those here or Node ESM will
 * throw "conflicting star exports" at startup.
 */

export * from "./index.js";

// Note: server consumers can still import deep modules like
// `@aivis/shared-types/entityTemplates` or `@aivis/shared-types/queryTrustTypes`
// which are expected to resolve via the package's exports to runtime files
// under `dist/` after the shared build step.

// Provide lightweight runtime shims for subpath imports the server expects.
// These modules are NOT re-exported by ./index.js so they are safe to add here.
export * from "./audit.js";
export * from "./auditObservability.js";
export * from "./evidence.js";
export * from "./telemetry.js";
export * from "./analytics.js";
export * from "./bragContract.js";
export * from "./billing.js";
export * from "./dimensions.js";
export * from "./entitlements.js";
export * from "./entityTemplates.js";
export * from "./interpretationDriftPolicy.js";
export * from "./milestones.js";
export * from "./plans.js";
export * from "./privateExposureScanPackaging.js";
export * from "./queryTrustTypes.js";
export * from "./runtimeShims.js";
export * from "./scoring.js";
export * from "./server-index.js";
export * from "./tiers.js";
export * from "./toolCredits.js";

export default undefined;
