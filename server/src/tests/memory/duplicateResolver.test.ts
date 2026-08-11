import { describe, it, expect } from 'vitest';
import { computeSimilarity, findDuplicates } from '../../services/memory/duplicateResolver.js';
import type { ActiveMemory, ActiveMemoryInput } from '../../services/memory/types.js';

function makeActive(partial: Partial<ActiveMemory>): ActiveMemory {
    return {
        id: 'm1',
        scope: 'test',
        memoryType: 'active',
        priority: 0.5,
        facts: [],
        entities: [],
        fileRefs: [],
        confidence: 0.5,
        status: 'active',
        importance: 0.5,
        recency: 1,
        projectRelevance: 0.5,
        reuseProbability: 0.5,
        risk: 0.5,
        valueScore: 0.5,
        expiresAt: new Date(Date.now() + 72 * 3600 * 1000).toISOString(),
        accessCount: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        ...partial,
    };
}

describe('duplicateResolver', () => {
    describe('computeSimilarity', () => {
        it('detects same-entity overlap as a strong signal', () => {
            const a: ActiveMemoryInput = {
                scope: 'audit_pipeline',
                facts: [{ text: 'notification column missing' }],
                entities: ['notifications', 'reference_id'],
                fileRefs: ['server/src/services/postgresql.ts'],
            };
            const b: ActiveMemoryInput = {
                scope: 'audit_pipeline',
                facts: [{ text: 'reference_id migration failure' }],
                entities: ['notifications', 'reference_id'],
                fileRefs: ['server/src/services/postgresql.ts'],
            };
            const { similarity, relationship } = computeSimilarity(a, b);
            expect(similarity).toBeGreaterThan(0.6);
            expect(relationship).toBe('same_entity');
        });

        it('detects same-incident via time proximity + semantic overlap', () => {
            const now = Date.now();
            const a: ActiveMemoryInput = {
                scope: 'upload_flow',
                facts: [{ text: 'SSE progress labels are wrong for uploads' }],
                entities: ['SSE'],
            };
            const b: ActiveMemoryInput = {
                scope: 'upload_flow',
                facts: [{ text: 'SSE progress shows website copy' }],
                entities: ['SSE'],
            };
            const res = computeSimilarity(a, b);
            expect(res.similarity).toBeGreaterThanOrEqual(0.45);
            expect(res.relationship).toBe('related');
        });

        it('returns low similarity for unrelated memories', () => {
            const a: ActiveMemoryInput = {
                scope: 'auth',
                facts: [{ text: 'captcha verification blocks login' }],
                entities: ['captcha'],
                fileRefs: ['authController.ts'],
            };
            const b: ActiveMemoryInput = {
                scope: 'pricing',
                facts: [{ text: 'observer tier gets 3 scans per month' }],
                entities: ['tier'],
                fileRefs: ['tiers.ts'],
            };
            const { similarity } = computeSimilarity(a, b);
            expect(similarity).toBeLessThan(0.4);
        });
    });

    describe('findDuplicates', () => {
        it('returns matches above threshold sorted by similarity', () => {
            const candidate: ActiveMemoryInput = {
                scope: 'audit_pipeline',
                facts: [{ text: 'auditEvidenceService is deprecated' }],
                entities: ['evidence'],
                fileRefs: ['evidenceLedger.ts'],
            };
            const existing = [
                makeActive({
                    id: 'm1',
                    scope: 'audit_pipeline',
                    facts: [{ text: 'EvidenceLedger is canonical' }],
                    entities: ['evidence'],
                    fileRefs: ['evidenceLedger.ts'],
                }),
                makeActive({
                    id: 'm2',
                    scope: 'billing',
                    facts: [{ text: 'stripe webhook replay handled' }],
                    entities: ['stripe'],
                }),
            ];
            const matches = findDuplicates(candidate, existing);
            expect(matches.length).toBe(1);
            expect(matches[0].memoryId).toBe('m1');
            expect(matches[0].signals).toContain('same_scope');
        });

        it('ignores non-active memories', () => {
            const candidate: ActiveMemoryInput = {
                scope: 'x',
                facts: [{ text: 'same text here' }],
            };
            const existing = [
                makeActive({ id: 'archived', status: 'archived', facts: [{ text: 'same text here' }] }),
            ];
            const matches = findDuplicates(candidate, existing);
            expect(matches).toHaveLength(0);
        });
    });
});