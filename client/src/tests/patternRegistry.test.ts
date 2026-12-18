import { describe, expect, it } from 'vitest';
import { buildPatternRegistry, formatSourceSites, type PatternAuditRow } from '../utils/patternRegistry';

const audit = (url: string, titles: string[], score = 50, seoFail: string[] = []): PatternAuditRow => ({
  url,
  visibility_score: score,
  recommendations: titles.map((title) => ({ title })),
  seo_diagnostics: Object.fromEntries(seoFail.map((c) => [c, { status: 'fail' as const }])),
});

describe('buildPatternRegistry', () => {
  it('keeps the source sites of every pattern (provenance)', () => {
    const reg = buildPatternRegistry([
      audit('https://shop.com/a', ['Add FAQ schema']),
      audit('https://shop.com/b', ['Add FAQ schema']),
      audit('https://www.saas.io/', ['Add FAQ schema', 'Clarify entity']),
    ]);
    const faq = reg.find((p) => p.id === 'add faq schema')!;
    expect(faq.observedCount).toBe(3);
    expect(faq.sourceSites).toEqual(['shop.com', 'saas.io']);
    expect(faq.status).toBe('recurring');
    const entity = reg.find((p) => p.id === 'clarify entity')!;
    expect(entity.sourceSites).toEqual(['saas.io']);
    expect(entity.status).toBe('emerging');
  });

  it('a site layer built from one site never contains another site', () => {
    const siteOnly = buildPatternRegistry([audit('https://shop.com/', ['Fix titles'])]);
    expect(siteOnly.every((p) => p.sourceSites.every((s) => s === 'shop.com'))).toBe(true);
  });

  it('keeps the existing ranking: (100 - score) / 10 per audit, 2 per failed SEO check', () => {
    const reg = buildPatternRegistry([
      audit('https://a.com', ['Low'], 90, ['meta_description']),
      audit('https://a.com', ['High'], 20),
    ]);
    expect(reg.map((p) => [p.label, p.impactScore])).toEqual([
      ['High', 8],
      ['Mandatory SEO: meta description', 2],
      ['Low', 1],
    ]);
  });

  it('returns nothing for no audits', () => {
    expect(buildPatternRegistry([])).toEqual([]);
  });
});

describe('formatSourceSites', () => {
  it('names one site, or the top site plus a count', () => {
    expect(formatSourceSites(['a.com'])).toBe('a.com');
    expect(formatSourceSites(['a.com', 'b.com'])).toBe('a.com +1 site');
    expect(formatSourceSites(['a.com', 'b.com', 'c.com'])).toBe('a.com +2 sites');
    expect(formatSourceSites([])).toBe('unknown site');
  });
});
