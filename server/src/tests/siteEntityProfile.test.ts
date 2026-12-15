import { describe, expect, it, vi } from 'vitest';
import {
  buildSiteEntityProfile,
  capWords,
  countWords,
  extractFacts,
  findCandidateUrls,
  INSUFFICIENT_EVIDENCE,
  isSameSite,
  decodeHtmlEntities,
} from '../services/siteEntityProfile.js';

const longText = (s: string) => `${s} `.repeat(30);

function scrape(overrides: Record<string, unknown> = {}): any {
  return {
    url: 'https://acme.example.com/',
    data: {
      title: 'Acme Widgets: Industrial widgets for factories',
      meta: { description: 'Acme makes durable industrial widgets for factories across Europe.' },
      headings: { h1: ['Industrial widgets that last'], h2: [] },
      body: 'Acme designs and manufactures industrial widgets. Trusted by 400 factories.',
      links: {
        internal: 3,
        external: 0,
        internalAnchors: [
          { href: '/company/about', text: 'About', context: 'nav' },
          { href: '/legal/privacy', text: 'Privacy', context: 'footer' },
          { href: '/legal/terms', text: 'Terms', context: 'footer' },
        ],
      },
      structuredData: {
        jsonLdCount: 1, malformedJsonLdCount: 0, types: {}, uniqueTypes: ['Organization'], hasLocalBusiness: false, hasFAQ: false, hasService: false,
        raw: [{ '@type': 'Organization', name: 'Acme Widgets', sameAs: ['https://www.linkedin.com/company/acme'], address: { addressLocality: 'Berlin', addressCountry: 'DE' } }],
      },
      ...overrides,
    },
  };
}

const pages: Record<string, string> = {
  'https://acme.example.com/company/about': `<html><title>About Acme</title><body><p>${longText('Acme was founded by engineers in Berlin to build widgets.')}</p></body></html>`,
  'https://acme.example.com/legal/privacy': `<html><body><p>${longText('Acme Widgets GmbH processes personal data. Last updated: March 3, 2026.')}</p></body></html>`,
  'https://acme.example.com/legal/terms': `<html><body><p>${longText('These terms are governed by the laws of Germany and Acme Widgets GmbH.')}</p></body></html>`,
};

const fetcher = vi.fn(async (url: string) => {
  const html = pages[url];
  return { ok: Boolean(html), status: html ? 200 : 404, html: html || '', finalUrl: url };
});

