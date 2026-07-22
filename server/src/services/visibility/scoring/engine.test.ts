import { describe, it, expect } from 'vitest';
import { evaluateCitationEvaluation } from './engine.js';

describe('citation scoring engine', () => {
    it('recognizes entity as primary and returns high score + citation_confirmed', () => {
        const evalInput = {
            entityDetected: true,
            mentionType: 'primary' as const,
            position: 1,
            attributionReasons: ['schema_signal', 'third_party_validation'] as const,
            confidence: 0.9,
            model: { provider: 'openai', model: 'gpt-test' },
        };

        const result = evaluateCitationEvaluation(evalInput as any);
        expect(result.score).toBeGreaterThanOrEqual(75);
        expect(result.verdict).toBe('citation_confirmed');
    });

    it('flags misconception when indicated and returns misconception verdict', () => {
        const evalInput = {
            entityDetected: true,
            mentionType: 'secondary' as const,
            position: 4,
            attributionReasons: [] as const,
            confidence: 0.6,
            misconception: true,
        };

        const result = evaluateCitationEvaluation(evalInput as any);
        expect(result.verdict).toBe('misconception');
    });

    it('detects unsupported claim and returns unsupported_claim verdict', () => {
        const evalInput = {
            entityDetected: false,
            mentionType: 'absent' as const,
            attributionReasons: [] as const,
            confidence: 0.3,
            unsupportedClaim: true,
        };

        const result = evaluateCitationEvaluation(evalInput as any);
        expect(result.verdict).toBe('unsupported_claim');
    });
});
