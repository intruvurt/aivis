/**
 * 15 Dec 2026 aivis.biz report check (score 80, "Biggest gap: Page loads
 * within 3 seconds"). Each test pins one cause found in that report.
 */
import { describe, expect, it } from 'vitest';
import { extractEvidenceFromScrapedData } from '../services/audit/evidenceLedger.js';
import { evaluateRules } from '../services/audit/ruleEngine.js';
import { scoreQueryQuality } from '../services/queryTrustEngine.js';

function scrape(data: Record<string, unknown>) {
  return { url: 'https://example.com/', data: { title: 'Example', wordCount: 1200, ...data } } as any;
}

describe('schema rules see the parsed JSON-LD types', () => {
  it('S02b and S03 pass when SoftwareApplication/Product and several types are present', () => {
    const ledger = extractEvidenceFromScrapedData('run-1', scrape({
      structuredData: {
        jsonLdCount: 3,
        malformedJsonLdCount: 0,
        types: { Organization: 1, SoftwareApplication: 1, Product: 1 },
        uniqueTypes: ['Organization', 'SoftwareApplication', 'Product'],
        hasLocalBusiness: false,
        hasFAQ: false,
        hasService: false,
        raw: [],
      },
    }));
    const results = evaluateRules(ledger.items, 0);
    const byId = new Map(results.map((r) => [r.ruleId ?? (r as any).id, r]));
    expect(byId.get('S02b')?.passed).toBe(true);
    expect(byId.get('S03')?.passed).toBe(true);
  });
});

describe('page load is the page, not the scraper', () => {
  it('R01 passes for a fast page measured by a single fetch', () => {
    const ledger = extractEvidenceFromScrapedData('run-2', scrape({ pageLoadMs: 273 }));
    const r01 = evaluateRules(ledger.items, 0).find((r) => (r.ruleId ?? (r as any).id) === 'R01');
    expect(r01?.passed).toBe(true);
  });
});

describe('query intent classification', () => {
  const all = [
    'tool to audit if ai models can extract answers from my content',
    'difference between seo rank tracking and ai citation measurement',
    'my site ranks on google but ai never mentions it why',
    'what schema and metadata do ai models need to cite a website',
  ];
  it.each(all)('"%s" has a classified intent', (q) => {
    const r = scoreQueryQuality(q, ['Example'], ['citation'], all);
    expect(r.weak_reasons.some((w) => w.startsWith('no_intent'))).toBe(false);
  });
  it('word-boundary matching: "prefix showing" has no intent', () => {
    const r = scoreQueryQuality('prefix showing', ['Example'], [], ['prefix showing']);
    expect(r.weak_reasons.some((w) => w.startsWith('no_intent'))).toBe(true);
  });
});

describe('query intent: product-noun and site: probes (aivis.biz 15:24 run)', () => {
  const all = ['ai visibility audit tool with evidence-backed scoring', 'site:aivis.biz AiVIS Cite Ledger'];
  it.each(all)('"%s" has a classified intent', (q) => {
    const r = scoreQueryQuality(q, ['AiVIS Cite Ledger'], ['citation'], all);
    expect(r.weak_reasons.some((w) => w.startsWith('no_intent'))).toBe(false);
  });
});
