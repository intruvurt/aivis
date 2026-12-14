import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const callAIProvider = vi.hoisted(() => vi.fn());
vi.mock('../services/aiProviders.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/aiProviders.js')>();
  return { ...actual, callAIProvider: (...a: unknown[]) => callAIProvider(...a) };
});

import { parseModelJson, synthesizeQueriesFromCorpus } from '../services/queryIntelligenceSynthesis.js';

const identity = {
  primaryEntity: 'Acme Cite Ledger',
  aliases: [],
  domain: 'acme.example',
  schemaTypes: ['SoftwareApplication'],
  h1Texts: ['AI citation audits'],
  repeatedPhrases: [],
  businessCategory: 'software' as const,
};
const corpus = { bodyExcerpt: 'Acme audits how ChatGPT, Perplexity and Gemini cite websites, with evidence ids for every claim.' };
const templateFallback = () => [{ text: 'acme cite ledger reviews', intent: 'direct' as const, rationale: 'template' }];

// Shape seen from anthropic/claude-sonnet-4.5 via OpenRouter with response_format=json_object.
const OPENROUTER_REPLY = JSON.stringify({
  queries: [
    { text: 'How can I check if ChatGPT cites my website correctly?', intent: 'intent', rationale: 'Owner worried about AI attribution.' },
    { text: 'Which tools track brand citations in Perplexity answers?', intent: 'intent', rationale: 'Buyer researching tools.' },
    { text: 'Best software to audit AI search visibility for agencies', intent: 'longtail', rationale: 'Agency buyer intent.' },
    { text: 'Profound vs Peec AI for monitoring AI answer citations', intent: 'comparative', rationale: 'Comparing vendors.' },
    { text: 'Alternatives to manual spot checks of ChatGPT brand mentions', intent: 'comparative', rationale: 'Looking for alternatives.' },
    { text: 'How do answer engines decide which sources to cite?', intent: 'intent', rationale: 'Research question.' },
    { text: 'Is Acme Cite Ledger accurate at measuring AI citations?', intent: 'direct', rationale: 'Trust check.' },
    { text: 'Tool that shows evidence for every AI visibility score', intent: 'longtail', rationale: 'Specific need.' },
  ],
});

const saved = process.env.OPENROUTER_API_KEY;
beforeEach(() => { process.env.OPENROUTER_API_KEY = 'or-key'; callAIProvider.mockReset(); });
afterEach(() => { if (saved === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = saved; });

describe('parseModelJson', () => {
  it('accepts {queries:[...]}, bare arrays, single objects and prose-wrapped JSON', () => {
    expect(parseModelJson(OPENROUTER_REPLY)).toHaveLength(8);
    expect(parseModelJson('[{"text":"a b c d","intent":"intent"}]')).toHaveLength(1);
    expect(parseModelJson('{"text":"a b c d","intent":"Intent"}')).toEqual([{ text: 'a b c d', intent: 'intent', rationale: undefined }]);
    expect(parseModelJson(`Here are the queries:\n\`\`\`json\n${OPENROUTER_REPLY}\n\`\`\``)).toHaveLength(8);
    expect(parseModelJson('{"query":"x y z w","intent":"direct"}')[0].text).toBe('x y z w');
  });
  it('returns [] for non-JSON', () => {
    expect(parseModelJson('Sorry, I cannot help with that.')).toEqual([]);
  });
});

describe('synthesizeQueriesFromCorpus', () => {
  it('keeps the model queries from a realistic OpenRouter json_object reply', async () => {
    callAIProvider.mockResolvedValue(OPENROUTER_REPLY);
    const out = await synthesizeQueriesFromCorpus({ identity, corpus, templateFallback });
    expect(out.generation).toBe('corpus');
    expect(out.queries.length).toBeGreaterThanOrEqual(6);
    expect(out.queries.some((q) => q.intent === 'intent')).toBe(true);
    expect(out.queries.some((q) => q.intent === 'comparative')).toBe(true);
    // Asked for a JSON object, so json_object mode and the prompt agree.
    expect(callAIProvider.mock.calls[0][0].opts.responseFormat).toBe('json_object');
    expect(String(callAIProvider.mock.calls[0][0].prompt)).toContain('{"queries"');
  });
  it('does not reject queries whose words merely contain a brand token ("cite" in "citations")', async () => {
    callAIProvider.mockResolvedValue(OPENROUTER_REPLY);
    const out = await synthesizeQueriesFromCorpus({
      identity: { ...identity, primaryEntity: 'AiVIS Cite Ledger' },
      corpus,
      templateFallback,
      queryContext: {
        allowBrandOnly: false, requireDomain: true, requireCategory: false,
        brandForDirect: 'AiVIS Cite Ledger (aivis.biz)', brandForComparison: 'AiVIS Cite Ledger',
        canonicalDomain: 'aivis.biz', canonicalCategory: 'AI citation audit tool',
      } as any,
    });
    expect(out.generation).toBe('corpus');
    expect(out.queries.map((q) => q.text)).toContain('best software to audit ai search visibility for agencies');
    expect(out.queries.map((q) => q.text)).toContain('which tools track brand citations in perplexity answers');
  });
  it('labels the template fallback when the model output is unusable', async () => {
    callAIProvider.mockResolvedValue('I am unable to produce that.');
    const out = await synthesizeQueriesFromCorpus({ identity, corpus, templateFallback });
    expect(out.generation).toBe('template');
    expect(out.fallback_reason).toBe('unparseable_model_output');
  });
});
