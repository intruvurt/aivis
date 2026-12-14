import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const httpFetchMock = vi.hoisted(() => vi.fn());
vi.mock('../lib/httpClient.js', () => ({ httpFetch: httpFetchMock, default: httpFetchMock }));

import { getYouComApiKey, searchOpenRouterWebRaw, searchYouComApi } from '../services/webSearch.js';

const saved = { or: process.env.OPENROUTER_API_KEY, you: process.env.SEARCH_API_KEY, ydc: process.env.YDC_API_KEY };
beforeEach(() => { httpFetchMock.mockReset(); });
afterEach(() => {
  if (saved.or === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = saved.or;
  if (saved.you === undefined) delete process.env.SEARCH_API_KEY; else process.env.SEARCH_API_KEY = saved.you;
  if (saved.ydc === undefined) delete process.env.YDC_API_KEY; else process.env.YDC_API_KEY = saved.ydc;
  vi.unstubAllGlobals();
});

describe('searchOpenRouterWebRaw', () => {
  it('maps url_citation annotations to search results', async () => {
    process.env.OPENROUTER_API_KEY = 'or-key';
    httpFetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => '',
      json: async () => ({
        choices: [{ message: {
          content: 'found',
          annotations: [{ type: 'url_citation', url_citation: { url: 'https://example.com/a', title: 'Example A', content: 'about A' } }],
        } }],
      }),
    });
    const r = await searchOpenRouterWebRaw('example', 5);
    expect(r).toEqual([{ title: 'Example A', snippet: 'about A', href: 'https://example.com/a' }]);
  });

  it('returns [] without a key or when the call fails', async () => {
    delete process.env.OPENROUTER_API_KEY;
    delete process.env.OPEN_ROUTER_API_KEY;
    expect(await searchOpenRouterWebRaw('x')).toEqual([]);
    process.env.OPENROUTER_API_KEY = 'or-key';
    httpFetchMock.mockResolvedValue({ ok: false, status: 500, text: async () => 'boom', json: async () => ({}) });
    expect(await searchOpenRouterWebRaw('x')).toEqual([]);
  });
});

describe('searchYouComApi request', () => {
  it('POSTs to the v1 search endpoint and maps results.web', async () => {
    process.env.SEARCH_API_KEY = 'good';
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      results: { web: [{ url: 'https://example.com/a', title: 'A', description: 'desc', contents: { highlights: ['hl'], markdown: '# A' } }] },
    }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const info = vi.spyOn(console, 'info').mockImplementation(() => {});
    const r = await searchYouComApi('acme citations', 5);
    expect(info).toHaveBeenCalledWith('[YouCom] search ok', expect.objectContaining({ status: 200, results: 1 }));
    info.mockRestore();
    expect(fetchMock.mock.calls[0][0]).toBe('https://ydc-index.io/v1/search');
    expect(fetchMock.mock.calls[0][1].method).toBe('POST');
    expect(fetchMock.mock.calls[0][1].headers['X-API-Key']).toBe('good');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer good');
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ query: 'acme citations', count: 5 });
    expect(r).toEqual([{ title: 'A', snippet: 'hl', href: 'https://example.com/a', markdown: '# A' }]);
  });
});

describe('getYouComApiKey', () => {
  it('prefers YDC_API_KEY and falls back to SEARCH_API_KEY', () => {
    process.env.SEARCH_API_KEY = 'legacy';
    delete process.env.YDC_API_KEY;
    expect(getYouComApiKey()).toBe('legacy');
    process.env.YDC_API_KEY = 'ydc';
    expect(getYouComApiKey()).toBe('ydc');
    delete process.env.YDC_API_KEY;
  });
});

describe('searchYouComApi cooldown', () => {
  it('stops calling You.com after a 403', async () => {
    process.env.SEARCH_API_KEY = 'bad';
    const fetchMock = vi.fn().mockResolvedValue(new Response('forbidden', { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);
    expect(await searchYouComApi('q1')).toEqual([]);
    expect(await searchYouComApi('q2')).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
