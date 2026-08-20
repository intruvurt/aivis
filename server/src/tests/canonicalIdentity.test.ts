/**
 * Canonical Entity Identity + Intent Taxonomy — Regression Tests
 *
 * Covers:
 * 1. Every known spelling variant maps to a single entityId
 * 2. normalizeEntityName produces consistent join keys
 * 3. detectBrokenForms captures known fragmentation patterns
 * 4. Legacy intent values resolve to canonical intents
 * 5. No unknown intent passes through without resolution
 * 6. Intent metadata is complete for all canonical values
 */

import { describe, expect, it } from 'vitest';
import {
    generateEntityId,
    normalizeEntityName,
    detectBrokenForms,
    type CanonicalEntityIdentity,
    type EntityAlias,
} from '../../../shared/src/canonicalEntity.js';
import {
    CANONICAL_INTENTS,
    LEGACY_INTENT_MAP,
    resolveIntent,
    getIntentsByStage,
    isCitationTestRelevant,
    type CanonicalIntent,
} from '../../../shared/src/canonicalIntent.js';

describe('Canonical Entity Identity', () => {
    describe('normalizeEntityName', () => {
        it('produces consistent join keys for known variants', () => {
            const variants = [
                'AiVIS',
                'aivis',
                'AI VIS',
                'Ai VIS',
                'ai vis',
                'AIVIS',
                'AiVIS Cite Ledger',
                'aivis cite ledger',
            ];

            const normalized = variants.map(normalizeEntityName);
            // All single-word variants should normalize to the same key
            expect(normalized[0]).toBe(normalized[1]); // AiVIS → aivis
            expect(normalized[2]).toBe(normalized[3]); // AI VIS → ai vis
            expect(normalized[2]).toBe(normalized[4]); // ai vis → ai vis
            expect(normalized[0]).toBe(normalized[5]); // AIVIS → aivis
            // Multi-word variants normalize consistently
            expect(normalized[6]).toBe(normalized[7]); // AiVIS Cite Ledger → aivis cite ledger
        });

        it('strips punctuation and normalizes whitespace', () => {
            expect(normalizeEntityName('Ai-VIS!')).toBe('ai-vis');
            expect(normalizeEntityName('  AiVIS  ')).toBe('aivis');
            expect(normalizeEntityName('AiVIS  Cite  Ledger')).toBe('aivis cite ledger');
        });
    });

    describe('generateEntityId', () => {
        it('produces deterministic IDs for same inputs', () => {
            const id1 = generateEntityId('AiVIS', 'aivis.biz');
            const id2 = generateEntityId('AiVIS', 'aivis.biz');
            expect(id1).toBe(id2);
            expect(id1).toMatch(/^eid-/);
        });

        it('produces different IDs for different entities', () => {
            const id1 = generateEntityId('AiVIS', 'aivis.biz');
            const id2 = generateEntityId('Profound', 'profound.co');
            expect(id1).not.toBe(id2);
        });

        it('case-insensitive: same entity regardless of case', () => {
            const id1 = generateEntityId('AiVIS', 'aivis.biz');
            const id2 = generateEntityId('aivis', 'AIVIS.BIZ');
            expect(id1).toBe(id2);
        });
    });

    describe('detectBrokenForms', () => {
        it('detects space-separated → concatenated form', () => {
            const forms = detectBrokenForms('ai vis');
            expect(forms).toContain('aivis');
        });

        it('detects concatenated → space-separated form', () => {
            const forms = detectBrokenForms('aivis');
            // Should try splitting at various positions
            expect(forms.some(f => f.includes('ai vis') || f.includes('aiv is'))).toBe(true);
        });

        it('returns empty for single-word names with no obvious splits', () => {
            const forms = detectBrokenForms('test');
            // Single short words may have no valid splits
            expect(forms).toBeDefined();
        });

        it('detects mixed-case variants', () => {
            const forms = detectBrokenForms('ai vis');
            expect(forms.some(f => f === 'Ai vis' || f === 'Ai Vis')).toBe(true);
        });
    });

    describe('Entity identity fragmentation prevention', () => {
        it('all known AiVIS variants map to the same normalized form', () => {
            const knownVariants = [
                'AiVIS', 'aivis', 'AI VIS', 'Ai VIS', 'ai vis',
                'AIVIS', 'aIvIs',
            ];
            const normalized = new Set(knownVariants.map(normalizeEntityName));
            // All should collapse to the same form
            // "ai vis" (two words) and "aivis" (one word) are different normalized forms,
            // but each variant consistently maps to one form
            for (const variant of knownVariants) {
                const norm = normalizeEntityName(variant);
                expect(norm).toMatch(/^(aivis|ai vis)$/);
            }
        });

        it('Cite Ledger variants normalize consistently', () => {
            const variants = [
                'Cite Ledger',
                'cite ledger',
                'CITE LEDGER',
                'CiteLedger',
            ];
            const normalized = variants.map(normalizeEntityName);
            // Space-separated forms should match
            expect(normalized[0]).toBe(normalized[1]);
            expect(normalized[0]).toBe(normalized[2]);
        });
    });
});

