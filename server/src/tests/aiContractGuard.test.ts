import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { runDeterministicProviderFallback } from '../services/aiContractGuard.js';

const schema = z.object({
    visibility_score: z.number().int().min(0).max(100),
    summary: z.string(),
});

describe('aiContractGuard', () => {
    it('falls back when provider returns malformed JSON', async () => {
        const execute = vi
            .fn<(_: string, __: string) => Promise<string>>()
            .mockResolvedValueOnce('not-json')
            .mockResolvedValueOnce('{"visibility_score":72,"summary":"ok"}');

        const result = await runDeterministicProviderFallback({
            providers: [
                { provider: 'p1', model: 'm1' },
                { provider: 'p2', model: 'm2' },
            ],
            execute,
            schema,
            createDegraded: () => ({ visibility_score: 0, summary: 'degraded' }),
        });

        expect(result.degraded).toBe(false);
        expect(result.value.visibility_score).toBe(72);
        expect(result.attempts).toHaveLength(2);
        expect(result.attempts[0]?.ok).toBe(false);
        expect(result.attempts[1]?.ok).toBe(true);
    });

    it('falls back when first provider times out', async () => {
        const execute = vi
            .fn<(_: string, __: string) => Promise<string>>()
            .mockRejectedValueOnce(new Error('provider timed out after 20000ms'))
            .mockResolvedValueOnce('{"visibility_score":68,"summary":"fallback"}');

        const result = await runDeterministicProviderFallback({
            providers: [
                { provider: 'p1', model: 'm1' },
                { provider: 'p2', model: 'm2' },
            ],
            execute,
            schema,
            createDegraded: () => ({ visibility_score: 0, summary: 'degraded' }),
        });

        expect(result.degraded).toBe(false);
        expect(result.value.visibility_score).toBe(68);
        expect(result.attempts[0]).toMatchObject({ ok: false, provider: 'p1', model: 'm1' });
        expect(result.attempts[1]).toMatchObject({ ok: true, provider: 'p2', model: 'm2' });
    });

    it('keeps deterministic provider order on partial success', async () => {
        const execute = vi
            .fn<(_: string, __: string) => Promise<string>>()
            .mockRejectedValueOnce(new Error('429'))
            .mockResolvedValueOnce('{"visibility_score":61,"summary":"usable"}')
            .mockResolvedValueOnce('{"visibility_score":80,"summary":"should not be called"}');

        const result = await runDeterministicProviderFallback({
            providers: [
                { provider: 'p1', model: 'm1' },
                { provider: 'p2', model: 'm2' },
                { provider: 'p3', model: 'm3' },
            ],
            execute,
            schema,
            createDegraded: () => ({ visibility_score: 0, summary: 'degraded' }),
        });

        expect(result.degraded).toBe(false);
        expect(result.value.visibility_score).toBe(61);
        expect(execute).toHaveBeenCalledTimes(2);
        expect(execute.mock.calls[0]).toEqual(['p1', 'm1']);
        expect(execute.mock.calls[1]).toEqual(['p2', 'm2']);
    });

    it('returns degraded payload when all providers fail', async () => {
        const execute = vi
            .fn<(_: string, __: string) => Promise<string>>()
            .mockRejectedValue(new Error('all failed'));

        const result = await runDeterministicProviderFallback({
            providers: [
                { provider: 'p1', model: 'm1' },
                { provider: 'p2', model: 'm2' },
            ],
            execute,
            schema,
            createDegraded: (failures) => ({
                visibility_score: 0,
                summary: `degraded:${failures.length}`,
            }),
        });

        expect(result.degraded).toBe(true);
        expect(result.value).toEqual({ visibility_score: 0, summary: 'degraded:2' });
        expect(result.attempts).toHaveLength(2);
        expect(result.attempts.every((attempt) => attempt.ok === false)).toBe(true);
    });

    it('fails schema validation and continues fallback on schema drift', async () => {
        const execute = vi
            .fn<(_: string, __: string) => Promise<string>>()
            .mockResolvedValueOnce('{"score":99}')
            .mockResolvedValueOnce('{"visibility_score":55,"summary":"contract-ok"}');

        const result = await runDeterministicProviderFallback({
            providers: [
                { provider: 'p1', model: 'm1' },
                { provider: 'p2', model: 'm2' },
            ],
            execute,
            schema,
            createDegraded: () => ({ visibility_score: 0, summary: 'degraded' }),
        });

        expect(result.degraded).toBe(false);
        expect(result.value.visibility_score).toBe(55);
        expect(result.attempts[0]?.ok).toBe(false);
        expect((result.attempts[0] as { error: string }).error.toLowerCase()).toContain('visibility_score');
    });
});
