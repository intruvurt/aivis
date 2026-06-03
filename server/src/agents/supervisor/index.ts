/**
 * AiVIS Cite Ledger LAMs Supervisor , Main Orchestrator
 *
 * This is the single entry point for the supervisor pipeline.
 * Call `intercept()` with the raw LLM output + scan context before
 * delivering any AI-generated content to the user.
 *
 * Pipeline (all within maxInterceptionLatencyMs budget):
 *   1. Extract falsifiable claims from LLM output
 *   2. Validate every claim against crawled evidence (BRAG)
 *   3. Detect hallucinations via cross-reference
 *   4. Run consistency check against historical scores
 *   5. Apply remediations (suppress / annotate / rescore)
 *   6. Record workflow event + write audit entry
 *   7. Return SupervisorResult with sanitized output
 *
 * The supervisor NEVER blocks the response pipeline if it
 * exceeds its latency budget , it degrades gracefully.
 */

import {
  bootstrapAuditTrail,
  writeAuditEntry,
} from './audit-trail.js';
import {
  extractClaims,
  validateEvidence,
  countEvidenceGaps,
} from './evidence-validator.js';
import {
  bootstrapHallucinationDetector,
  detectHallucinations,
  persistHallucinationFlags,
} from './hallucination-detector.js';
import {
  bootstrapConsistencyMonitor,
  persistScoreSnapshot,
  runConsistencyCheck,
} from './consistency-monitor.js';
import {
  bootstrapUserWorkflowMonitor,
  recordWorkflowEvent,
} from './user-workflow-monitor.js';
import {
  bootstrapRemediationEngine,
  applyRemediations,
} from './remediation-engine.js';
import type {
  InterceptionContext,
  SupervisorResult,
  SupervisorConfig,
  ScoreSnapshot,
  ConsistencyReport,
} from './types.js';
import { DEFAULT_SUPERVISOR_CONFIG } from './types.js';

export { DEFAULT_SUPERVISOR_CONFIG };
export type { InterceptionContext, SupervisorResult, SupervisorConfig, ScoreSnapshot };

// ─────────────────────────────────────────────────────────────────────────────
// One-time bootstrap , call at server startup
// ─────────────────────────────────────────────────────────────────────────────

let bootstrapped = false;

export async function bootstrapSupervisor(): Promise<void> {
  if (bootstrapped) return;
  await Promise.all([
    bootstrapAuditTrail(),
    bootstrapHallucinationDetector(),
    bootstrapConsistencyMonitor(),
    bootstrapUserWorkflowMonitor(),
    bootstrapRemediationEngine(),
  ]);
  bootstrapped = true;
  console.log('[Supervisor] LAMs supervisor system bootstrapped');
}

// ─────────────────────────────────────────────────────────────────────────────
// Interception , main entry point
// ─────────────────────────────────────────────────────────────────────────────

