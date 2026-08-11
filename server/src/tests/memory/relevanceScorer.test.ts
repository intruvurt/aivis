import { describe, it, expect } from 'vitest';
import {
    recencyScore,
    combineRelevance,
    clamp01,
    scoreMemoryInput,
    rescoreMemory,
    isExpired,
} from '../../services/memory/relevanceScorer.js';
import type { ActiveMemory } from '../../services/memory/types.js';

describe('relevanceScorer', () => {
    describe('recencyScore', () => {
        it('returns 1.0 at t=0', () => {
            expect(recencyScore(0)).toBe(1);
        });

        it('returns ~0.5 at halflife', () => {
            expect(recencyScore(72, 72)).toBeCloseTo(0.5, 2);
        });

        it('decays toward 0 over time', () => {
            expect(recencyScore(720, 72)).toBeLessThan(0.01);
        });
    });

    describe('combineRelevance', () => {
        it('returns 0 for zero dims', () => {
            expect(
                combineRelevance({
                    importance: 0,
                    recency: 0,
                    projectRelevance: 0,
                    reuseProbability: 0,
                    risk: 0,
                })
            ).toBe(0);
        });

        it('returns 1 for all-1 dims', () => {
            expect(
                combineRelevance({
                    importance: 1,
                    recency: 1,
                    projectRelevance: 1,
                    reuseProbability: 1,
                    risk: 1,
                })
            ).toBe(1);
        });

        it('stays within 0..1', () => {
            const result = combineRelevance({
                importance: 0.9,
                recency: 0.6,
                projectRelevance: 0.8,
                reuseProbability: 0.7,
                risk: 0.5,
            });
            expect(result).toBeGreaterThanOrEqual(0);
            expect(result).toBeLessThanOrEqual(1);
        });
    });

    describe('clamp01', () => {
        it('clamps negatives to 0', () => expect(clamp01(-1)).toBe(0));
        it('clamps >1 to 1', () => expect(clamp01(2)).toBe(1));
        it('passes through in-range values', () => expect(clamp01(0.5)).toBe(0.5));
        it('handles NaN', () => expect(clamp01(Number.NaN)).toBe(0));
    });

    describe('scoreMemoryInput', () => {
        it('defaults recency to 1.0 at creation', () => {
            const score = scoreMemoryInput({ facts: [{ text: 'test' }] });
            expect(score.recency).toBe(1);
        });

        it('weights high-risk high-importance memories higher', () => {
            const high = scoreMemoryInput({
                facts: [{ text: 'x' }],
                importance: 1,
                risk: 1,
                projectRelevance: 1,
                reuseProbability: 1,
            });
            const low = scoreMemoryInput({ facts: [{ text: 'x' }] });
            expect(high.combined).toBeGreaterThan(low.combined);
        });
    });

    describe('rescoreMemory', () => {
        it('decays recency with age', () => {
            const mem: ActiveMemory = {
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
                createdAt: new Date(Date.now() - 72 * 3600 * 1000).toISOString(),
                updatedAt: new Date().toISOString(),
            };
            const score = rescoreMemory(mem);
            expect(score.recency).toBeLessThan(1);
            expect(score.recency).toBeCloseTo(0.5, 1);
        });

        it('boosts reuse probability with access count', () => {
            const base: ActiveMemory = {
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
                accessCount: 5,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            };
            const score = rescoreMemory(base);
            expect(score.reuseProbability).toBeGreaterThan(0.5);
        });
    });

    describe('isExpired', () => {
        it('detects expired memories', () => {
            const mem: ActiveMemory = {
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
                expiresAt: new Date(Date.now() - 1000).toISOString(),
                accessCount: 0,
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
            };
            expect(isExpired(mem)).toBe(true);
        });

        it('returns false for not-yet-expired', () => {
            const mem: ActiveMemory = {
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
            };
            expect(isExpired(mem)).toBe(false);
        });
    });
});
