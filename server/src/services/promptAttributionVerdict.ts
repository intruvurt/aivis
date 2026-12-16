/**
 * Per-prompt attribution verdict. Pure: no I/O, no model calls.
 *
 * Inputs come from the citation tester's captured response and an entity identifier.
 * Rules (owner):
 *   - a brand mention is never verified attribution
 *   - a missing citation is never misattribution
 *   - misattributed needs an identified entity that is a different, known brand
 *   - anything ambiguous or unidentified is unresolved, and may go to manual review
 */
import { createHash } from 'crypto';

export type AttributionVerdictState = 'verified' | 'misattributed' | 'unresolved';

/** 'not_checked' is represented by the absence of any check, never stored. */
export const ATTRIBUTION_METHOD = 'entity_identification_v1' as const;

export interface EntityIdentification {
  /** Brand the response actually describes, or null when none can be identified. */
  entityBrandId: string | null;
  /** True when more than one entity is plausible. */
  ambiguous: boolean;
  /** Source references the identification relied on (URLs or ids). Empty means no evidence. */
  sourceRefs: string[];
}

export interface VerdictInput {
  intendedBrandId: string;
  identification: EntityIdentification;
  /** Brand ids the tenant knows about. A misattribution must name one of these. */
  knownBrandIds: readonly string[];
}

export interface VerdictResult {
  state: AttributionVerdictState;
  reason: string;
  reviewable: boolean;
}

export function hashResponse(rawResponse: string): string {
  return createHash('sha256').update(rawResponse, 'utf8').digest('hex');
}

export function decideAttribution(input: VerdictInput): VerdictResult {
  const { intendedBrandId, identification, knownBrandIds } = input;
  const entity = identification.entityBrandId;

  if (identification.ambiguous) {
    return { state: 'unresolved', reason: 'ambiguous_entity', reviewable: true };
  }
  if (!entity) {
    return { state: 'unresolved', reason: 'no_entity_identified', reviewable: true };
  }
  if (identification.sourceRefs.length === 0) {
    return { state: 'unresolved', reason: 'no_source_reference', reviewable: true };
  }
  if (entity === intendedBrandId) {
    return { state: 'verified', reason: 'entity_matches_intended_brand', reviewable: false };
  }
  if (knownBrandIds.includes(entity)) {
    return { state: 'misattributed', reason: 'entity_is_other_known_brand', reviewable: false };
  }
  // Identified entity is not a known brand: the evidence cannot establish misattribution.
  return { state: 'unresolved', reason: 'entity_not_a_known_brand', reviewable: true };
}
