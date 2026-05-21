import { describe, expect, it } from 'vitest';
import { toClientSafeProviderFailures } from '../services/providerFailureSanitizer.js';

describe('providerFailureSanitizer', () => {
    it('strips raw error details and keeps only stage/provider/model', () => {
        const traces = [
            'ai1:openrouter:openai/gpt-5-nano:timeout after 20000ms token=sk-test-secret',
            'ai2:openrouter:anthropic/claude-sonnet-4.6:json parse failed with payload ...',
        ];

        const safe = toClientSafeProviderFailures(traces);

        expect(safe).toEqual([
            'ai1:openrouter:openai/gpt-5-nano',
            'ai2:openrouter:anthropic/claude-sonnet-4.6',
        ]);
        expect(safe.join(' ')).not.toContain('token=');
        expect(safe.join(' ')).not.toContain('timeout after');
    });

    it('limits response size deterministically to last N entries', () => {
        const traces = Array.from({ length: 12 }, (_, idx) => `ai1:p:m${idx}:detail`);
        const safe = toClientSafeProviderFailures(traces, 5);

        expect(safe).toHaveLength(5);
        expect(safe[0]).toBe('ai1:p:m7');
        expect(safe[4]).toBe('ai1:p:m11');
    });
});
