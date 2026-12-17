import { describe, expect, it } from 'vitest';
import { evaluateRules } from '../services/audit/ruleEngine.js';
import { brandMentionRejection } from '../services/answerPresenceService.js';
import { aiQuestionCounts, liveChecksFromResult, liveCheckSentence } from '../services/publicReportLinks.js';

// seocontrol.app public report, 17 Dec 2026: JSON-LD had MobileApplication +
// Offer, yet EC01 "No Product JSON-LD schema" fired as a critical −15 finding.
const ev = (key: string, value: unknown) => ({ key, value, status: 'present' }) as any;

describe('SoftwareApplication subtypes count as product schema (seocontrol.app)', () => {
  const run = (types: string[]) =>
    evaluateRules(
      [
        ev('ecommerce_platform', { isEcommerce: true }),
        ev('product_schema', { present: false, types: [] }),
        ev('structured_data', { uniqueTypes: types }),
      ],
      0,
    ).find((r) => r.ruleId === 'EC01');

  it('passes EC01 for MobileApplication and WebApplication', () => {
    expect(run(['WebSite', 'MobileApplication', 'Offer'])?.passed).toBe(true);
    expect(run(['WebApplication'])?.passed).toBe(true);
  });

  it('still fails EC01 with no product or software type', () => {
    expect(run(['WebSite', 'FAQPage'])?.passed).toBe(false);
  });
});

// Real answers from the seocontrol.app citation test, 17 Dec 2026.
describe('brand mention judging (seocontrol.app)', () => {
  const brand = 'SEO Control';
  const domain = 'seocontrol.app';

  it('rejects a no-information refusal', () => {
    const t = `I don't have enough verified information about a specific product called "SEO Control" or its competitors to provide a reliable comparison.`;
    expect(brandMentionRejection(t, brand, domain)).toBe('no_information');
  });

  it('rejects a raw JSON blob', () => {
    const t = '{ "cite_ledger_score": 0, "data_confidence": "low", "verdict": "No verifiable signals exist for SEO Control pricing" }';
    expect(brandMentionRejection(t, brand, domain)).toBe('structured_output');
  });

  it('rejects a definition of the generic phrase', () => {
    const t =
      'SEO Control is the set of management processes, permissions, and tooling that govern how technical, content, and authority signals are created, changed, and monitored to influence search engine rankings.';
    expect(brandMentionRejection(t, brand, domain)).toBe('generic_phrase');
  });

  it('keeps an answer about the product', () => {
    const t =
      'SEO Control looks worth it if the main need is an all-in-one website monitoring and audit tool for a small number of sites, at a relatively low monthly price.';
    expect(brandMentionRejection(t, brand, domain)).toBeNull();
  });

  it('keeps an answer that names the domain', () => {
    expect(brandMentionRejection('SEO Control (seocontrol.app) watches rankings.', brand, domain)).toBeNull();
  });

  it('does not apply the generic-phrase rule to coined names', () => {
    expect(brandMentionRejection('Nike makes running shoes.', 'Nike', 'nike.com')).toBeNull();
    expect(brandMentionRejection('AiVIS measures citations.', 'AiVIS', 'aivis.biz')).toBeNull();
  });
});

// seocontrol.app re-audit, 17 Dec 2026 17:21 UTC: share text said "AI engines
// mentioned seocontrol.app for 3 of 15 test questions".
describe('seocontrol.app share count and mention judging (re-audit)', () => {
  const brand = 'SEO Control';
  const domain = 'seocontrol.app';

  it('rejects an "I don\'t have evidence" refusal', () => {
    const t =
      'I don\'t have evidence that a product named "SEO Control" integrates with Google Search Console or Google Analytics; please provide a product link or exact vendor name so I can check integration details.';
    expect(brandMentionRejection(t, brand, domain)).toBe('no_information');
  });

  it('rejects the lowercase phrase even next to product words', () => {
    const t =
      'It can be worth paying for an SEO control/review if you lack in-house expertise; smaller sites with simple needs may get similar value from free tools.';
    expect(brandMentionRejection(t, brand, domain)).toBe('generic_phrase');
  });

  it('still keeps a capitalized product answer', () => {
    const t = 'SEO Control is an iPhone app that checks up to 1,000 pages a week for $6.99 a month.';
    expect(brandMentionRejection(t, brand, domain)).toBeNull();
  });

  const row = (query: string, mentioned: boolean, source = 'ai_simulation') => ({
    query,
    mentioned,
    source,
    qualification: { retrievalSucceeded: true },
  });
  const ap = {
    primary_entity: 'SEO Control',
    aliases: ['Seocontrol'],
    queries_tested: 15,
    mentions_found: 3,
    identity_debug: { entity_graph: { domains: ['seocontrol.app'] } },
    evidence: [
      ...Array.from({ length: 12 }, (_, i) => row(`unbranded question ${i}`, false)),
      row('seo control review is it worth paying for', true),
      row('does seo control integrate with google search console and analytics', true),
      row('site:seocontrol.app SEO Control', true, 'web_search_presence'),
    ],
  };

  it('counts only AI questions and splits out unbranded ones', () => {
    expect(aiQuestionCounts(ap)).toEqual({ tested: 14, mentioned: 2, unbrandedTested: 12, unbrandedMentioned: 0 });
  });

  it('share text leaves out the own-site web search', () => {
    const { liveChecks } = liveChecksFromResult({ answer_presence: ap });
    const text = liveCheckSentence({ entityName: 'seocontrol.app', liveChecks } as any);
    expect(text).toBe(
      'In live checks, AI engines mentioned seocontrol.app for 2 of 14 test questions, and for 0 of the 12 that did not name it.',
    );
  });

  it('does not quote web-search-only results as AI engines', () => {
    const webOnly = { ...ap, evidence: [row('site:seocontrol.app SEO Control', true, 'web_search_presence')] };
    expect(liveChecksFromResult({ answer_presence: webOnly }).liveChecks).toBeUndefined();
  });
});
