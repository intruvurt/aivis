/**
 * Grounding Validation Gate
 *
 * Final check before audit output reaches the user. Asserts:
 *  - findings actually describe the TARGET (no AiVIS self-contamination on
 *    foreign targets),
 *  - every finding is anchored to real evidence captured in THIS run,
 *  - the AI-policy file checks (robots / llms.txt / ai.txt / content-signals /
 *    sitemap) were performed and their state is reported.
 *
 * Pure/deterministic. Never throws.
 */

import type { SSFREvidenceItem, SSFREvidenceStatus } from '@aivis/shared-types';
import type { GroundedFinding } from './findingGenerator.js';
import { scanForSelfReferences } from './selfReferenceGuard.js';

export interface GroundingValidation {
  valid: boolean;
  targetUrl: string;
  targetHost: string;
  isSelfTarget: boolean;
  /** True when foreign-target findings/narrative leaked AiVIS self-references. */
  contaminationFlag: boolean;
  matchedSelfTokens: string[];
  /** Which AI-policy/discovery files were actually evaluated for the target. */
  checkedFiles: {
    robots_txt: boolean;
    llms_txt: boolean;
    ai_txt: boolean;
    content_signals: boolean;
    sitemap: boolean;
    schema: boolean;
  };
  findingCount: number;
  /** Findings anchored to ≥1 real evidence key present this run. */
  anchoredFindingCount: number;
  warnings: string[];
  errors: string[];
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export function validateGrounding(
  targetUrl: string,
  evidence: SSFREvidenceItem[],
  findings: GroundedFinding[],
  narrativeTexts: Array<string | undefined> = [],
): GroundingValidation {
  const errors: string[] = [];
  const warnings: string[] = [];
  const presentKeys = new Set(evidence.map((e) => e.evidence_key));

  // ── File-coverage: did we actually check the AI-policy/discovery files? ──
  const checkedFiles = {
    robots_txt: presentKeys.has('robots_txt'),
    llms_txt: presentKeys.has('llms_txt'),
    ai_txt: presentKeys.has('ai_txt'),
    content_signals: presentKeys.has('content_signals'),
    sitemap: presentKeys.has('sitemap'),
    schema: presentKeys.has('json_ld_schemas'),
  };
  for (const [file, checked] of Object.entries(checkedFiles)) {
    if (!checked) warnings.push(`Coverage gap: ${file} was not evaluated for ${hostOf(targetUrl)}`);
  }

  // ── Anchoring: every finding must cite a real evidence key from this run ──
  let anchoredFindingCount = 0;
  for (const f of findings) {
    const anchored = f.evidenceKeys.some((k) => presentKeys.has(k));
    if (anchored) anchoredFindingCount += 1;
    else errors.push(`Finding "${f.dimensionLabel}" is not anchored to any evidence captured this run (generic)`);
  }

  // ── Contamination: foreign target must not describe the AiVIS entity ──
  const contamination = scanForSelfReferences(targetUrl, [
    ...findings.map((f) => f.statement),
    ...narrativeTexts,
  ]);
  if (contamination.contaminated) {
    errors.push(
      `Self-contamination: findings for ${hostOf(targetUrl)} reference AiVIS entity tokens (${contamination.matchedTokens.join(', ')})`,
    );
  }

  return {
    valid: errors.length === 0,
    targetUrl,
    targetHost: hostOf(targetUrl),
    isSelfTarget: contamination.isSelfTarget,
    contaminationFlag: contamination.contaminated,
    matchedSelfTokens: contamination.matchedTokens,
    checkedFiles,
    findingCount: findings.length,
    anchoredFindingCount,
    warnings,
    errors,
  };
}

/**
 * Derive a per-finding three-value confidence band from the per-key
 * evidence statuses. The validation gate owns the definition so the
 * generation pipeline and any future consumer agree on the semantics.
 *
 * Rules (per the user-locked spec, option B):
 *   - 'high':   all evidence keys for this finding are 'present', and
 *               there are at least 2 keys (a single-key finding has
 *               inherently lower coverage)
 *   - 'medium': at least 1 key is 'present', no key is 'missing' (the
 *               remaining keys are 'partial' or absent from the run)
 *   - 'low':    any key is 'missing', or only 1 evidence key total
 *
 * The per-key statuses are passed in as a Record<evidence_key, status>.
 * If a key is not present in the Record, it is treated as 'missing'
 * (defensive: a finding should never have an evidence_key without a
 * corresponding status, but if one slips through, the conservative
 * default is to mark confidence as 'low' so the UI does not over-claim).
 */
export function deriveConfidenceBand(
  evidenceStatuses: Record<string, SSFREvidenceStatus>,
  evidenceKeys: ReadonlyArray<string>,
): 'high' | 'medium' | 'low' {
  if (evidenceKeys.length === 0) return 'low';
  if (evidenceKeys.length === 1) return 'low';

  let hasMissing = false;
  let hasPresent = false;
  for (const key of evidenceKeys) {
    const status = evidenceStatuses[key];
    if (status === undefined || status === 'missing') {
      hasMissing = true;
    } else if (status === 'present') {
      hasPresent = true;
    }
  }

  if (!hasMissing && hasPresent) return 'high';
  if (hasPresent) return 'medium';
  return 'low';
}
