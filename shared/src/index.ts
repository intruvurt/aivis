export * from './dimensions.js';
export * from './tiers.js';
export * from './telemetry/types.js';
export * from './audit/evidence.js';
export * from './plans.js';

// Default export for legacy consumers
export { default as scoring } from './scoring.js';
export * from './scoring.js';
export * from './billing.js';
export * from './toolCredits.js';
export * from './milestones.js';
// Re-exports are explicit above.

// Future shared modules (tiers, audit, plans) should be exported here.

// Re-export selected canonical *types* from the types bundle so consumers
// can import them from the package root (`@aivis/shared-types`). These are
// type-only exports and will be erased at runtime, avoiding any new JS
// runtime dependencies.
export type {
    AnalysisResponse,
    EvidenceDrivenFixIssue,
    SSFREvidenceItem,
    SSFRFixpackAsset,
    DatasetVertical,
} from './types/index.js';

// Re-export missing types that consumers import from the package root
// so runtime consumers (and the contract checker) can resolve them.
export type {
    AuditProvenance,
    ForensicComponent,
    ForensicStatus,
    CanonicalTier,
    LegacyTier,
    MilestoneKey,
    MilestoneDefinition,
    ToolAction,
} from './types/index.js';
