/**
 * AiVIS Cite Ledger LAMs (Large Action Models) Supervisor System , Shared Types
 *
 * These types define the full contract for the supervisor pipeline:
 *   interception → evidence validation → hallucination detection
 *   → consistency monitoring → remediation → audit
 *
 * Every type must be traceable to a scan_id or a user workflow event.
 */

// ─────────────────────────────────────────────────────────────────────────────
// Primitives
// ─────────────────────────────────────────────────────────────────────────────

export type ClaimType =
  | 'citation'         // "X is cited by ChatGPT"
  | 'score'            // "visibility score is 74"
  | 'entity_presence'  // "X appears in AI answers about Y"
  | 'comparative'      // "X outranks Y in AI visibility"
  | 'temporal'         // "X has improved since March"
  | 'factual';         // any other asserted fact

export type SeverityLevel = 'low' | 'medium' | 'high' | 'critical';

export type HallucinationKind =
  | 'fabricated_citation'      // cited URL/source that does not exist in crawled data
  | 'score_inflation'          // model reported a higher score than evidence supports
  | 'entity_confusion'         // confused the entity with a different brand/domain
  | 'temporal_fabrication'     // invented a timeframe with no evidence
  | 'unsupported_comparative'  // A > B claim not backed by citation engine data
  | 'unsupported_claim';       // generic: claim not traceable to any evidence item

export type RemediationStatus = 'pending' | 'applied' | 'failed' | 'skipped';

export type RemediationActionType =
  | 'rescore'              // recompute score from evidence
  | 'inject_evidence'      // add missing evidence items to response
  | 'suppress_claim'       // remove hallucinated claim from output
  | 'trigger_reanalysis'   // re-run full pipeline for this entity
  | 'annotate_gap';        // mark claim as "evidence gap" without suppressing

export type WorkflowStage =
  | 'scan_initiated'
  | 'scraping'
  | 'query_generation'
  | 'citation_testing'
  | 'ai_reasoning'
  | 'scoring'
  | 'response_delivered'
  | 'supervisor_interception'
  | 'remediation_applied'
  | 'user_reviewed';

export type AuditEventType =
  | 'interception_start'
  | 'interception_complete'
  | 'evidence_validation'
  | 'hallucination_detected'
  | 'score_corrected'
  | 'remediation_applied'
  | 'remediation_failed'
  | 'workflow_event'
  | 'consistency_drift';

// ─────────────────────────────────────────────────────────────────────────────
// Claims , extracted from LLM output before user delivery
// ─────────────────────────────────────────────────────────────────────────────

export interface SupervisorClaim {
  id: string;                  // UUID
  scanId: string;
  claimText: string;           // raw text excerpt
  claimType: ClaimType;
  sourceModel: string;         // e.g. "anthropic/claude-sonnet-4.6"
  /** Model-stated confidence 0–1. May be inflated. */
  confidence: number;
  evidenceRequired: boolean;
  extractedAt: string;         // ISO 8601
}

// ─────────────────────────────────────────────────────────────────────────────
// Evidence , crawled / citation-engine sourced facts
// ─────────────────────────────────────────────────────────────────────────────

export interface EvidenceItem {
  url: string;
  snippet: string;
  sourceType: 'web_crawl' | 'serp' | 'citation_engine' | 'mention_tracker';
  /** 0–1, how well this item supports the claim under test */
  relevanceScore: number;
}

