import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const httpFetchMock = vi.hoisted(() => vi.fn());
vi.mock('../lib/httpClient.js', () => ({ httpFetch: httpFetchMock, default: httpFetchMock }));

import {
  citesDomain,
  extractCitedUrls,
  openRouterChat,
  useDirectVendorKey,
} from '../lib/openRouterChat.js';
import { extractJsonValue } from '../lib/jsonUtils.js';

const ENV_KEYS = ['OPENROUTER_API_KEY', 'OPEN_ROUTER_API_KEY', 'PREFER_DIRECT_AI_KEYS'];
const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const k of ENV_KEYS) { saved[k] = process.env[k]; delete process.env[k]; }
});
afterEach(() => {
  for (const k of ENV_KEYS) {
    if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k];
  }
  vi.unstubAllGlobals();
});

describe('useDirectVendorKey', () => {
  it('prefers OpenRouter when its key is set', () => {
    process.env.OPENROUTER_API_KEY = 'or-key';
    expect(useDirectVendorKey('sk-vendor')).toBe(false);
  });
  it('uses the vendor key when OpenRouter is absent or direct keys are preferred', () => {
    expect(useDirectVendorKey('sk-vendor')).toBe(true);
    process.env.OPENROUTER_API_KEY = 'or-key';
    process.env.PREFER_DIRECT_AI_KEYS = 'true';
    expect(useDirectVendorKey('sk-vendor')).toBe(true);
  });
  it('never uses a missing vendor key', () => {
    expect(useDirectVendorKey('')).toBe(false);
    expect(useDirectVendorKey(undefined)).toBe(false);
  });
});

describe('extractCitedUrls / citesDomain', () => {
  it('reads url_citation annotations and top-level citations', () => {
    const urls = extractCitedUrls({
      citations: ['https://docs.example.com/a'],
      choices: [{ message: { annotations: [{ type: 'url_citation', url_citation: { url: 'https://example.com/' } }] } }],
    });
    expect(urls).toEqual(expect.arrayContaining(['https://example.com/', 'https://docs.example.com/a']));
    expect(citesDomain(urls, 'example.com')).toBe(true);
  });
  it('does not match look-alike domains', () => {
    expect(citesDomain(['https://notexample.com/x'], 'example.com')).toBe(false);
    expect(citesDomain([], 'example.com')).toBe(false);
  });
});

describe('openRouterChat', () => {
  it('returns content, model and cited URLs on success', async () => {
    process.env.OPENROUTER_API_KEY = 'or-key';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        model: 'anthropic/claude-sonnet-4.5',
        choices: [{ message: { content: 'hello', annotations: [{ type: 'url_citation', url_citation: { url: 'https://example.com' } }] } }],
      }),
      text: async () => '',
    });
    httpFetchMock.mockImplementation(fetchMock);
    const r = await openRouterChat({ model: 'anthropic/claude-sonnet-4.5', prompt: 'hi', webSearch: true });
    expect(r.content).toBe('hello');
    expect(r.citedUrls).toContain('https://example.com');
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.plugins?.[0]?.id).toBe('web');
  });
  it('throws on an HTTP error instead of returning empty content', async () => {
    process.env.OPENROUTER_API_KEY = 'or-key';
    httpFetchMock.mockResolvedValue({ ok: false, status: 401, json: async () => ({}), text: async () => 'unauthorized' });
    await expect(openRouterChat({ model: 'openai/gpt-4o-mini', prompt: 'hi' })).rejects.toThrow();
  });
  it('throws when no OpenRouter key is configured', async () => {
    await expect(openRouterChat({ model: 'openai/gpt-4o-mini', prompt: 'hi' })).rejects.toThrow();
  });
});

describe('extractJsonValue', () => {
  it('parses JSON wrapped in prose and fences', () => {
    expect(extractJsonValue('Here you go:\n```json\n{"queries":["a"]}\n```\nHope that helps')).toEqual({ queries: ['a'] });
    expect(extractJsonValue('Sure! {"queries":[{"query":"x {y}"}]} done')).toEqual({ queries: [{ query: 'x {y}' }] });
    expect(extractJsonValue('<think>{bad}</think>{"ok":true}')).toEqual({ ok: true });
  });
  it('returns null when there is no JSON', () => {
    expect(extractJsonValue('no json here')).toBeNull();
    expect(extractJsonValue('{"truncated": ')).toBeNull();
    expect(extractJsonValue(null)).toBeNull();
  });
});
