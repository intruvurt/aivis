import { describe, expect, it } from 'vitest';
import {
  applyDisambiguationGuard,
  buildCanonicalName,
  extractIdentity,
  generateQueries,
  normalizeEntityName,
  stripBrandDomainArtifacts,
} from '../services/answerPresenceService.js';

// appscout.co public report, 17 Dec 2026: brand "App Scout" was probed as
// "Scout", and every domain/operator query was mangled to "appscout. co".
describe('answer presence query accuracy (appscout.co)', () => {
  it('keeps capitalised brand words that look like TLDs', () => {
    expect(normalizeEntityName('App Scout', 'https://www.appscout.co/')).toBe('App Scout');
    expect(normalizeEntityName('AI Writer', 'aiwriter.io')).toBe('AI Writer');
    expect(normalizeEntityName('Nike com nike. com', 'nike.com')).toBe('Nike');
  });

  it('keeps domains, quotes and search operators intact', () => {
    const html =
      '<html><head><title>App Scout</title></head><body><p>Discover apps, websites, and software from across the internet.</p><h1>Bookstoria</h1></body></html>';
    const id = extractIdentity(html, 'www.appscout.co');
    const name = stripBrandDomainArtifacts(buildCanonicalName(id), 'www.appscout.co');
    const texts = generateQueries(applyDisambiguationGuard(id, name), 'Discover apps').map((q) => q.text);
    for (const t of texts) {
      expect(t).not.toMatch(/appscout\. co/);
      expect(t).not.toMatch(/^Scout\b/);
    }
    expect(texts).toContain('site:appscout.co');
  });
});