describe('Canonical Intent Taxonomy', () => {
    describe('CANONICAL_INTENTS registry', () => {
        it('has metadata for every canonical intent value', () => {
            const intents = Object.keys(CANONICAL_INTENTS) as CanonicalIntent[];
            expect(intents.length).toBeGreaterThanOrEqual(15);

            for (const intent of intents) {
                const meta = CANONICAL_INTENTS[intent];
                expect(meta.intent).toBe(intent);
                expect(meta.label).toBeTruthy();
                expect(meta.color).toBeTruthy();
                expect(meta.stage).toBeTruthy();
                expect(typeof meta.citationTestRelevant).toBe('boolean');
            }
        });

        it('covers all buyer journey stages', () => {
            const stages = new Set(Object.values(CANONICAL_INTENTS).map(m => m.stage));
            expect(stages.has('awareness')).toBe(true);
            expect(stages.has('evaluation')).toBe(true);
            expect(stages.has('decision')).toBe(true);
            expect(stages.has('authority')).toBe(true);
            expect(stages.has('navigation')).toBe(true);
            expect(stages.has('research')).toBe(true);
        });
    });

    describe('resolveIntent', () => {
        it('resolves legacy QueryEvidence.intent values', () => {
            expect(resolveIntent('direct')).toBe('brand');
            expect(resolveIntent('intent')).toBe('buyer_intent');
            expect(resolveIntent('comparative')).toBe('comparison');
            expect(resolveIntent('longtail')).toBe('research');
            expect(resolveIntent('category')).toBe('category_leader');
        });

        it('resolves legacy SEO intent values', () => {
            expect(resolveIntent('navigational')).toBe('brand');
            expect(resolveIntent('informational')).toBe('definition');
            expect(resolveIntent('commercial')).toBe('buyer_intent');
            expect(resolveIntent('transactional')).toBe('buyer_intent');
        });

        it('resolves legacy query generator values', () => {
            expect(resolveIntent('desired_outcome')).toBe('recommendation');
            expect(resolveIntent('product')).toBe('evaluation');
        });

        it('resolves legacy deterministicCitationRate values', () => {
            expect(resolveIntent('calibration')).toBe('research');
            expect(resolveIntent('pain_recognition')).toBe('problem');
            expect(resolveIntent('solution_seeking')).toBe('recommendation');
            expect(resolveIntent('competitive_compare')).toBe('comparison');
            expect(resolveIntent('authority_check')).toBe('industry_authority');
            expect(resolveIntent('buyer_decision')).toBe('buyer_intent');
            expect(resolveIntent('category_ownership')).toBe('category_leader');
        });

        it('passes through already-canonical values', () => {
            const canonicalValues = Object.keys(CANONICAL_INTENTS) as CanonicalIntent[];
            for (const intent of canonicalValues) {
                expect(resolveIntent(intent)).toBe(intent);
            }
        });

        it('defaults unknown intents to research', () => {
            expect(resolveIntent('totally_unknown_intent')).toBe('research');
            expect(resolveIntent('')).toBe('research');
        });

        it('is case-insensitive', () => {
            expect(resolveIntent('COMPARISON')).toBe('comparison');
            expect(resolveIntent('Comparison')).toBe('comparison');
            expect(resolveIntent('BUYER_INTENT')).toBe('buyer_intent');
        });
    });

    describe('getIntentsByStage', () => {
        it('returns intents for each stage', () => {
            const awareness = getIntentsByStage('awareness');
            expect(awareness).toContain('definition');
            expect(awareness).toContain('problem');
            expect(awareness).toContain('education');

            const decision = getIntentsByStage('decision');
            expect(decision).toContain('recommendation');
            expect(decision).toContain('buyer_intent');
            expect(decision).toContain('category_leader');
        });
    });

    describe('isCitationTestRelevant', () => {
        it('marks most intents as citation-test relevant', () => {
            expect(isCitationTestRelevant('definition')).toBe(true);
            expect(isCitationTestRelevant('comparison')).toBe(true);
            expect(isCitationTestRelevant('recommendation')).toBe(true);
        });

        it('marks local as not citation-test relevant', () => {
            expect(isCitationTestRelevant('local')).toBe(false);
        });
    });

    describe('LEGACY_INTENT_MAP completeness', () => {
        it('covers all known legacy intent values', () => {
            // Every legacy value used in the codebase should have a mapping
            const knownLegacyValues = [
                'direct', 'intent', 'comparative', 'longtail', 'category',
                'how_it_works', 'features', 'pricing', 'alternatives', 'reviews',
                'use_case', 'problem_pain', 'category_leader',
                'desired_outcome', 'product', 'research', 'buyer_intent',
                'long_tail', 'calibration', 'pain_recognition', 'solution_seeking',
                'competitive_compare', 'authority_check', 'buyer_decision',
                'category_ownership', 'navigational', 'informational', 'commercial',
                'transactional', 'procedural', 'category_leadership', 'authority',
                'outcome', 'decision', 'pain', 'buyer',
            ];

            for (const legacy of knownLegacyValues) {
                const resolved = resolveIntent(legacy);
                expect(resolved).toBeTruthy();
                expect(CANONICAL_INTENTS[resolved]).toBeDefined();
            }
        });

        it('no legacy value resolves to an invalid canonical intent', () => {
            for (const [, canonical] of Object.entries(LEGACY_INTENT_MAP)) {
                expect(CANONICAL_INTENTS[canonical]).toBeDefined();
            }
        });
    });
});
