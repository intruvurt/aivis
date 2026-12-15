/**
 * 15 Dec 2026 coupleup.xyz report check: AI-bot blocking scored A/100, a
 * 100% "cited" rate from answers about other apps, shop rules on a non-shop
 * site, and T03 with no evidence.
 */
import { describe, expect, it } from 'vitest';
import { extractEvidenceFromScrapedData } from '../services/audit/evidenceLedger.js';
import { evaluateRules } from '../services/audit/ruleEngine.js';
import { heuristicDetect } from '../services/deterministicCitationRateMeasurement.js';

const rule = (results: ReturnType<typeof evaluateRules>, id: string) => results.find((r) => r.ruleId === id);

function ledgerFor(data: Record<string, unknown>) {
  return extractEvidenceFromScrapedData('run-c', {
    url: 'https://coupleup.xyz/',
    data: { title: 'CoupleUp', wordCount: 124, ...data },
  } as any);
}

describe('AI crawler blocking', () => {
  it('fails C02 when GPTBot, ChatGPT-User and ClaudeBot are disallowed (names as the scraper stores them)', () => {
    const ledger = ledgerFor({
      robots: {
        fetched: true,
        allows: { GPTBot: false, 'ChatGPT-User': false, ClaudeBot: false, 'Google-Extended': false, PerplexityBot: true, 'OAI-SearchBot': true, '*': true },
      },
    });
    const c02 = rule(evaluateRules(ledger.items, ledger.contradictions), 'C02');
    expect(c02?.passed).toBe(false);
    expect(c02?.hardBlocker).toBe(true);
  });

  it('passes C02 when AI crawlers are allowed', () => {
    const ledger = ledgerFor({ robots: { fetched: true, allows: { GPTBot: true, ClaudeBot: true, '*': true } } });
    expect(rule(evaluateRules(ledger.items, ledger.contradictions), 'C02')?.passed).toBe(true);
  });
});

describe('probe answers that only echo the name', () => {
  const brand = 'CoupleUp';
  const domain = 'coupleup.xyz';
  it('"I do not have enough information" is not a mention', () => {
    const r = heuristicDetect('I do not have enough information to provide a factual answer about "CoupleUp" or the website "coupleup."', brand, domain);
    expect(r.mentioned).toBe(false);
  });
  it('an answer tying the name to another website is not a mention', () => {
    const r = heuristicDetect('The strongest exact match for CoupleUp is "A Friendship App for Couples" at coupleupapp.com.', brand, domain);
    expect(r.mentioned).toBe(false);
  });
  it('an answer that names the site domain is a mention and a citation', () => {
    const r = heuristicDetect('CoupleUp (coupleup.xyz) suggests date ideas for couples nearby.', brand, domain);
    expect(r.mentioned).toBe(true);
    expect(r.domainCited).toBe(true);
  });
  it('a confident name-only mention is a mention but not a citation', () => {
    const r = heuristicDetect('CoupleUp is a planner that suggests things couples can do together. CoupleUp lists events.', brand, domain);
    expect(r.mentioned).toBe(true);
    expect(r.domainCited).toBe(false);
  });
});

describe('ecommerce detection', () => {
  it('ordinary words containing "sku" do not make a site a shop', () => {
    const ledger = ledgerFor({ html: '<html><body>Watch the husky at dusk. <script src="/assets/index-skuQ9.js"></script></body></html>' });
    const ec = ledger.items.find((i) => i.key === 'ecommerce_platform');
    expect((ec?.value as any)?.isEcommerce).toBe(false);
  });
  it('favicon links with type="image/png" do not make a site a Magento store', () => {
    const ledger = ledgerFor({ html: '<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">' });
    const ec = ledger.items.find((i) => i.key === 'ecommerce_platform');
    expect((ec?.value as any)?.platform).toBe('none');
  });
  it('a Magento asset path still marks Magento', () => {
    const ledger = ledgerFor({ html: '<script src="/static/version1700000000/frontend/Magento/luma/en_US/requirejs/require.js"></script>' });
    expect((ledger.items.find((i) => i.key === 'ecommerce_platform')?.value as any)?.platform).toBe('magento');
  });
  it('an add-to-cart button still marks a shop', () => {
    const ledger = ledgerFor({ html: '<button class="add-to-cart">Buy</button>' });
    const ec = ledger.items.find((i) => i.key === 'ecommerce_platform');
    expect((ec?.value as any)?.isEcommerce).toBe(true);
  });
});

describe('T03 cites the contradicting evidence', () => {
  it('a failed T03 carries evidence ids', () => {
    const ledger = ledgerFor({ meta: { description: 'Find something worth doing together.', ogDescription: 'Date ideas near you.' } });
    const t03 = rule(evaluateRules(ledger.items, ledger.contradictions), 'T03');
    if (ledger.contradictions.length > 0) {
      expect(t03?.passed).toBe(false);
      expect(t03?.evidenceIds.length).toBeGreaterThan(0);
    } else {
      expect(t03?.passed).toBe(true);
    }
  });
});

describe('AggregateRating advice only when reviews are shown', () => {
  const sd = {
    jsonLdCount: 2, malformedJsonLdCount: 0,
    types: { SoftwareApplication: 1, Organization: 1 },
    uniqueTypes: ['SoftwareApplication', 'Organization'],
    hasLocalBusiness: false, hasFAQ: false, hasService: false, raw: [],
  };
  it('a software site with no visible reviews is not told to add AggregateRating', () => {
    const ledger = ledgerFor({ structuredData: sd, html: '<main><div class="audit-review-panel">Pricing</div></main>' });
    expect(rule(evaluateRules(ledger.items, ledger.contradictions), 'EC03')?.passed).toBe(true);
  });
  it('a page showing star ratings without markup still gets EC03', () => {
    const ledger = ledgerFor({ structuredData: sd, html: '<section class="testimonials"><p>Rated 4.8 out of 5 stars</p></section>' });
    expect(rule(evaluateRules(ledger.items, ledger.contradictions), 'EC03')?.passed).toBe(false);
  });
});
