import { describe, it, expect, vi } from 'vitest';
import type { RetrievalAdapter } from '../interfaces.js';
import { runRetrievalProbe } from '../runRetrievalProbe.js';

describe('runRetrievalProbe', () => {
    it('collects signals from injected adapters and computes gap', async () => {
        const mockAdapter: RetrievalAdapter = {
            provider: 'mock',
            probe: vi.fn(async (q: string) => [
                { provider: 'mock', query: q, found: true, rank: 1, citedUrl: 'https://example.com', confidence: 0.9, latencyMs: 10 },
            ]),
        };

        const { signals, gap } = await runRetrievalProbe('test query', 'https://aivis.biz', { timeoutMs: 1000 }, [mockAdapter]);
        expect(Array.isArray(signals)).toBe(true);
        expect(signals.length).toBe(1);
        expect(signals[0].provider).toBe('mock');
        expect(gap).toHaveProperty('retrievalFound');
    });
});
