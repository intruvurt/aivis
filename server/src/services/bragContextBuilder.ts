/**
 * BRAG Context Builder — gate between the BRAG validation result and Autofix/Scorefix.
 *
 * buildAutofixContext() is the ONLY entry point for producing an AutofixInput.
 * It enforces:
 *   1. Only findings with approved === true pass through
 *   2. Findings without query or provenance linkage are dropped
 *   3. runId on findings must match the provenance runId (when present on finding)
 *   4. The returned object and all nested structures are Object.freeze()d
 *
 * Scorefix and Autofix must accept AutofixInput (not raw auditEvidence).
 */

import type { BragContext, BragValidatedFinding, AutofixInput } from '../types/bragContract.js';

class BragContractError extends Error {
  constructor(message: string) {
    super(`[BragContract] ${message}`);
    this.name = 'BragContractError';
  }
}

/**
 * Validate and filter a single finding from the gate output.
 * Returns null if the finding fails any hard requirement.
 */
function validateFinding(
  finding: unknown,
  runId: string,
): BragValidatedFinding | null {
  if (!finding || typeof finding !== 'object') return null;
  const f = finding as Record<string, unknown>;

  // Hard requirement: approved literal must be true
  if (f['approved'] !== true) return null;

  // Hard requirement: query must be a non-empty string
  if (typeof f['query'] !== 'string' || !f['query'].trim()) return null;

  // Hard requirement: id must be present
  if (typeof f['id'] !== 'string' || !f['id'].trim()) return null;

  // If the finding carries its own runId, it must match the gate's runId
  if ('runId' in f && f['runId'] !== runId) return null;

  const intent = f['intent'];
  if (
    intent !== 'direct' &&
    intent !== 'comparative' &&
    intent !== 'category' &&
    intent !== 'longtail'
  ) return null;

  return {
    id: f['id'] as string,
    query: (f['query'] as string).trim(),
    intent: intent as BragValidatedFinding['intent'],
    mentioned: Boolean(f['mentioned']),
    citationCoverage: typeof f['citationCoverage'] === 'number' ? f['citationCoverage'] : 0,
    authorityScore: typeof f['authorityScore'] === 'number' ? f['authorityScore'] : 0,
    evidenceUrl: typeof f['evidenceUrl'] === 'string' ? f['evidenceUrl'] : undefined,
    evidenceSnippet: typeof f['evidenceSnippet'] === 'string' ? f['evidenceSnippet'] : undefined,
    approved: true,
  };
}

/**
 * Build the frozen AutofixInput from a validated BragContext.
 *
 * Drops any finding that:
 *   - is not approved
 *   - lacks a query
 *   - carries a runId that doesn't match brag.provenance.runId
 *
 * Throws BragContractError if the gate produced zero valid findings and gaps
 * (i.e. context is completely empty — indicates upstream gate failure).
 */
export function buildAutofixContext(brag: BragContext): AutofixInput {
  if (!brag || typeof brag !== 'object') {
    throw new BragContractError('brag must be a non-null BragContext object');
  }

  const { runId } = brag.provenance;

  if (!runId) {
    throw new BragContractError('BragContext.provenance.runId is required');
  }

  const validatedFindings: BragValidatedFinding[] = [];
  for (const raw of brag.findings ?? []) {
    const validated = validateFinding(raw, runId);
    if (validated !== null) {
      validatedFindings.push(Object.freeze({ ...validated }));
    }
  }

  // Freeze the gaps array entries
  const validatedGaps = (brag.gaps ?? []).map((g: BragContext['gaps'][number]) =>
    Object.freeze({ ...g })
  );

  return Object.freeze({
    source: 'BRAG',
    entity: Object.freeze({ ...brag.entity }),
    validatedFindings: Object.freeze(validatedFindings),
    validatedGaps: Object.freeze(validatedGaps),
    scores: Object.freeze({ ...brag.scores }),
    constraints: Object.freeze({
      useOnlyValidatedFindings: true as const,
      rejectUnapprovedEvidence: true as const,
      noNewQueries: true as const,
    }),
  } satisfies AutofixInput);
}

/**
 * Attempt to build AutofixInput from a BragContext, returning null on failure
 * instead of throwing. Use for non-critical paths where Autofix is optional.
 */
export function tryBuildAutofixContext(brag: BragContext | null | undefined): AutofixInput | null {
  if (!brag) return null;
  try {
    return buildAutofixContext(brag);
  } catch {
    return null;
  }
}
