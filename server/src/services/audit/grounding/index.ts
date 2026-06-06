/**
 * Audit Grounding Layer , public entry point.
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

import type { SSFREvidenceItem } from '../../../../../shared/types.js';
import { generateGroundedFindings, type GroundedFinding } from './findingGenerator.js';
import { validateGrounding, type GroundingValidation } from './groundingValidator.js';
import { computeEntityClarity, type EntityClarityResult } from './entityClarity.js';
import { analyzeAllModels } from '../modelCitationProfiles.js';
import type { ModelCitationResult } from '../../../../../shared/types.js';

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
