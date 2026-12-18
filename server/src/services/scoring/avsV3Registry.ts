/**
 * AVS-v3 scoring registry: the one server-side source for dimension weights
 * and the rule-family mapping. Values come from the shared canonical registry
 * (shared/src/scoring.ts), so there is one weight table to edit.
 *
 * Import from the types barrel, not the package root: the root re-exports
 * runtime shims that can shadow real values with empty stubs.
 */
import {
    CANONICAL_DIMENSIONS,
    CANONICAL_DIMENSION_LABELS,
    CANONICAL_WEIGHTS,
    type CanonicalDimension,
} from '@aivis/shared-types/types/index';

/** Methodology baseline. Changing weights or mapping requires a new version. */
export const AVS_SCORING_VERSION = 'avs-v3' as const;

/**
 * Rule families that score points in the audit. Each maps to exactly one
 * canonical dimension. `ecommerce` is a conditional bonus family with no
 * canonical dimension and carries no weight.
 */
export const RULE_FAMILY_TO_DIMENSION = {
    crawlability: 'crawlability_bot_access',
    indexability: 'indexability_link_graph',
    renderability: 'renderability_page_speed',
    metadata: 'meta_tags_open_graph',
    schema: 'schema_structured_data',
    entity: 'entity_heading_signals',
    content: 'content_depth',
    citation: 'citation_signal_quality',
    trust: 'security_trust_signals',
    authority: 'authority_eeat',
} as const satisfies Record<string, CanonicalDimension>;

export type ScoredRuleFamily = keyof typeof RULE_FAMILY_TO_DIMENSION;

/** Weight per scored rule family, derived from the canonical registry. */
export const SCORED_FAMILY_WEIGHT: Readonly<Record<ScoredRuleFamily, number>> = Object.freeze(
    Object.fromEntries(
        (Object.keys(RULE_FAMILY_TO_DIMENSION) as ScoredRuleFamily[]).map((family) => [
            family,
            CANONICAL_WEIGHTS[RULE_FAMILY_TO_DIMENSION[family]],
        ]),
    ) as Record<ScoredRuleFamily, number>,
);

/** Canonical weights keyed by display label (the form citeLedgerValidator uses). */
export const CANONICAL_WEIGHTS_BY_LABEL: Readonly<Record<string, number>> = Object.freeze(
    Object.fromEntries((CANONICAL_DIMENSIONS as readonly CanonicalDimension[]).map((dim: CanonicalDimension) => [CANONICAL_DIMENSION_LABELS[dim], CANONICAL_WEIGHTS[dim]])),
);

/** Canonical display labels for rule families, for user-facing coverage text. */
export function canonicalLabelsForFamilies(families: readonly string[]): string[] {
    return families
        .filter((f): f is ScoredRuleFamily => f in RULE_FAMILY_TO_DIMENSION)
        .map((f) => CANONICAL_DIMENSION_LABELS[RULE_FAMILY_TO_DIMENSION[f]]);
}
