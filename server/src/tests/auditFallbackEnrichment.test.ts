import { describe, expect, it } from 'vitest';
import {
  backfillAnalysisGaps,
  classifyReasons,
  extractDeterministicEntities,
  extractDeterministicKeywords,
} from '../services/auditFallbackEnrichment.js';

const sd = {
  title: 'AI Citation Tracking for Brands | Acme Ledger',
  meta: { description: 'Acme Ledger measures AI citation tracking across ChatGPT, Perplexity and Claude.' },
  headings: {
    h1: ['AI citation tracking for brands'],
    h2: ['How AI citation tracking works', 'Pricing', 'Citation accuracy reports'],
  },
  html:
    '<meta property="og:site_name" content="Acme Ledger">' +
    '<script type="application/ld+json">{"@context":"https://schema.org","@graph":[' +
    '{"@type":"Organization","name":"Acme Ledger Inc"},{"@type":"WebPage","name":"Home"}]}</script>',
};

describe('classifyReasons', () => {
  it('puts problem findings in improvements and positive ones in strengths', () => {
    const r = classifyReasons(['312 words - thin content', 'Strong content depth and lexical diversity', 'Meta description missing']);
    expect(r.strengths).toEqual(['Strong content depth and lexical diversity']);
    expect(r.improvements).toEqual(['312 words - thin content', 'Meta description missing']);
  });

  it('handles empty and junk input', () => {
    expect(classifyReasons([])).toEqual({ strengths: [], improvements: [] });
    expect(classifyReasons(['', '  '] as string[])).toEqual({ strengths: [], improvements: [] });
  });
});

describe('extractDeterministicKeywords', () => {
  it('ranks phrases repeated across title, headings and meta', () => {
    const kws = extractDeterministicKeywords(sd);
    expect(kws[0]).toContain('citation tracking');
    expect(kws.length).toBeGreaterThan(0);
    expect(kws.length).toBeLessThanOrEqual(10);
  });

  it('returns nothing rather than guessing when the page has no text signals', () => {
    expect(extractDeterministicKeywords({})).toEqual([]);
    expect(extractDeterministicKeywords(null)).toEqual([]);
  });
});

describe('extractDeterministicEntities', () => {
  it('uses JSON-LD Organization, og:site_name and title brand, not WebPage names', () => {
    const ents = extractDeterministicEntities(sd, 'acme.example');
    expect(ents).toContain('Acme Ledger Inc');
    expect(ents).toContain('Acme Ledger');
    expect(ents).not.toContain('Home');
  });

  it('falls back to the hostname only when nothing is declared', () => {
    expect(extractDeterministicEntities({ title: 'Welcome' }, 'www.acme.example')).toEqual(['acme']);
  });

  it('ignores invalid JSON-LD', () => {
    const bad = { html: '<script type="application/ld+json">{not json</script>' };
    expect(extractDeterministicEntities(bad, 'x.example')).toEqual(['x']);
  });
});

describe('backfillAnalysisGaps', () => {
  const deterministic = {
    topical_keywords: ['citation tracking'],
    brand_entities: ['Acme Ledger'],
    content_highlights: [{ area: 'schema' }],
    recommendations: [{ title: 'Add JSON-LD schema' }, { title: 'Fix heading hierarchy' }, { title: 'Set canonical URL' }],
    category_grades: [{ label: 'Content Depth' }, { label: 'Technical Trust' }],
  };

  it('fills only empty fields and never overwrites provider values', () => {
    const ai: any = {
      topical_keywords: ['provider keyword'],
      brand_entities: [],
      recommendations: [{ title: 'Add JSON-LD schema' }],
      category_grades: [{ label: 'Content Depth', score: 40 }],
    };
    const report = backfillAnalysisGaps(ai, deterministic);
    expect(ai.topical_keywords).toEqual(['provider keyword']);
    expect(ai.brand_entities).toEqual(['Acme Ledger']);
    expect(ai.recommendations.map((r: any) => r.title)).toEqual([
      'Add JSON-LD schema',
      'Fix heading hierarchy',
      'Set canonical URL',
    ]);
    expect(ai.category_grades).toHaveLength(2);
    expect(ai.category_grades[0].score).toBe(40);
    expect(report.filled).toEqual(
      expect.arrayContaining(['brand_entities', 'content_highlights', 'recommendations', 'category_grades']),
    );
    expect(report.thinFields).toContain('key_takeaways');
  });

  it('leaves a complete payload untouched', () => {
    const ai: any = {
      topical_keywords: ['a'],
      brand_entities: ['b'],
      content_highlights: [{}],
      key_takeaways: ['k'],
      recommendations: [{ title: '1' }, { title: '2' }, { title: '3' }],
      category_grades: [{ label: 'Content Depth' }, { label: 'Technical Trust' }],
    };
    const before = JSON.stringify(ai);
    expect(backfillAnalysisGaps(ai, deterministic)).toEqual({ filled: [], thinFields: [] });
    expect(JSON.stringify(ai)).toBe(before);
  });

  it('is a no-op for invalid input', () => {
    expect(backfillAnalysisGaps(null, deterministic)).toEqual({ filled: [], thinFields: [] });
  });
});
