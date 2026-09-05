/**
 * Audit Grounding Layer, public entry point.
 *
 * Staged cleanly and separately from the scoring pipeline. Given the target URL
 * and the deterministic evidence captured for it, produces:
 *   - grounded_findings : per-dimension, value-bearing, target-specific findings
 *   - summary           : a deterministic, substantive narrative (no model output)
 *   - grounding_validation : anti-contamination + evidence-anchoring verdict
 *
 * Wire this at the point where audit results are finalized; it never throws and
 * never mutates the deterministic score.
 */

import type { SSFREvidenceItem } from '@aivis/shared-types';
import { generateGroundedFindings, type GroundedFinding } from './findingGenerator.js';
import { validateGrounding, type GroundingValidation } from './groundingValidator.js';
import { computeEntityClarity, type EntityClarityResult } from './entityClarity.js';
import { analyzeAllModels } from '../modelCitationProfiles.js';
import type { ModelCitationResult } from '@aivis/shared-types';

export * from './findingGenerator.js';
export * from './selfReferenceGuard.js';
export * from './groundingValidator.js';
export * from './entityClarity.js';
export * from '../modelCitationProfiles.js';

export interface GroundedAudit {
  targetUrl: string;
  findings: GroundedFinding[];
  /** Deterministic, value-bearing narrative built from the findings. */
  summary: string;
  /** Deterministic per-page Entity Clarity score from real scraped evidence. */
  entityClarity: EntityClarityResult;
  /** Per-model (ChatGPT/Perplexity/Claude/Google AI) citation analysis + fixes. */
  modelAnalysis: ModelCitationResult[];
  validation: GroundingValidation;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

/**
 * Compose a substantive, deterministic summary from the highest-priority
 * findings (already severity/weight-sorted by the generator).
 */
function buildSummary(targetUrl: string, findings: GroundedFinding[]): string {
  const host = hostOf(targetUrl);
  if (findings.length === 0) {
    return `Audit of ${host}: no evidence could be extracted from the target — the page may be unreachable, JS-gated, or empty.`;
  }
  const broken = findings.filter((f) => f.status !== 'present');
  const lead = broken.length
    ? `Audit of ${host}: ${broken.length} of ${findings.length} dimensions need work, weighted by citation impact.`
    : `Audit of ${host}: all ${findings.length} evaluated dimensions are present; refinements below.`;
  // Top 4 most actionable findings, each already a value-bearing sentence.
  const body = findings.slice(0, 4).map((f) => `• ${f.statement}`).join('\n');
  return `${lead}\n${body}`;
}

export function buildGroundedAudit(
  targetUrl: string,
  evidence: SSFREvidenceItem[],
  narrativeTexts: Array<string | undefined> = [],
): GroundedAudit {
  const findings = generateGroundedFindings(targetUrl, evidence);
  const entityClarity = computeEntityClarity(targetUrl, evidence);
  const modelAnalysis = analyzeAllModels(evidence);
  const validation = validateGrounding(targetUrl, evidence, findings, narrativeTexts);
  const summary = buildSummary(targetUrl, findings);
  return { targetUrl, findings, summary, entityClarity, modelAnalysis, validation };
}

/**
 * Attach a `domain_intelligence` block to a final audit result blob so the
 * public report (PublicReportPage.tsx) can render the grounded findings,
 * summary, entity clarity, model analysis, and validation.
 *
 * Contract (do not weaken):
 *  - Never throws. Failures are logged at warn-level and the original result
 *    is returned unchanged.
 *  - Never overwrites a richer existing `result.domain_intelligence.grounded_findings`
 *    or `result.domain_intelligence.grounded_summary` with empty values.
 *  - If evidence is missing/empty, returns the result unchanged (no zeroing).
 *  - Uses the canonical server.ts:17467-17474 field names
 *    (`grounded_summary`, `grounded_findings`, `entity_clarity_score`,
 *    `entity_clarity_detail`, `model_analysis`, `grounding_validation`) so
 *    the public page contract is unchanged.
 *
 * @param result    The audit result blob being prepared for persistence.
 * @param targetUrl The analyzed URL, used to build grounded findings context.
 * @param evidence  SSFR evidence array captured by the scrape/extraction stage.
 *                  If null/empty, the result is returned unchanged.
 * @param opts.preferExisting  If true (default), never overwrite a non-empty
 *                  `domain_intelligence.grounded_findings` or
 *                  `domain_intelligence.grounded_summary` already present.
 * @returns         The same `result` object, mutated in place.
 */
export function attachGroundedAuditToResult(
  result: Record<string, unknown>,
  targetUrl: string,
  evidence: ReadonlyArray<SSFREvidenceItem> | null | undefined,
  opts: { preferExisting?: boolean; narrativeTexts?: Array<string | undefined> } = {},
): Record<string, unknown> {
  if (!result || typeof result !== 'object') return result;
  if (!targetUrl || typeof targetUrl !== 'string') return result;
  if (!Array.isArray(evidence) || evidence.length === 0) {
    return result;
  }

  const preferExisting = opts.preferExisting !== false;
  const existingDI = (result.domain_intelligence &&
    typeof result.domain_intelligence === 'object'
    ? (result.domain_intelligence as Record<string, unknown>)
    : null);

  const hasMeaningfulFindings = Array.isArray(existingDI?.grounded_findings) &&
    (existingDI!.grounded_findings as unknown[]).length > 0;
  const hasMeaningfulSummary = typeof existingDI?.grounded_summary === 'string' &&
    (existingDI!.grounded_summary as string).trim().length > 0;

  if (preferExisting && hasMeaningfulFindings && hasMeaningfulSummary) {
    return result;
  }

  let groundedAudit: GroundedAudit;
  try {
    groundedAudit = buildGroundedAudit(
      targetUrl,
      evidence as SSFREvidenceItem[],
      opts.narrativeTexts ?? [],
    );
  } catch (err) {
    console.warn(
      '[attachGroundedAuditToResult] buildGroundedAudit failed (non-fatal):',
      (err as Error)?.message,
    );
    return result;
  }

  if (!Array.isArray(groundedAudit.findings) || groundedAudit.findings.length === 0) {
    return result;
  }

  const nextDI: Record<string, unknown> = { ...(existingDI ?? {}) };
  if (!hasMeaningfulSummary) {
    nextDI.grounded_summary = groundedAudit.summary;
  }
  if (!hasMeaningfulFindings) {
    // Cast through unknown: GroundedFinding[] (an array of an interface type,
    // no index signature) cannot be assigned directly to a
    // Record<string, unknown> slot without TS2352. Two-step cast via a
    // local typed as `unknown` is the canonical fix; chained `as unknown
    // as X` was rejected at strict mode with the same TS2352 error. The
    // runtime shape is preserved; the cast only satisfies the
    // index-signature check.
    const findingsForRecord: unknown = groundedAudit.findings;
    nextDI.grounded_findings = findingsForRecord as Record<string, unknown>;
  }
  if (groundedAudit.entityClarity && typeof groundedAudit.entityClarity === 'object') {
    // Read the score field directly without casting through Record<string, unknown>.
    // The earlier pattern (`const ec = ... as Record<string, unknown>`) fails
    // TS2352 because EntityClarityResult is an interface with no index
    // signature; the local-intermediate pattern (assign to a local typed as
    // `unknown` first) is required to satisfy strict mode. We don't need
    // the Record view here at all — only the typed `score` field.
    const ecScore = (groundedAudit.entityClarity as { score?: unknown }).score;
    if (typeof ecScore === 'number' && nextDI.entity_clarity_score === undefined) {
      nextDI.entity_clarity_score = ecScore;
    }
    // Cast through unknown: EntityClarityResult (an interface, no index
    // signature) cannot be assigned directly to a Record<string, unknown>
    // slot without TS2352. Two-step cast via a local typed as
    // `unknown` is the canonical fix; chained `as unknown as X` was
    // rejected at strict mode with the same TS2352 error.
    const ecForRecord: unknown = groundedAudit.entityClarity;
    nextDI.entity_clarity_detail = ecForRecord as Record<string, unknown>;
  }
  if (!Array.isArray(nextDI.model_analysis) || (nextDI.model_analysis as unknown[]).length === 0) {
    if (Array.isArray(groundedAudit.modelAnalysis) && groundedAudit.modelAnalysis.length > 0) {
      // Cast through unknown: ModelCitationResult[] (an array of an
      // interface type, no index signature) cannot be assigned directly
      // to a Record<string, unknown> slot without TS2352.
      const modelAnalysisForRecord: unknown = groundedAudit.modelAnalysis;
      nextDI.model_analysis = modelAnalysisForRecord as Record<string, unknown>;
    }
  }
  if (nextDI.grounding_validation === undefined && groundedAudit.validation) {
    // Cast through unknown: GroundingValidation (an interface, no index
    // signature) cannot be assigned directly to a Record<string, unknown>
    // slot without TS2352. Two-step cast via a local typed as
    // `unknown` is the canonical fix; chained `as unknown as X` was
    // rejected at strict mode with the same TS2352 error.
    const validationForRecord: unknown = groundedAudit.validation;
    nextDI.grounding_validation = validationForRecord as Record<string, unknown>;
  }

  result.domain_intelligence = nextDI;
  return result;
}
