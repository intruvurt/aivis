import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../infra/redis.js', () => ({ getRedis: () => null }));

describe('scrapeGeekflare reads the format-keyed response', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    delete process.env.GEEKFLARE_API_KEY;
  });

  // Live response shape, checked 15 Dec 2026 against api.geekflare.com:
  // { apiStatus: 'success', apiCode: 200, data: { markdownLlm: '...' } }.
  // Only data.html/content/markdown/text were read, so every audit logged
  // geekflare_scrape with 0 words.
  it('returns the markdownLlm text for format markdown-llm', async () => {
    process.env.GEEKFLARE_API_KEY = 'test-key';
    const text = '# AiVIS\n\nAI visibility audits with evidence for every finding.';
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      JSON.stringify({ timestamp: 1, apiStatus: 'success', apiCode: 200, meta: {}, data: { markdownLlm: text } }),
      { status: 201, headers: { 'content-type': 'application/json' } },
    )));
    const { scrapeGeekflare } = await import('../services/geekflareService.js');
    const out = await scrapeGeekflare('https://aivis.biz/', 'markdown-llm');
    expect(out?.content).toBe(text);
  });
});