describe('site entity profile', () => {
  it('collects About and legal pages, extracts facts, and cites evidence IDs', async () => {
    const summarize = vi.fn(async (prompt: string) => {
      expect(prompt).toContain('Acme was founded by engineers');
      expect(prompt).toContain('Acme Widgets GmbH');
      return 'Acme Widgets is a Berlin-based maker of industrial widgets for factories, operated by Acme Widgets GmbH under German law. An AI assistant would likely categorise it as an industrial B2B manufacturer with a clear identity.';
    });
    const p = await buildSiteEntityProfile('run-1', scrape(), { fetcher, summarize });

    expect(p.method).toBe('llm_grounded');
    expect(p.sources.map((s) => s.kind).sort()).toEqual(['about', 'homepage', 'privacy', 'structured_data', 'terms']);
    for (const s of p.sources) expect(s.evidence_id).toMatch(/^EV-[0-9a-f]{12}$/);
    expect(p.facts.name).toBe('Acme Widgets');
    expect(p.facts.legal_name).toBe('Acme Widgets GmbH');
    expect(p.facts.jurisdiction).toBe('Germany');
    expect(p.facts.location).toBe('Berlin, DE');
    expect(p.facts.legal_last_updated).toBe('March 3, 2026');
    expect(p.missing).toEqual([]);
    expect(p.word_count).toBeLessThanOrEqual(200);
  });

  it('falls back to a deterministic, fact-based summary when the model fails', async () => {
    const p = await buildSiteEntityProfile('run-2', scrape(), {
      fetcher,
      summarize: async () => { throw new Error('timeout'); },
    });
    expect(p.method).toBe('deterministic');
    expect(p.summary).toContain('Acme Widgets GmbH');
    expect(p.summary).toContain('About page says');
    expect(countWords(p.summary)).toBeLessThanOrEqual(200);
  });

  it('reports missing pages and never invents a legal entity', async () => {
    const none = vi.fn(async (url: string) => ({ ok: false, status: 404, html: '', finalUrl: url }));
    const p = await buildSiteEntityProfile('run-3', scrape({ structuredData: undefined, links: { internal: 0, external: 0 } }), {
      fetcher: none,
      summarize: async () => { throw new Error('down'); },
    });
    expect(p.missing).toEqual(['about', 'privacy', 'terms']);
    expect(p.facts.legal_name).toBeUndefined();
    expect(p.summary).toMatch(/No about, privacy, terms page could be collected/);
  });

  it('returns "Insufficient validated evidence collected." when nothing was scraped', async () => {
    const p = await buildSiteEntityProfile('run-4', { url: 'https://empty.example.com/', data: {} } as any, {
      fetcher: vi.fn(async (url: string) => ({ ok: false, status: 404, html: '', finalUrl: url })),
      summarize: vi.fn(),
    });
    expect(p.method).toBe('insufficient_evidence');
    expect(p.summary).toBe(INSUFFICIENT_EVIDENCE);
  });

  it('ignores redirects to the homepage or another host', async () => {
    const redirecting = vi.fn(async (url: string) => ({ ok: true, status: 200, html: `<p>${longText('home page text')}</p>`, finalUrl: url.includes('privacy') ? 'https://evil.example.net/x' : 'https://acme.example.com/' }));
    const p = await buildSiteEntityProfile('run-5', scrape(), { fetcher: redirecting, summarize: async () => { throw new Error('x'); } });
    expect(p.sources.some((s) => ['about', 'privacy', 'terms'].includes(s.kind))).toBe(false);
  });

  it('keeps pages reached through an apex to www redirect (nike.com -> www.nike.com)', async () => {
    const wwwFetcher = vi.fn(async (url: string) => {
      const html = pages[url];
      return { ok: Boolean(html), status: html ? 200 : 404, html: html || '', finalUrl: url.replace('https://acme.example.com', 'https://www.acme.example.com') };
    });
    const summarize = vi.fn(async (prompt: string) => {
      expect(prompt).toContain('not collected by the crawler');
      return 'Acme Widgets is a Berlin-based maker of industrial widgets.';
    });
    const p = await buildSiteEntityProfile('run-6', scrape(), { fetcher: wwwFetcher, summarize });
    expect(p.sources.map((s) => s.kind)).toEqual(expect.arrayContaining(['about', 'privacy', 'terms']));
    expect(p.missing).toEqual([]);
  });

  it('accepts www links on an apex site as same-site candidates', () => {
    const s = scrape();
    s.data.links.internalAnchors = [{ href: 'https://www.acme.example.com/help/privacy-policy', text: 'Privacy', context: 'footer' }];
    expect(findCandidateUrls(s, 'privacy')[0]).toBe('https://www.acme.example.com/help/privacy-policy');
  });

  it('treats subdomains of the audited site as the same site, but not lookalikes', () => {
    const base = new URL('https://nike.com/');
    expect(isSameSite(new URL('https://about.nike.com/'), base)).toBe(true);
    expect(isSameSite(new URL('https://agreementservice.svs.nike.com/us/en_us/rest/agreement'), base)).toBe(true);
    expect(isSameSite(new URL('https://www.nike.com/help'), base)).toBe(true);
    expect(isSameSite(new URL('https://evilnike.com/'), base)).toBe(false);
    expect(isSameSite(new URL('https://nike.com.evil.net/'), base)).toBe(false);
  });

  it('finds footer About and legal links past the first 50 links (older cached scrapes: from raw HTML)', () => {
    const s = scrape();
    s.url = 'https://nike.com/';
    s.data.links.internalAnchors = Array.from({ length: 50 }, (_, i) => ({ href: `/w/item-${i}`, text: `Item ${i}`, context: 'content' }));
    s.data.html = `<footer><a href="https://about.nike.com/">About Nike</a> <a href="https://agreementservice.svs.nike.com/us/en_us/rest/agreement?agreementType=privacyPolicy">Privacy Policy</a></footer>`;
    expect(findCandidateUrls(s, 'about')[0]).toBe('https://about.nike.com/');
    expect(findCandidateUrls(s, 'privacy')[0]).toContain('agreementservice.svs.nike.com');
  });

  it('keeps an About page that lives on its own subdomain root', async () => {
    const s = scrape();
    s.url = 'https://nike.com/';
    s.data.links.internalAnchors = [{ href: 'https://about.nike.com/', text: 'About Nike', context: 'footer' }];
    const f = vi.fn(async (url: string) => ({ ok: url === 'https://about.nike.com/', status: 200, html: `<p>${longText('Nike, Inc. designs and markets athletic footwear and apparel.')}</p>`, finalUrl: url }));
    const p = await buildSiteEntityProfile('run-7', s, { fetcher: f, summarize: async () => 'Nike designs athletic footwear.' });
    expect(p.sources.find((x) => x.kind === 'about')?.url).toBe('https://about.nike.com/');
  });

  it('does not take magazine articles or product lines as About/Terms pages', () => {
    const s = scrape();
    s.url = 'https://nike.com/';
    s.data.links.internalAnchors = [
      { href: 'https://about.nike.com/en/magazine/how-nike-made-tuned-air', text: 'How Nike Made Tuned Air', context: 'content' },
      { href: '/acg', text: 'All Conditions Gear', context: 'nav' },
      { href: 'https://about.nike.com/en', text: 'About Nike', context: 'footer' },
      { href: '/legal/terms-of-use', text: 'Terms of Use', context: 'footer' },
    ];
    s.data.links.identityAnchors = [];
    const about = findCandidateUrls(s, 'about');
    const terms = findCandidateUrls(s, 'terms');
    expect(about[0]).toBe('https://about.nike.com/en');
    expect(about.some((u) => u.includes('magazine'))).toBe(false);
    expect(terms[0]).toBe('https://nike.com/legal/terms-of-use');
    expect(terms.some((u) => u.endsWith('/acg'))).toBe(false);
  });

  it('decodes &amp; in hrefs and prefers the site terms over promotion terms', () => {
    expect(decodeHtmlEntities('https://a.example.com/x?a=1&amp;amp;b=2&#38;c=3')).toBe('https://a.example.com/x?a=1&b=2&c=3');
    const s = scrape();
    s.url = 'https://nike.com/';
    s.data.links.internalAnchors = [
      { href: 'https://www.nike.com/help/a/birthday-promo-terms', text: 'Birthday Promo Terms', context: 'content' },
      { href: 'https://agreementservice.svs.nike.com/rest/agreement?agreementType=termsOfUse&amp;amp;uxId=com.nike', text: 'Terms of Use', context: 'footer' },
    ];
    s.data.links.identityAnchors = [];
    const terms = findCandidateUrls(s, 'terms');
    expect(terms[0]).toBe('https://agreementservice.svs.nike.com/rest/agreement?agreementType=termsOfUse&uxId=com.nike');
    expect(terms.indexOf('https://www.nike.com/help/a/birthday-promo-terms')).toBeGreaterThan(0);
  });

  it('finds candidate URLs from on-page links first, same origin only', () => {
    const s = scrape();
    s.data.links.internalAnchors.push({ href: 'https://other.example.org/privacy', text: 'Privacy', context: 'footer' });
    const urls = findCandidateUrls(s, 'privacy');
    expect(urls[0]).toBe('https://acme.example.com/legal/privacy');
    expect(urls.every((u) => u.startsWith('https://acme.example.com/'))).toBe(true);
  });

  it('caps text at 200 words', () => {
    const t = Array.from({ length: 260 }, (_, i) => `w${i}`).join(' ');
    expect(countWords(capWords(t))).toBeLessThanOrEqual(200);
  });

  it('extracts nothing from empty legal text', () => {
    expect(extractFacts(scrape({ structuredData: undefined }), [])).toEqual({ same_as: [] });
  });
});

