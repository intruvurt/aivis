import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.fn();
vi.mock('axios', () => ({ default: { post: (...a: any[]) => post(...a) }, post: (...a: any[]) => post(...a) }));

let mod: typeof import('../config/aiProviders.js');

beforeAll(async () => {
  process.env.OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY || 'test-key';
  mod = await import('../config/aiProviders.js');
});

const ok = (content: string) => ({
  status: 200,
  data: JSON.stringify({ choices: [{ message: { content }, finish_reason: 'stop' }] }),
});

describe('OpenRouter response_format per model', () => {
  beforeEach(() => post.mockReset());

  it('omits response_format for perplexity/* and extracts JSON from prose', async () => {
    post.mockResolvedValueOnce(ok('Here is the result:\n```json\n{"mentioned": true}\n```'));
    const out = await mod.openrouterPrompt('q', {}, 0, 'perplexity/sonar', 400, 'sys', 0, 'json_object');
    expect(post.mock.calls[0][1].response_format).toBeUndefined();
    expect(JSON.parse(out)).toEqual({ mentioned: true });
  });

  it('still sends response_format for models that support it', async () => {
    post.mockResolvedValueOnce(ok('{"a":1}'));
    await mod.openrouterPrompt('q', {}, 0, 'google/gemini-3.8-flash', 400, 'sys', 0, 'json_object');
    expect(post.mock.calls[0][1].response_format).toEqual({ type: 'json_object' });
  });

  it('rejects a perplexity reply that contains no JSON', async () => {
    post.mockResolvedValueOnce(ok('I could not find anything about that brand.'));
    await expect(
      mod.openrouterPrompt('q', {}, 0, 'perplexity/sonar', 400, 'sys', 0, 'json_object'),
    ).rejects.toThrow(/non-JSON/);
  });

  it('modelSupportsResponseFormat flags only perplexity', () => {
    expect(mod.modelSupportsResponseFormat('perplexity/sonar-pro')).toBe(false);
    expect(mod.modelSupportsResponseFormat('anthropic/claude-sonnet-4.5')).toBe(true);
  });

  it('describeOpenRouterError includes the upstream provider reason', () => {
    const msg = mod.describeOpenRouterError(
      { error: { message: 'Provider returned error', metadata: { provider_name: 'Perplexity', raw: { error: 'response_format not supported' } } } },
      'fallback',
    );
    expect(msg).toContain('Provider returned error');
    expect(msg).toContain('provider=Perplexity');
    expect(msg).toContain('response_format not supported');
    expect(mod.describeOpenRouterError({}, 'fallback')).toBe('fallback');
  });
});
