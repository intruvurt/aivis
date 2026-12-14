import { describe, expect, it, vi } from 'vitest';

const callAIProvider = vi.hoisted(() => vi.fn(async () => 'You could try Acme Widgets (acme.example.com) or other vendors.'));
vi.mock('../services/aiProviders.js', () => ({ callAIProvider }));
vi.mock('../services/webSearch.js', () => ({ researchYouCom: vi.fn(async () => null) }));

import { CITATION_PROBE_CHAIN, measureCitationRate } from '../services/deterministicCitationRateMeasurement.js';

describe('citation probe chain requests', () => {
  it('asks every OpenRouter slot for prose (not json_object) with enough tokens', async () => {
    const m = await measureCitationRate(
      { brand: 'Acme Widgets', domain: 'acme.example.com', niche: 'industrial widgets', entityLabels: [] } as any,
      2,
      'test-key',
    );
    const probeCalls = callAIProvider.mock.calls.filter((c: any[]) => c[0]?.opts?.systemPrompt?.startsWith('You are a helpful AI assistant'));
    expect(probeCalls.length).toBeGreaterThan(0);
    for (const [args] of probeCalls as any[]) {
      expect(args.opts.responseFormat).toBe('text');
      expect(args.opts.max_tokens).toBeGreaterThanOrEqual(600);
    }
    const gemini = (probeCalls as any[]).find(([a]) => a.model === 'google/gemini-3.8-flash');
    expect(gemini?.[0].opts.max_tokens).toBe(900);
    expect(CITATION_PROBE_CHAIN.find((s) => s.model === 'google/gemini-3.8-flash')?.maxTokens).toBe(900);
    expect(m.queries.length).toBeGreaterThan(0);
  });
});
