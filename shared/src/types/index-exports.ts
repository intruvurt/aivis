// Auto-generated compatibility barrel used by build-time re-exports.
// This file lists explicit named exports that server expects from the
// package root. Keep minimal and only re-export types defined elsewhere
// in shared/src/types/*.ts. Do NOT export runtime values here.

export type { AuditEvidence, AuditFinding, AuditFix, AuditScoreBreakdown, AuditModuleResult } from './audit.js';
export type { Evidence, RawEvidence, ScoredEvidence } from './evidence.js';
export type { ProbeResult, ProbePersistenceInput, ProbePresenceInput } from './aiResponse.js';
export type { TelemetryEvent, EntityNode, GraphEdge } from './telemetry/index.js';
export type { BragContext, BragValidatedFinding, AutofixInput } from './bragContract.js';

// Add other compatibility re-exports here if server build reports missing names.
