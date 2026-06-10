import { describe, it, expect } from 'vitest';
import { runContentForensics } from '../services/contentForensics.js';
import type { ScrapeResult } from '../services/scraper.js';

function makeScrape(overrides: Partial<ScrapeResult['data']> = {}): ScrapeResult {
  const body = [
    'AiVIS Cite Ledger runs evidence-backed audits of citation readiness for any public website.',
    'Every scan produces replayable records with hashes, thresholds, and plain explanations.',
    'The platform tests real queries against AI systems and links each finding to evidence.',
    'Teams use the fix queue to route detected gaps into prioritized remediation work.',
    'Scores are deterministic, so identical input always produces an identical result.',
  ].join(' ');

  return {
    url: 'https://example.com/',
    data: {
      title: 'AiVIS Cite Ledger — Evidence-Backed AI Citation Audits',
      body,
      wordCount: body.split(/\s+/).length,
      meta: {
        description: 'Evidence-backed audits of AI citation readiness with replayable records and deterministic scores.',
        ogTitle: 'AiVIS Cite Ledger — Evidence-Backed AI Citation Audits',
      },
      headings: { h1: ['Evidence-Backed AI Citation Audits'], h2: [], h3: [] },
      ...overrides,
    },
  } as unknown as ScrapeResult;
}

describe('contentForensics', () => {
  it('is deterministic: identical input produces a byte-identical report', () => {
    const a = runContentForensics(makeScrape());
    const b = runContentForensics(makeScrape());
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });

  it('emits all six records with hashes and replay steps', () => {
    const report = runContentForensics(makeScrape());
    const ids = report.records.map((r) => r.id);
    expect(ids).toEqual([
      'depth-gauge', 'plain-read', 'promise-match', 'echo-lines', 'stuffing-gauge', 'title-thread',
    ]);
    for (const record of report.records) {
      expect(record.input_sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(record.replay.length).toBeGreaterThan(20);
      expect(record.explanation.length).toBeGreaterThan(20);
      expect(record.threshold.length).toBeGreaterThan(10);
    }
    expect(report.body_sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(report.summary.clear + report.summary.caution + report.summary.flag).toBe(6);
  });

  it('echo-lines flags verbatim repeated sentences', () => {
    const repeated = 'This exact sentence repeats itself across the page like template boilerplate would.';
    const body = `${repeated} Some unique connective writing sits in between the repeats. ${repeated} More distinct material here that reads naturally. ${repeated}`;
    const report = runContentForensics(makeScrape({ body, wordCount: body.split(/\s+/).length }));
    const echo = report.records.find((r) => r.id === 'echo-lines');
    expect(echo?.verdict).not.toBe('clear');
    expect(Number(echo?.measured.distinct_repeated_sentences)).toBeGreaterThanOrEqual(1);
    expect(echo?.excerpts?.[0]).toContain('×3');
  });

  it('promise-match flags a meta description the body never delivers', () => {
    const report = runContentForensics(
      makeScrape({
        meta: {
          description: 'Quantum blockchain synergy marketplace revolutionizing decentralized hovercraft logistics.',
          ogTitle: 'AiVIS Cite Ledger — Evidence-Backed AI Citation Audits',
        },
      })
    );
    const promise = report.records.find((r) => r.id === 'promise-match');
    expect(promise?.verdict).toBe('flag');
    expect(Number(promise?.measured.coverage_pct)).toBeLessThan(35);
  });

  it('title-thread flags when title, H1, and og:title tell different stories', () => {
    const report = runContentForensics(
      makeScrape({
        title: 'Cheap Flights and Hotel Deals Tonight',
        headings: { h1: ['Evidence-Backed AI Citation Audits'], h2: [], h3: [] },
      })
    );
    const thread = report.records.find((r) => r.id === 'title-thread');
    expect(thread?.verdict).toBe('flag');
  });

  it('handles an empty body without throwing', () => {
    const report = runContentForensics(makeScrape({ body: '', wordCount: 0 }));
    expect(report.records).toHaveLength(6);
    expect(report.records.find((r) => r.id === 'depth-gauge')?.verdict).toBe('flag');
  });
});
