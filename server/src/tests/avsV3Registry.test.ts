import { describe, it, expect } from 'vitest';
import { CANONICAL_DIMENSIONS, CANONICAL_WEIGHTS } from '@aivis/shared-types/types/index';
import {
    AVS_SCORING_VERSION,
    RULE_FAMILY_TO_DIMENSION,
    SCORED_FAMILY_WEIGHT,
    CANONICAL_WEIGHTS_BY_LABEL,
    canonicalLabelsForFamilies,
} from '../services/scoring/avsV3Registry.js';
import { FAMILY_WEIGHT, computeScore } from '../services/audit/ruleEngine.js';
import { FAMILY_MAX } from '../services/interpretationEngine.js';
import { CANONICAL_WEIGHTS as VALIDATOR_WEIGHTS } from '../schemas/citeLedgerValidator.js';

// Methodology baseline (AVS-v3, sums to 100). A change here is a methodology change.
const AVS_V3_BASELINE: Record<string, number> = {
    schema_structured_data: 18,
    entity_heading_signals: 14,
    authority_eeat: 12,
    meta_tags_open_graph: 10,
    content_depth: 10,
    crawlability_bot_access: 8,
    renderability_page_speed: 8,
    citation_signal_quality: 8,
    indexability_link_graph: 6,
    security_trust_signals: 6,
};

describe('AVS-v3 scoring registry', () => {
    it('is the versioned AVS-v3 baseline and sums to 100', () => {
        expect(AVS_SCORING_VERSION).toBe('avs-v3');
        expect({ ...CANONICAL_WEIGHTS }).toEqual(AVS_V3_BASELINE);
        expect(Object.values(CANONICAL_WEIGHTS).reduce((s, v) => s + v, 0)).toBe(100);
    });

    it('maps every canonical dimension to exactly one scored rule family', () => {
        const mapped = Object.values(RULE_FAMILY_TO_DIMENSION);
        expect(new Set(mapped).size).toBe(mapped.length);
        expect([...mapped].sort()).toEqual([...CANONICAL_DIMENSIONS].sort());
    });

    it('derives family weights from the canonical registry', () => {
        for (const [family, dim] of Object.entries(RULE_FAMILY_TO_DIMENSION)) {
            expect(SCORED_FAMILY_WEIGHT[family as keyof typeof SCORED_FAMILY_WEIGHT]).toBe(AVS_V3_BASELINE[dim]);
        }
    });

    it('keeps the rule engine weights identical to the registry (ecommerce bonus stays 0)', () => {
        for (const family of Object.keys(SCORED_FAMILY_WEIGHT)) {
            expect(FAMILY_WEIGHT[family as keyof typeof FAMILY_WEIGHT]).toBe(SCORED_FAMILY_WEIGHT[family as keyof typeof SCORED_FAMILY_WEIGHT]);
        }
        expect(FAMILY_WEIGHT.ecommerce).toBe(0);
    });

    it('keeps the interpretation normaliser identical to the registry', () => {
        expect(FAMILY_MAX).toEqual(FAMILY_WEIGHT);
    });

    it('keeps the citation validator weights identical to the registry, by label', () => {
        expect({ ...VALIDATOR_WEIGHTS }).toEqual(CANONICAL_WEIGHTS_BY_LABEL);
        expect(Object.keys(VALIDATOR_WEIGHTS)).toHaveLength(10);
    });

    it('scores identical rule results to identical snapshots (deterministic)', () => {
        const rules = [
            { ruleId: 'SCH-01', family: 'schema', passed: false, scoreImpact: -5, evidenceIds: ['e1'] },
            { ruleId: 'CRW-01', family: 'crawlability', passed: true, scoreImpact: 0, evidenceIds: ['e2'] },
        ] as any[];
        const evidence = [] as any[];
        const a = computeScore(rules, evidence, 0);
        const b = computeScore(rules, evidence, 0);
        expect(JSON.stringify(a)).toBe(JSON.stringify(b));
        expect(a.familyScores.schema).toBe(AVS_V3_BASELINE.schema_structured_data - 5);
        expect(a.scoreVersion).toBe(AVS_SCORING_VERSION);
    });

    // Known gap, not yet fixed: a family with zero evaluated rules currently
    // keeps its full weight, so unmeasured evidence reads as a pass. Fixing this
    // changes scores, so it ships as a separate versioned change.
    it.todo('treats a family with no evaluated rules as unavailable, not as full points');

    it('turns rule families into canonical display labels for coverage text', () => {
        expect(canonicalLabelsForFamilies(['authority', 'trust', 'ecommerce'])).toEqual([
            'Authority & E-E-A-T',
            'Security & Trust Signals',
        ]);
        expect(canonicalLabelsForFamilies([])).toEqual([]);
    });
});
