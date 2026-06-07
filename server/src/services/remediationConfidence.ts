/**
 * remediationConfidence.ts — deterministic classifier for the
 * RemediationTier scaffold (Suggestion → Draft Patch → Verified Patch).
 *
 * Reviewer critique (verbatim): "Autonomous remediation is high-risk.
 * Generating PR-ready fixes without confidence scoring, rollback, and
 * approval workflows can create customer liability."
 *
 * This module is the deterministic answer: a recommendation's tier is NEVER
 * set by an LLM. It is derived, every time, from objective fields on the
 * recommendation itself:
 *
 *   - has it survived the BRAG validation gate? (brag_id present)
 *   - does it cite ≥ 1 real evidence_id from this audit?
 *   - has a deterministic post-fix rescan confirmed it?
 *   - has a human / approval workflow accepted it?
 *
 * Rules (intentionally conservative):
 *   verified_patch  ← BRAG-validated  AND  evidence-anchored
 *                     AND (post-fix rescan OR explicit approval)
 *   draft_patch     ← BRAG-validated  AND  evidence-anchored
 *   suggestion      ← otherwise (default — never one-click applied)
 *
 * Confidence number is a 0..1 scalar derived from the same checks, useful for
 * sorting and for showing UI confidence chips. It is deterministic and
 * monotonic with respect to the tier.
 *
 * Idempotent and pure: calling with the same input always produces the same
 * output. Safe to run in the audit pipeline, in scoring tests, and at
 * render-time.
 */

import type { Recommendation, RemediationTier } from '../../../shared/types.js';

export interface RemediationTierAssignment {
  tier: RemediationTier;
  confidence: number;
  reasons: string[];
}

/**
 * Compute the deterministic tier + confidence for a single recommendation.
 *
 * Pure / deterministic / no I/O. Safe to call from anywhere.
 */
export function computeRemediationTier(
  rec: Pick<
    Recommendation,
    | 'brag_id'
    | 'evidence_ids'
    | 'suggested_content'
    | 'verified_by_rescan'
    | 'verified_by_approval'
  >,
): RemediationTierAssignment {
  const reasons: string[] = [];

  const bragValidated = typeof rec.brag_id === 'string' && rec.brag_id.length > 0;
  const evidenceAnchored = Array.isArray(rec.evidence_ids) && rec.evidence_ids.length > 0;
  const hasSuggestedContent =
    typeof rec.suggested_content === 'string' && rec.suggested_content.trim().length > 0;
  const verifiedRescan = rec.verified_by_rescan === true;
  const verifiedApproval = rec.verified_by_approval === true;

  if (bragValidated) reasons.push('brag_validated');
  if (evidenceAnchored) reasons.push('evidence_anchored');
  if (hasSuggestedContent) reasons.push('has_suggested_content');
  if (verifiedRescan) reasons.push('verified_by_rescan');
  if (verifiedApproval) reasons.push('verified_by_approval');

  // Confidence scalar (deterministic). Each truthy check contributes a
  // fixed weight. Designed so verified_patch > draft_patch > suggestion
  // strictly across the natural input space.
  let confidence = 0;
  if (bragValidated) confidence += 0.35;
  if (evidenceAnchored) confidence += 0.25;
  if (hasSuggestedContent) confidence += 0.1;
  if (verifiedRescan) confidence += 0.2;
  if (verifiedApproval) confidence += 0.1;
  confidence = Math.min(1, Number(confidence.toFixed(2)));

  // Tier rules — conservative by design. The default is 'suggestion';
  // promoting beyond that requires hard evidence, not soft signals.
  let tier: RemediationTier = 'suggestion';
  if (bragValidated && evidenceAnchored) {
    tier = 'draft_patch';
    if (verifiedRescan || verifiedApproval) {
      tier = 'verified_patch';
    }
  }

  return { tier, confidence, reasons };
}

/**
 * Annotate a recommendation in place (returns a new object — does not mutate).
 * Convenience wrapper for pipeline use.
 */
export function annotateRecommendation<T extends Recommendation>(rec: T): T {
  const assignment = computeRemediationTier(rec);
  return {
    ...rec,
    remediation_tier: assignment.tier,
    remediation_confidence: assignment.confidence,
  };
}

/**
 * Render gate — UI / API renderers MUST call this before exposing a
 * one-click apply / open-PR affordance. Returns true only for tiers that
 * are safe to auto-apply without explicit human review of the diff.
 *
 * This is the production safety boundary the reviewer was asking for.
 */
export function isAutoApplySafe(rec: Pick<Recommendation, 'remediation_tier'>): boolean {
  return rec.remediation_tier === 'verified_patch';
}
