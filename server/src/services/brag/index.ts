/**
 * BRAG Framework — public entry point.
 *
 * BRAG (Based, Retrieval, Auditable, Grading) is an orchestration layer over
 * AiVIS's canonical evidence, citation, and scoring services. It sequences
 * four named gates and produces an explainable, evidence-linked output.
 *
 * Usage:
 *   import { runBragFramework } from './services/brag/index.js';
 *   const result = await runBragFramework(input, { userId, workspaceId });
 */

export { runBragFramework, persistBragFrameworkResult } from './bragOrchestrator.js';
export type { BragResult, BragGateInput, BragSnapshot, BragGateName } from './bragTypes.js';
export type { BasedGateResult, RetrievalGateResult, AuditableGateResult, GradingGateResult } from './bragTypes.js';
export { runBasedGate } from './gates/basedGate.js';
export { runRetrievalGate } from './gates/retrievalGate.js';
export { runAuditableGate, computeContentHash, computeEvidenceHash } from './gates/auditableGate.js';
export { runGradingGate } from './gates/gradingGate.js';
export { computeBragScore } from './bragScore.js';
export { loadPriorSnapshot, persistSnapshot, persistBragTrail } from './bragEvidenceStore.js';