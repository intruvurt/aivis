export * from "./dimensions.js";
export * from "./tiers.js";
export * from "./telemetry/types.js";
export * from "./audit/evidence.js";
export * from "./plans.js";
export * from "./interpretationDriftPolicy.js";
export * from "./privateExposureScanPackaging.js";
export * from "./runtimeShims.js";
// Default export for legacy consumers
export { default as scoring } from "./scoring.js";
export * from "./scoring.js";
// Export scheduler presets explicitly without re-exporting billing.js wholesale.
// billing.js also defines a legacy getRequiredPlanForBillingFeature symbol,
// which conflicts with the canonical implementation exposed through plans.js.
export { CITATION_PRESET_HOURS } from "./billing.js";
export * from "./toolCredits.js";
export * from "./milestones.js";
// Re-exports are explicit above.
// Future shared modules (tiers, audit, plans) should be exported here.

// Canonical evidence contract and public-report gates
export * from "./canonicalEvidence.js";

// Canonical entity identity and intent taxonomy
export * from "./canonicalEntity.js";
export * from "./canonicalIntent.js";

// Runtime values declared in types/index.ts but not reachable through the
// star exports above.
export { AuditObserver, collectSystemMetrics } from "./auditObservability.js";
export { DATASET_VERTICALS } from "./billing.js";
export { BIX_ACTIONS, getBixAction, bixActionRequiresTarget } from "./types/bixActions.js";
