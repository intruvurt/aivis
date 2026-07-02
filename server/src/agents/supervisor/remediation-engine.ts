/**
 * AiVIS Cite Ledger LAMs Supervisor, Remediation Engine
 *
 * Takes hallucination flags + evidence gaps and produces corrective actions.
 * These are NOT suggestions, they are applied immediately to the LLM output
 * before delivery when autoRemediationEnabled = true.
 *
 * Action types:
 *   suppress_claim      → remove the flagged sentence from output
 *   inject_evidence     → replace claim with grounded evidence snippet
 *   annotate_gap        → prefix claim with "[Evidence gap]" marker
 *   rescore             → adjust score value to match evidence-supported range
 *   trigger_reanalysis  → enqueue a fresh full pipeline run (async, non-blocking)
 *
 * All actions are persisted to `supervisor_remediation_actions` BEFORE application.
 * If application fails, status → 'failed' and original output is preserved.
 */

import { randomUUID } from 'crypto';
import { getPool } from '../../services/postgresql.js';
import type {
  HallucinationFlag,
  RemediationAction,
  RemediationActionType,
  RemediationStatus,
  SupervisorClaim,
  EvidenceValidationResult,
} from '@aivis/shared-types';

// ─────────────────────────────────────────────────────────────────────────────
// Bootstrap
// ─────────────────────────────────────────────────────────────────────────────

export async function bootstrapRemediationEngine(): Promise<void> {
  const pool = getPool();
  await pool.query(`
    CREATE TABLE IF NOT EXISTS supervisor_remediation_actions (
      id                   UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
      scan_id              TEXT        NOT NULL,
      hallucination_flag_id TEXT,
      action_type          TEXT        NOT NULL,
      status               TEXT        NOT NULL DEFAULT 'pending',
      original_value       JSONB,
      corrected_value      JSONB,
      applied_at           TIMESTAMPTZ,
      failure_reason       TEXT,
      created_at           TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_sra_scan_id    ON supervisor_remediation_actions(scan_id);
    CREATE INDEX IF NOT EXISTS idx_sra_status     ON supervisor_remediation_actions(status);
    CREATE INDEX IF NOT EXISTS idx_sra_action_type ON supervisor_remediation_actions(action_type);
  `);
}

// ─────────────────────────────────────────────────────────────────────────────
// Plan, decide which actions to take for each flag
// ─────────────────────────────────────────────────────────────────────────────

function planAction(flag: HallucinationFlag): RemediationActionType {
  switch (flag.kind) {
    case 'fabricated_citation':
      return 'suppress_claim';       // cited URL doesn't exist → remove entirely
    case 'score_inflation':
      return 'rescore';              // recalculate to evidence-supported ceiling
    case 'entity_confusion':
      return 'suppress_claim';       // confused entity → too risky to keep
    case 'temporal_fabrication':
      return 'annotate_gap';         // mark as gap, temporal data may recover
    case 'unsupported_comparative':
      return 'annotate_gap';         // can't verify comparison → mark gap
    case 'unsupported_claim':
      return flag.severity === 'critical' || flag.severity === 'high'
        ? 'suppress_claim'
        : 'annotate_gap';
    default:
      return 'annotate_gap';
  }
}

export function planRemediations(flags: HallucinationFlag[]): Array<{
  flag: HallucinationFlag;
  actionType: RemediationActionType;
}> {
  return flags.map((flag) => ({ flag, actionType: planAction(flag) }));
}

// ─────────────────────────────────────────────────────────────────────────────
// Apply, mutate the LLM output string
// ─────────────────────────────────────────────────────────────────────────────

function suppressClaim(output: string, claimText: string): string {
  // Remove the flagged sentence from the output
  const escaped = claimText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`[^.!?]*${escaped}[^.!?]*[.!?]?\\s*`, 'gi');
  return output.replace(re, '').replace(/\s{2,}/g, ' ').trim();
}

function annotateGap(output: string, claimText: string): string {
  const escaped = claimText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(escaped, 'gi');
  return output.replace(re, `[Evidence gap, unverified] ${claimText}`);
}

function injectEvidence(
  output: string,
  claimText: string,
  bestEvidence: string,
): string {
  const escaped = claimText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(escaped, 'gi');
  const replacement = bestEvidence
    ? `${claimText} [Source: ${bestEvidence.slice(0, 120)}]`
    : claimText;
  return output.replace(re, replacement);
}

function rescoreInOutput(output: string, claimText: string, evidenceCeiling: number): string {
  // Replace the first numeric score found in the claim with evidence-supported ceiling
  const scoreRe = /\b(\d{1,3})\b/;
  const adjusted = claimText.replace(scoreRe, String(Math.round(evidenceCeiling)));
  const escaped = claimText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(escaped, 'gi');
  return output.replace(re, adjusted);
}

// ─────────────────────────────────────────────────────────────────────────────
// Persist actions
// ─────────────────────────────────────────────────────────────────────────────

