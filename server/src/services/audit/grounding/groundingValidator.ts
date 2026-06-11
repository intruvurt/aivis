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

import type { SSFREvidenceItem } from '../../../../../shared/types.js';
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