describe('entity profile assessment (model view vs code/schema)', () => {
  const summary = 'Acme Widgets is a Berlin-based maker of industrial widgets for factories, operated by Acme Widgets GmbH under German law. It is trusted by 400 factories.';

  it('keeps only exact quotes and real check ids; adds code-only gaps', async () => {
    const assess = vi.fn(async (prompt: string) => {
      expect(prompt).toContain('CHECKS:');
      return JSON.stringify({
        points: [
          { profile_quote: 'operated by Acme Widgets GmbH under German law', check_ids: ['legal_entity'], relation: 'supported' },
          { profile_quote: 'It is trusted by 400 factories.', check_ids: [], relation: 'page_text_only' },
          { profile_quote: 'Acme is the market leader in Europe', check_ids: ['schema_org'], relation: 'supported' }, // not in profile
          { profile_quote: 'Berlin-based maker of industrial widgets', check_ids: ['made_up_check'], relation: 'supported' }, // unknown check
        ],
      });
    });
    const p = await buildSiteEntityProfile('run-a1', scrape(), { fetcher, summarize: async () => summary, assess });
    const a = p.assessment!;
    expect(a.method).toBe('model_mapped');
    const quotes = a.points.filter((x) => x.profile_quote).map((x) => x.profile_quote);
    expect(quotes).toEqual(['operated by Acme Widgets GmbH under German law', 'It is trusted by 400 factories.']);
    expect(a.points.find((x) => x.relation === 'supported')!.evidence_ids.length).toBeGreaterThan(0);
    // No meta-desc problem in fixture, but the schema has no description -> code-only gap
    expect(a.points.some((x) => x.relation === 'code_only' && x.check_ids[0] === 'schema_description')).toBe(true);
    expect(a.headline).toMatch(/1 backed by code\/schema, 0 contradicted, 1 resting on page text only/);
  });

  it('falls back to code checks only when the mapper fails or invents everything', async () => {
    const p = await buildSiteEntityProfile('run-a2', scrape({ structuredData: undefined }), {
      fetcher,
      summarize: async () => summary,
      assess: async () => '{"points":[{"profile_quote":"totally invented claim here","check_ids":["h1"],"relation":"supported"}]}',
    });
    expect(p.assessment!.method).toBe('code_only');
    expect(p.assessment!.points.every((x) => x.relation === 'code_only')).toBe(true);
    expect(p.assessment!.checks.find((c) => c.id === 'schema_org')!.status).toBe('fail');
  });

  it('builds code checks without a model call when tests inject summarize only', async () => {
    const p = await buildSiteEntityProfile('run-a3', scrape(), { fetcher, summarize: async () => summary });
    expect(p.assessment!.method).toBe('code_only');
    expect(p.assessment!.checks.map((c) => c.id)).toContain('legal_entity');
  });
});