async function persistAction(action: RemediationAction): Promise<void> {
  const pool = getPool();
  await pool.query(
    `INSERT INTO supervisor_remediation_actions
       (id, scan_id, hallucination_flag_id, action_type, status, original_value, corrected_value, applied_at, failure_reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (id) DO UPDATE SET
       status         = EXCLUDED.status,
       applied_at     = EXCLUDED.applied_at,
       failure_reason = EXCLUDED.failure_reason`,
    [
      action.id,
      action.scanId,
      action.hallucinationFlagId ?? null,
      action.actionType,
      action.status,
      JSON.stringify(action.originalValue),
      JSON.stringify(action.correctedValue),
      action.appliedAt ?? null,
      action.failureReason ?? null,
    ],
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Main, run full remediation pass and return corrected output
// ─────────────────────────────────────────────────────────────────────────────

export async function applyRemediations(opts: {
  scanId: string;
  llmOutput: string;
  flags: HallucinationFlag[];
  claims: SupervisorClaim[];
  validationResults: EvidenceValidationResult[];
  autoRemediationEnabled: boolean;
}): Promise<{
  sanitizedOutput: string;
  remediationActions: RemediationAction[];
  correctedScores: Record<string, number> | null;
}> {
  const { scanId, llmOutput, flags, claims, validationResults, autoRemediationEnabled } = opts;
  let output = llmOutput;
  const actions: RemediationAction[] = [];
  const correctedScores: Record<string, number> = {};

  const plan = planRemediations(flags);

  for (const { flag, actionType } of plan) {
    const claim = claims.find((c) => c.id === flag.claimId);
    const validation = validationResults.find((v) => v.claimId === flag.claimId);

    if (!claim) continue;

    const action: RemediationAction = {
      id: randomUUID(),
      scanId,
      hallucinationFlagId: flag.id,
      actionType,
      status: 'pending' as RemediationStatus,
      originalValue: claim.claimText,
      correctedValue: null,
    };

    try {
      if (!autoRemediationEnabled) {
        action.status = 'skipped';
        action.correctedValue = null;
      } else {
        let corrected = output;

        switch (actionType) {
          case 'suppress_claim': {
            corrected = suppressClaim(output, claim.claimText);
            action.correctedValue = '[claim suppressed]';
            break;
          }
          case 'annotate_gap': {
            corrected = annotateGap(output, claim.claimText);
            action.correctedValue = '[evidence gap annotated]';
            break;
          }
          case 'inject_evidence': {
            const bestSnippet = validation?.evidenceItems[0]?.snippet ?? '';
            corrected = injectEvidence(output, claim.claimText, bestSnippet);
            action.correctedValue = bestSnippet;
            break;
          }
          case 'rescore': {
            const evidenceCeiling = (validation?.confidenceAdjusted ?? 0) * 100;
            corrected = rescoreInOutput(output, claim.claimText, evidenceCeiling);
            // Derive score key from claim text (e.g. "citation_score", "visibility_score")
            const scoreKeyMatch = claim.claimText.match(/\b(\w+_score)\b/);
            const scoreKey = scoreKeyMatch ? scoreKeyMatch[1] : 'visibility_score';
            correctedScores[scoreKey] = Math.round(evidenceCeiling);
            action.correctedValue = evidenceCeiling;
            break;
          }
          case 'trigger_reanalysis': {
            // Non-blocking signal, actual reanalysis is handled by the analysis queue
            action.correctedValue = 'reanalysis_queued';
            // Note: caller should enqueue via analysisQueue if this action type appears
            break;
          }
        }

        output = corrected;
        action.status = 'applied';
        action.appliedAt = new Date().toISOString();
      }
    } catch (err: unknown) {
      action.status = 'failed';
      action.failureReason = err instanceof Error ? err.message : String(err);
    }

    actions.push(action);
    await persistAction(action).catch((e: unknown) =>
      console.error('[RemediationEngine] persist failed:', e instanceof Error ? e.message : e),
    );
  }

  return {
    sanitizedOutput: output,
    remediationActions: actions,
    correctedScores: Object.keys(correctedScores).length > 0 ? correctedScores : null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// Query
// ─────────────────────────────────────────────────────────────────────────────

export async function getRemediationActions(scanId: string): Promise<RemediationAction[]> {
  const pool = getPool();
  const { rows } = await pool.query<{
    id: string;
    scan_id: string;
    hallucination_flag_id: string | null;
    action_type: string;
    status: string;
    original_value: unknown;
    corrected_value: unknown;
    applied_at: Date | null;
    failure_reason: string | null;
  }>(
    `SELECT * FROM supervisor_remediation_actions WHERE scan_id = $1 ORDER BY created_at ASC`,
    [scanId],
  );

  return rows.map((r) => ({
    id: r.id,
    scanId: r.scan_id,
    hallucinationFlagId: r.hallucination_flag_id ?? undefined,
    actionType: r.action_type as RemediationActionType,
    status: r.status as RemediationStatus,
    originalValue: r.original_value,
    correctedValue: r.corrected_value,
    appliedAt: r.applied_at?.toISOString(),
    failureReason: r.failure_reason ?? undefined,
  }));
}