export async function intercept(
  ctx: InterceptionContext,
  config: SupervisorConfig = DEFAULT_SUPERVISOR_CONFIG,
): Promise<SupervisorResult> {
  const interceptStart = Date.now();
  const { scanId, userId, entityUrl, rawLlmOutput, models, crawledData } = ctx;

  // Audit: interception started
  await writeAuditEntry(scanId, userId, 'interception_start', {
    entityUrl,
    models,
    tier: ctx.tier,
    outputLength: rawLlmOutput.length,
  }).catch(() => undefined); // never block on audit failure

  // ── Stage 1: Claim extraction ───────────────────────────────────────────
  const claims = extractClaims(scanId, rawLlmOutput, models);

  // ── Stage 2: Evidence validation (BRAG) ────────────────────────────────
  const validationResults = validateEvidence(claims, crawledData);
  const evidenceGaps = countEvidenceGaps(validationResults);

  // ── Stage 3: Hallucination detection ───────────────────────────────────
  let hallucinationFlags = config.enableHallucinationDetection
    ? detectHallucinations(claims, validationResults, crawledData, config.hallucinationThreshold)
    : [];

  // Persist flags (non-blocking , failure must not abort the response)
  persistHallucinationFlags(hallucinationFlags).catch((e: unknown) =>
    console.error('[Supervisor] flag persist failed:', e instanceof Error ? e.message : e),
  );

  if (hallucinationFlags.length > 0) {
    await writeAuditEntry(scanId, userId, 'hallucination_detected', {
      count: hallucinationFlags.length,
      kinds: hallucinationFlags.map((f) => f.kind),
      severities: hallucinationFlags.map((f) => f.severity),
    }).catch(() => undefined);
  }

  // ── Stage 4: Consistency check ─────────────────────────────────────────
  let consistencyReport: ConsistencyReport | null = null;
  if (config.enableConsistencyMonitor && ctx.priorScores) {
    const currentSnapshot: ScoreSnapshot = ctx.priorScores;
    currentSnapshot.scanId = scanId;

    await persistScoreSnapshot(currentSnapshot).catch(() => undefined);

    consistencyReport = await runConsistencyCheck(currentSnapshot, config.driftThreshold).catch(
      () => null,
    );

    if (consistencyReport?.driftDetected) {
      await writeAuditEntry(scanId, userId, 'consistency_drift', {
        driftMagnitude: consistencyReport.driftMagnitude,
        anomalousFields: consistencyReport.anomalousFields,
        requiresReview: consistencyReport.requiresReview,
      }).catch(() => undefined);
    }
  }

  // ── Stage 5: Remediation ───────────────────────────────────────────────
  const { sanitizedOutput, remediationActions, correctedScores } = config.enableRemediationEngine
    ? await applyRemediations({
        scanId,
        llmOutput: rawLlmOutput,
        flags: hallucinationFlags,
        claims,
        validationResults,
        autoRemediationEnabled: config.autoRemediationEnabled,
      }).catch(() => ({
        sanitizedOutput: rawLlmOutput,
        remediationActions: [],
        correctedScores: null,
      }))
    : { sanitizedOutput: rawLlmOutput, remediationActions: [], correctedScores: null };

  if (remediationActions.length > 0) {
    await writeAuditEntry(scanId, userId, 'remediation_applied', {
      actionsCount: remediationActions.length,
      appliedCount: remediationActions.filter((a) => a.status === 'applied').length,
      types: remediationActions.map((a) => a.actionType),
    }).catch(() => undefined);
  }

  // ── Stage 6: Workflow event ────────────────────────────────────────────
  const processingMs = Date.now() - interceptStart;
  await recordWorkflowEvent({
    userId,
    scanId,
    stage: 'supervisor_interception',
    durationMs: processingMs,
    metadata: {
      claimsExtracted: claims.length,
      hallucinationsDetected: hallucinationFlags.length,
      evidenceGaps,
      remediationsApplied: remediationActions.filter((a) => a.status === 'applied').length,
    },
    completedSuccessfully: true,
  }).catch(() => undefined);

  // ── Stage 7: Final audit entry + verdict ──────────────────────────────
  const verdict = computeVerdict(
    hallucinationFlags.length,
    remediationActions,
    sanitizedOutput !== rawLlmOutput,
  );

  const auditEntry = await writeAuditEntry(scanId, userId, 'interception_complete', {
    verdict,
    claimsExtracted: claims.length,
    hallucinationsDetected: hallucinationFlags.length,
    evidenceGaps,
    correctedScores,
    processingMs,
    driftDetected: consistencyReport?.driftDetected ?? false,
  }).catch(() => ({ id: 'audit-write-failed' } as { id: string }));

  return {
    scanId,
    interceptedAt: new Date().toISOString(),
    claimsExtracted: claims.length,
    hallucinationsDetected: hallucinationFlags.length,
    hallucinationFlags,
    evidenceGaps,
    consistencyReport,
    remediationActions,
    correctedScores,
    sanitizedOutput,
    auditEntryId: auditEntry.id,
    processingMs,
    verdict,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Verdict logic
// ─────────────────────────────────────────────────────────────────────────────

function computeVerdict(
  hallucinationCount: number,
  remediationActions: Array<{ status: string }>,
  outputMutated: boolean,
): SupervisorResult['verdict'] {
  if (hallucinationCount === 0 && !outputMutated) return 'clean';

  const hasCritical = remediationActions.some((a) => a.status === 'failed');
  if (hasCritical) return 'flagged';

  if (outputMutated) return 'corrected';
  if (hallucinationCount > 0) return 'flagged';

  return 'clean';
}

// ─────────────────────────────────────────────────────────────────────────────
// Graceful intercept , wraps intercept() with a latency guard
// Returns original output if supervisor exceeds budget
// ─────────────────────────────────────────────────────────────────────────────

export async function interceptWithFallback(
  ctx: InterceptionContext,
  config: SupervisorConfig = DEFAULT_SUPERVISOR_CONFIG,
): Promise<SupervisorResult> {
  const timeoutMs = config.maxInterceptionLatencyMs;

  const timeoutResult: SupervisorResult = {
    scanId: ctx.scanId,
    interceptedAt: new Date().toISOString(),
    claimsExtracted: 0,
    hallucinationsDetected: 0,
    hallucinationFlags: [],
    evidenceGaps: 0,
    consistencyReport: null,
    remediationActions: [],
    correctedScores: null,
    sanitizedOutput: ctx.rawLlmOutput,
    auditEntryId: 'timeout',
    processingMs: timeoutMs,
    verdict: 'clean', // fallback , don't block user
  };

  const timeout = new Promise<SupervisorResult>((resolve) =>
    setTimeout(() => resolve(timeoutResult), timeoutMs),
  );

  return Promise.race([intercept(ctx, config), timeout]);
}

// ─────────────────────────────────────────────────────────────────────────────
// Re-exports for direct use by routes / workers
// ─────────────────────────────────────────────────────────────────────────────

export {
  writeAuditEntry,
  getAuditTrail,
  verifyAuditChain,
} from './audit-trail.js';

export {
  recordWorkflowEvent,
  getUserWorkflowHealth,
  startStageTimer,
} from './user-workflow-monitor.js';

export {
  getEntityScoreHistory,
} from './consistency-monitor.js';

export {
  getHallucinationFlags,
} from './hallucination-detector.js';

export {
  getRemediationActions,
} from './remediation-engine.js';

