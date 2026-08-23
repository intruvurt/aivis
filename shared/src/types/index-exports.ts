// Auto-generated compatibility barrel used by build-time re-exports.
// This file lists explicit named exports that server expects from the
// package root. Keep minimal and only re-export types defined elsewhere
// in shared/src/types/*.ts. Do NOT export runtime values here.

export type { AuditEvidence, AuditFinding, AuditFix, AuditScoreBreakdown, AuditModuleResult } from './audit';
export type { Evidence, RawEvidence, ScoredEvidence } from './evidence';
// Probe types live under telemetry/types.ts
export type { ProbeResult, ProbePersistenceInput, ProbePresenceInput } from './telemetry/types';
export type { TelemetryEvent, EntityNode, GraphEdge } from './telemetry/types';
export type { BragContext, BragValidatedFinding, AutofixInput } from './bragContract';

// ── Canonical entity/intent types ──────────────────────────────────────
export type { CanonicalTier, CanonicalEntity, CanonicalIntent, EntityAlias } from './canonicalEntity';
export type { resolveIntent, LEGACY_INTENT_MAP } from './canonicalIntent';

// ── Scraper evidence pipeline types ────────────────────────────────────
export type {
    EvidenceStatus,
    Evidence as ScraperEvidence,
    SignalType,
    FieldResolution,
    JsonLdNode,
    SemanticExtraction,
    SitemapUrl,
    PageIdentity,
    AccuracyGates,
    ScrapeStage,
    StageResult,
    TierSignalScrapeResult,
    EvidencePipelineResult,
} from './scraperEvidence.js';

// ── Scraper method and BRAG types ──────────────────────────────────────
export type { ScrapeMethod, BragScrapeInfo, BragPipelineStep } from './scraperMethod';
export type { JavaScriptDetectionReport, JavaScriptSiteClassification } from './javascriptDetection';

// ── Query generator types ──────────────────────────────────────────────
export type { generateTestQueriesInput } from './queryGenerator';

// ── Canonical entity service types ─────────────────────────────────────
export type { generateEntityId, normalizeEntityName, detectBrokenForms } from './canonicalEntityService';

// ── Intent compat mapper types ─────────────────────────────────────────
export type { resolveIntent, CanonicalIntent, LEGACY_INTENT_MAP } from './intentCompatMapper';

// ── Shared utility types ───────────────────────────────────────────────
export type { CanonicalDimension, CanonicalDimensionMeta, CANONICAL_DIMENSIONS, CANONICAL_WEIGHTS, CANONICAL_DIMENSION_META } from './scoring';

// Add other compatibility re-exports here if server build reports missing names.
