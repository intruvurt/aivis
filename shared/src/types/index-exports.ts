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
} from './scraperEvidence';

// ── Shared utility types ───────────────────────────────────────────────
export type { CanonicalDimension, CanonicalDimensionMeta, CANONICAL_DIMENSIONS, CANONICAL_WEIGHTS, CANONICAL_DIMENSION_META } from './scoring';

// ── Brand authority evidence types ─────────────────────────────────────
export type { PublicBrandAuthorityEvidence } from '../../types/brandAuthorityEvidence';

// Add other compatibility re-exports here if server build reports missing names.
