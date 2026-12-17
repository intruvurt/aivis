import { describe, expect, it } from 'vitest';
import { evaluateRules } from '../services/audit/ruleEngine.js';
import { brandMentionRejection } from '../services/answerPresenceService.js';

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
