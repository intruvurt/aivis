/**
 * Citation query generation fallbacks and grounding (15 Dec 2026).
 */
import { describe, expect, it } from 'vitest';
import { buildCitationFallbackQueries } from '../services/systemGeneratedQueries.js';
import { extractMainContentText, extractTopicPhrases } from '../services/entityProfile.js';
import { isUnmeasuredResult } from '../services/interpretationDriftService.js';

describe('citation fallback queries', () => {
  it('with no evidenced topic, asks brand-level questions only and never invents "solution"', () => {
    const out = buildCitationFallbackQueries('Shopify', [], 20).map((q) => q.query);
    expect(out.length).toBeGreaterThan(3);
    expect(out.join(' ')).not.toMatch(/\bsolution\b/i);
    expect(out.every((q) => q.includes('Shopify'))).toBe(true);
    expect(new Set(out).size).toBe(out.length);
  });

  it('with topics, uses them in category questions', () => {
    const out = buildCitationFallbackQueries('GitHub', ['code hosting', 'code review'], 30).map((q) => q.query);
    expect(out.some((q) => q.includes('code hosting'))).toBe(true);
    expect(out.join(' ')).not.toMatch(/\bsolution\b/i);
  });
});

describe('entity profile page text', () => {
  const html = `<html><body>
    <header><nav>Products Platform Sign in Pricing Changelog Changelog</nav></header>
    <div class="flash">You signed in with another tab or window. Reload to refresh your session.</div>
    <main><h1>About us</h1><p>We build code hosting and code review tools. Code hosting for teams,
    code review for every pull request, and code hosting that scales. ${'Our code review workflow helps teams ship. '.repeat(5)}</p></main>
    <footer>Terms Privacy Status Docs Contact</footer></body></html>`;

  it('keeps main content and drops navigation, footer and session notices', () => {
    const text = extractMainContentText(html);
    expect(text).toContain('code hosting');
    expect(text).not.toMatch(/another tab|Reload to refresh|Changelog|Terms Privacy/);
  });

  it('decodes numeric entities so apostrophes do not become topic words', () => {
    expect(extractMainContentText('<p>Let&#x27;s build &amp; ship</p>')).toBe("Let's build & ship");
  });

  it('ranks real topics, not site chrome', () => {
    const topics = extractTopicPhrases(extractMainContentText(html));
    expect(topics).toContain('code hosting');
    expect(topics.join(' ')).not.toMatch(/tab window|window reload/);
  });
});

describe('interpretation drift', () => {
  it('treats an audit whose AI probes all failed as unmeasured', () => {
    expect(isUnmeasuredResult({ answer_presence: { measurement_status: 'not_measured' } })).toBe(true);
    expect(isUnmeasuredResult({ audit_lifecycle: { status: 'unavailable' } })).toBe(true);
    expect(isUnmeasuredResult({ answer_presence: { measurement_status: 'measured' }, audit_lifecycle: { status: 'ready' } })).toBe(false);
  });
});