export interface EvidenceValidationResult {
  claimId: string;
  isSupported: boolean;
  /** Revised confidence after evidence check , may be lower than model-stated */
  confidenceAdjusted: number;
  evidenceItems: EvidenceItem[];
  /** If not supported: human-readable reason */
  gapReason?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Hallucination Detection
// ─────────────────────────────────────────────────────────────────────────────

export interface HallucinationFlag {
  id: string;                  // UUID
  scanId: string;
  claimId: string;
  kind: HallucinationKind;
  severity: SeverityLevel;
  originalText: string;
  /** The evidence that contradicts or fails to support the claim */
  conflictingEvidence: string;
  modelId: string;
  detectedAt: string;          // ISO 8601
}

// ─────────────────────────────────────────────────────────────────────────────
// Consistency Monitor , score drift across scans
// ─────────────────────────────────────────────────────────────────────────────

export interface ScoreSnapshot {
  scanId: string;
  userId: string;
  entityUrl: string;
  visibilityScore: number;
  authorityScore: number;
  entityClarityScore: number;
  capturedAt: string;
}

export interface ConsistencyReport {
  scanId: string;
  entityUrl: string;
  baselineSnapshot: ScoreSnapshot | null;
  currentSnapshot: ScoreSnapshot;
  driftDetected: boolean;
  /** 0–1: magnitude of the largest single-field drift */
  driftMagnitude: number;
  anomalousFields: string[];
  requiresReview: boolean;
}

// ─────────────────────────────────────────────────────────────────────────────
// User Workflow Monitor , real (not synthetic) user actions
// ─────────────────────────────────────────────────────────────────────────────

export interface UserWorkflowEvent {
  id: string;                   // UUID
  userId: string;
  scanId?: string;
  stage: WorkflowStage;
  durationMs: number;
  metadata: Record<string, unknown>;
  completedSuccessfully: boolean;
  errorCode?: string;
  recordedAt: string;           // ISO 8601
}

// ─────────────────────────────────────────────────────────────────────────────
// Audit Trail , immutable, hash-chained log
// ─────────────────────────────────────────────────────────────────────────────

export interface AuditEntry {
  id: string;                  // UUID
  scanId: string;
  userId: string;
  eventType: AuditEventType;
  payload: Record<string, unknown>;
  /** SHA-256 of JSON.stringify(payload) */
  integrityHash: string;
  /** Links to the id of the prior entry , forms an immutable chain */
  previousEntryId?: string;
  createdAt: string;           // ISO 8601
}

// ─────────────────────────────────────────────────────────────────────────────
// Remediation Engine
// ─────────────────────────────────────────────────────────────────────────────

export interface RemediationAction {
  id: string;                  // UUID
  scanId: string;
  hallucinationFlagId?: string;
  actionType: RemediationActionType;
  status: RemediationStatus;
  originalValue: unknown;
  correctedValue: unknown;
  appliedAt?: string;          // ISO 8601
  failureReason?: string;
}

// ─────────────────────────────────────────────────────────────────────────────
// Supervisor Configuration
// ─────────────────────────────────────────────────────────────────────────────

export interface SupervisorConfig {
  enableHallucinationDetection: boolean;
  enableConsistencyMonitor: boolean;
  enableRemediationEngine: boolean;
  /** Confidence below this → flag as potential hallucination */
  hallucinationThreshold: number;
  /** Score drift above this magnitude → trigger review */
  driftThreshold: number;
  /** If true, corrections are applied automatically before response delivery */
  autoRemediationEnabled: boolean;
  /** How many days to retain audit entries (informational only , enforced by DB policy) */
  auditRetentionDays: number;
  /** Max ms the supervisor may add to response latency */
  maxInterceptionLatencyMs: number;
}

export const DEFAULT_SUPERVISOR_CONFIG: SupervisorConfig = {
  enableHallucinationDetection: true,
  enableConsistencyMonitor: true,
  enableRemediationEngine: true,
  hallucinationThreshold: 0.6,
  driftThreshold: 0.25,
  autoRemediationEnabled: true,
  auditRetentionDays: 90,
  maxInterceptionLatencyMs: 3000,
};

// ─────────────────────────────────────────────────────────────────────────────
// Interception Context , everything the supervisor receives about a single scan
// ─────────────────────────────────────────────────────────────────────────────

export interface CrawledData {
  pageText: string;
  metaDescription: string;
  entities: string[];
  citations: Array<{
    url: string;
    snippet: string;
    engine: string;       // 'ddg_web' | 'bing_web' | 'ddg_instant'
  }>;
  mentionSources?: string[];  // from mentionTracker (19 platforms)
}

export interface InterceptionContext {
  scanId: string;
  userId: string;
  entityUrl: string;
  tier: string;
  /** Raw LLM output before any transformation */
  rawLlmOutput: string;
  /** Model(s) that produced the output */
  models: string[];
  crawledData: CrawledData;
  priorScores?: ScoreSnapshot;
  workflowStartedAt: string;    // ISO 8601 , for latency tracking
}

// ─────────────────────────────────────────────────────────────────────────────
// Supervisor Result , returned to the analysis pipeline after full interception
// ─────────────────────────────────────────────────────────────────────────────

export interface SupervisorResult {
  scanId: string;
  interceptedAt: string;
  claimsExtracted: number;
  hallucinationsDetected: number;
  hallucinationFlags: HallucinationFlag[];
  evidenceGaps: number;
  consistencyReport: ConsistencyReport | null;
  remediationActions: RemediationAction[];
  /** If rescoring occurred, the delta values (field → corrected value) */
  correctedScores: Record<string, number> | null;
  /** The (possibly corrected) LLM output , safe to deliver to user */
  sanitizedOutput: string;
  auditEntryId: string;
  processingMs: number;
  /** Overall supervisor verdict */
  verdict: 'clean' | 'corrected' | 'flagged' | 'rejected';
}

