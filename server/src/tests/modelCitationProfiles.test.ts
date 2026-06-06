import { describe, it, expect } from 'vitest';
import type { SSFREvidenceItem } from '../../../shared/types.js';
import { analyzeAllModels, analyzeModelCitation } from '../services/audit/modelCitationProfiles.js';

function ev(key: string, value: unknown, status: SSFREvidenceItem['status'], family: SSFREvidenceItem['family'] = 'source'): SSFREvidenceItem {
  return { family, evidence_key: key, value, source: 'scraper', status, confidence: 1 };
}

// Strong, fully-anchored page with all crawlers allowed.
function strongEvidence(): SSFREvidenceItem[] {
  return [
    ev('ai_crawler_access', { GPTBot: true, ClaudeBot: true, PerplexityBot: true, 'Google-Extended': true }, 'partial'),
    ev('organization_schema', true, 'present'),
    ev('same_as_links', ['https://www.wikidata.org/wiki/Q1', 'https://x.com/a', 'https://linkedin.com/company/a'], 'present'),
    ev('author_entity', true, 'present'),
    ev('faq_schema', true, 'present', 'signal'),
    ev('json_ld_schemas', ['Organization', 'FAQPage'], 'present', 'signal'),
    ev('llms_txt', true, 'present'),
    ev('tldr_block', true, 'present', 'fact'),
    ev('question_headings', true, 'present', 'fact'),
    ev('external_links', 5, 'present', 'fact'),
    ev('word_count', 1800, 'present', 'fact'),
    ev('heading_hierarchy', { h1: 1, h2: 4, h3: 6 }, 'present', 'signal'),
    ev('h1_heading', ['Title'], 'present', 'signal'),
    ev('meta_description', 'A precise description of the page content for AI snippets.', 'present', 'signal'),
    ev('sitemap', true, 'present', 'signal'),
  ];
}

describe('model citation profiles', () => {
  it('returns all four models with per-model retrieval + score', () => {
    const results = analyzeAllModels(strongEvidence());
    expect(results.map((r) => r.model).sort()).toEqual(['chatgpt', 'claude', 'google_ai', 'perplexity']);
    for (const r of results) {
      expect(r.retrieval.length).toBeGreaterThan(20);
      expect(r.score).toBeGreaterThanOrEqual(80); // strong page scores high everywhere
      expect(r.crawlerAccess).toBe('allowed');
    }
  });

  it('hard-gates a model when ITS specific crawler is blocked (others unaffected)', () => {
    const ev1 = strongEvidence();
    // Block only PerplexityBot.
    ev1[0] = ev('ai_crawler_access', { GPTBot: true, ClaudeBot: true, PerplexityBot: false, 'Google-Extended': true }, 'partial');
    const results = analyzeAllModels(ev1);
    const perplexity = results.find((r) => r.model === 'perplexity')!;
    const chatgpt = results.find((r) => r.model === 'chatgpt')!;
    expect(perplexity.crawlerAccess).toBe('blocked');
    expect(perplexity.score).toBeLessThanOrEqual(20);
    expect(perplexity.gaps[0].severity).toBe('critical');
    expect(perplexity.gaps[0].label).toMatch(/PerplexityBot/);
    // ChatGPT is unaffected by Perplexity's block.
    expect(chatgpt.crawlerAccess).toBe('allowed');
    expect(chatgpt.score).toBeGreaterThanOrEqual(80);
  });

  it('produces model-specific gaps + remediation for a weak page', () => {
    const weak: SSFREvidenceItem[] = [
      ev('ai_crawler_access', { GPTBot: true, ClaudeBot: true, PerplexityBot: true, 'Google-Extended': true }, 'partial'),
      ev('organization_schema', false, 'missing'),
      ev('faq_schema', false, 'missing', 'signal'),
      ev('llms_txt', false, 'missing'),
    ];
    const google = analyzeModelCitation('google_ai', weak);
    const perplexity = analyzeModelCitation('perplexity', weak);
    // Google AI's top gap should mention FAQ schema; Perplexity's should mention llms.txt or answer block.
    expect(google.gaps.some((g) => /FAQ/i.test(g.label))).toBe(true);
    expect(perplexity.gaps.some((g) => /llms\.txt|answer block/i.test(g.remediation + g.label))).toBe(true);
    expect(google.score).toBeLessThan(60);
  });

  it('is deterministic', () => {
    const e = strongEvidence();
    expect(JSON.stringify(analyzeAllModels(e))).toBe(JSON.stringify(analyzeAllModels(e)));
  });
});
