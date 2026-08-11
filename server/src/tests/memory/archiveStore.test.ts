import { describe, it, expect } from 'vitest';
import {
    compressMemories,
    estimateTokens,
} from '../../services/memory/archiveStore.js';
import { estimateCompression } from '../../services/memory/consolidationEngine.js';
import type { ActiveMemory } from '../../services/memory/types.js';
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

describe('archive compression', () => {
    it('estimates tokens from text length', () => {
        expect(estimateTokens('abcdefgh')).toBe(2);
        expect(estimateTokens('')).toBe(0);
    });

    it('compresses memories into a summary with deduped entities', () => {
        const memories = [
            makeActive({
                id: 'a',
                scope: 'audit_pipeline',
                facts: [{ text: 'BRAG currently needs implementation' }],
                entities: ['BRAG', 'audit'],
                fileRefs: ['bragGate.ts'],
                valueScore: 0.9,
            }),
            makeActive({
                id: 'b',
                scope: 'audit_pipeline',
                facts: [{ text: 'notifications.reference_id incident fixed' }],
                entities: ['notifications', 'audit'],
                fileRefs: ['postgresql.ts'],
                valueScore: 0.6,
            }),
        ];
        const result = compressMemories(memories);
        expect(result.summary).toContain('BRAG');
        expect(result.summary).toContain('reference_id');
        expect(result.entities).toContain('BRAG');
        expect(result.entities).toContain('audit'); // deduped
        expect(result.fileRefs).toEqual(['bragGate.ts', 'postgresql.ts']);
        expect(result.tokenEstimate).toBeGreaterThan(0);
    });

    it('sorts facts by value score (highest first)', () => {
        const memories = [
            makeActive({
                id: 'low',
                facts: [{ text: 'ZZZ low value fact' }],
                valueScore: 0.2,
            }),
            makeActive({
                id: 'high',
                facts: [{ text: 'AAA high value fact' }],
                valueScore: 0.95,
            }),
        ];
        const result = compressMemories(memories);
        const highIdx = result.summary.indexOf('AAA');
        const lowIdx = result.summary.indexOf('ZZZ');
        expect(highIdx).toBeLessThan(lowIdx);
    });
});

describe('estimateCompression', () => {
    it('reports token savings for long memories', () => {
        const longFact =
            'Migration failures occurred because startup swallowed errors. Added schema verification recommendation across the entire database bootstrap sequence to prevent silent failure.';
        const memories = [
            makeActive({
                facts: [{ text: longFact }, { text: 'Another verbose fact about the same incident.' }],
                valueScore: 0.9,
            }),
        ];
        const { originalTokens, compressedTokens, savings } = estimateCompression(memories);
        expect(originalTokens).toBeGreaterThan(0);
        expect(compressedTokens).toBeGreaterThan(0);
        expect(savings).toBeGreaterThanOrEqual(0);
        expect(originalTokens).toBeGreaterThanOrEqual(compressedTokens);
    });
});