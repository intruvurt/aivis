/**
 * Unit tests for query validation logic.
 *
 * Covers:
 *   - rejectReason() in queryIntelligenceSynthesis (synthesis validator)
 *   - validateAndRankQueries() in answerPresenceService (template validator)
 *   - thin-vocab guard (pages with < 20 unique body tokens)
 *   - short brand-token guard (brands with 3-char tokens)
 *   - direct-query preservation in corpus synthesis
 */

import { describe, expect, it } from 'vitest';
import { rejectReason } from '../services/queryIntelligenceSynthesis.js';
import { validateAndRankQueries, generateQueries, extractIdentity, buildCanonicalName, applyDisambiguationGuard } from '../services/answerPresenceService.js';
import type { SynthesisIdentity } from '../services/queryIntelligenceSynthesis.js';

// ─── Shared fixtures ──────────────────────────────────────────────────────────

const baseIdentity: SynthesisIdentity = {
  primaryEntity: 'Acme',
  aliases: [],
  domain: 'acme.com',
  schemaTypes: [],
  h1Texts: [],
  repeatedPhrases: [],
  businessCategory: 'software',
};

const richBodyText = `
  backlink analysis tool for seo professionals. check domain rating, referring domains,
  link profile, anchor text distribution. keyword research, site audit, technical seo,
  core web vitals, rank tracking, competitor analysis, content gap analysis, ahrefs rank.
  monitor backlinks, find broken links, disavow spam. seo software suite for agencies.
`.repeat(4); // ~60 unique non-stopword tokens after dedup

// ─── rejectReason tests ───────────────────────────────────────────────────────

describe('rejectReason', () => {
  const seen = () => new Set<string>();

  it('rejects queries that are too short (< 4 words)', () => {
    expect(rejectReason('best seo tool', baseIdentity, seen())).toBe('too_short');
  });

  it('rejects queries that are too long (> 16 words)', () => {
    // 17 words — strictly over the 16-word limit
    const long = 'how do i find the best backlink analysis tool for my small business website in the year 2026';
    expect(rejectReason(long, baseIdentity, seen())).toBe('too_long');
  });

  it('rejects queries containing a URL', () => {
    expect(rejectReason('learn more at https://acme.com about seo tools', baseIdentity, seen())).toBe('contains_url');
  });

  it('rejects queries containing the audited domain', () => {
    expect(rejectReason('check out acme.com for backlink reports', baseIdentity, seen())).toBe('contains_url');
  });

  it('rejects template stems: "what is ..."', () => {
    expect(rejectReason('what is acme and how does it work', baseIdentity, seen())).toBe('template_stem');
  });

  it('rejects template stems: "tell me about ..."', () => {
    expect(rejectReason('tell me about this seo platform features', baseIdentity, seen())).toBe('template_stem');
  });

  it('rejects marketing slogans (≥ 2 matching patterns)', () => {
    const slogan = 'get started to supercharge your business growth results today online';
    expect(rejectReason(slogan, baseIdentity, seen())).toBe('marketing_slogan');
  });

  it('accepts queries with only one marketing pattern hit', () => {
    const q = 'how to get started with backlink analysis for agencies';
    expect(rejectReason(q, baseIdentity, seen())).toBeNull();
  });

  it('rejects brand in category slot (3-char brand "Moz")', () => {
    const mozIdentity: SynthesisIdentity = { ...baseIdentity, primaryEntity: 'Moz' };
    expect(rejectReason('best moz backlink tools for seo teams', mozIdentity, seen())).toBe('brand_in_category_slot');
  });

  it('rejects brand in category slot (4-char brand "Wiza")', () => {
    const wizaIdentity: SynthesisIdentity = { ...baseIdentity, primaryEntity: 'Wiza' };
    expect(rejectReason('top wiza sales outreach platforms list', wizaIdentity, seen())).toBe('brand_in_category_slot');
  });

  it('allows brand in non-category context', () => {
    expect(rejectReason('acme pricing plans and annual subscription cost', baseIdentity, seen())).toBeNull();
  });

  it('rejects duplicate stems (first 5 tokens match)', () => {
    const set = seen();
    expect(rejectReason('best backlink analysis tool for small agencies', baseIdentity, set)).toBeNull();
    expect(rejectReason('best backlink analysis tool for enterprise teams', baseIdentity, set)).toBe('duplicate_stem');
  });

  it('accepts a valid, specific long-tail query', () => {
    const q = 'how to find broken backlinks on competitor sites using free tools';
    expect(rejectReason(q, baseIdentity, seen())).toBeNull();
  });
});

// ─── validateAndRankQueries tests ────────────────────────────────────────────

describe('validateAndRankQueries', () => {
  const makeCandidates = (overrides: Array<Partial<{ text: string; intent: string; rationale: string }>> = []) =>
    [
      { text: 'what is acme', intent: 'direct', rationale: 'identity' },
      { text: 'best backlink analysis tools for seo professionals', intent: 'intent', rationale: 'discovery' },
      { text: 'acme vs ahrefs backlink tool comparison review', intent: 'comparative', rationale: 'comparison' },
      { text: 'how to improve domain rating using backlink tools', intent: 'intent', rationale: 'problem' },
      { text: 'acme pricing plans and cost review', intent: 'longtail', rationale: 'evaluation' },
      ...overrides.map((o) => ({
        text: 'default query text here for test',
        intent: 'longtail',
        rationale: 'test',
        ...o,
      })),
    ];

  it('passes valid queries through on a rich-body page', () => {
    const result = validateAndRankQueries(makeCandidates(), ['backlink analysis tool'], richBodyText, []);
    expect(result.length).toBeGreaterThanOrEqual(3);
    // All returned queries must be strings of reasonable length
    for (const q of result) {
      expect(typeof q.text).toBe('string');
      expect(q.text.length).toBeGreaterThan(3);
    }
  });

  it('rejects marketing slogans even on rich pages', () => {
    const candidates = [
      ...makeCandidates(),
      { text: 'supercharge your business growth and boost revenue results', intent: 'intent', rationale: 'slogan' },
    ];
    const result = validateAndRankQueries(candidates, ['backlink analysis tool'], richBodyText, []);
    const texts = result.map((q) => q.text);
    expect(texts).not.toContain('supercharge your business growth and boost revenue results');
  });

  it('preserves a direct-intent query even when scoring would drop it', () => {
    // Candidates where only "direct" intent exists alongside bad ones
    const candidates = [
      { text: 'acme official site', intent: 'direct', rationale: 'official_verification' },
      { text: 'supercharge your team growth revenue boost results scale', intent: 'intent', rationale: 'slogan' },
    ];
    const result = validateAndRankQueries(candidates, [], '', candidates.slice(0, 1));
    expect(result.some((q) => q.intent === 'direct')).toBe(true);
  });

  it('thin-vocab guard: does not reject all queries when body text is empty', () => {
    const candidates = makeCandidates();
    // Empty body = topicVocab.size will be < 20 → thin-vocab path
    const result = validateAndRankQueries(candidates, [], '', candidates.slice(0, 1));
    // Should survive since none are marketing slogans
    expect(result.length).toBeGreaterThanOrEqual(candidates.length - 1);
  });

  it('thin-vocab guard: still rejects marketing slogans', () => {
    const candidates = [
      { text: 'supercharge your business growth boost revenue results today', intent: 'intent', rationale: 'slogan' },
      { text: 'best backlink analysis tools for new websites', intent: 'intent', rationale: 'ok' },
    ];
    const result = validateAndRankQueries(candidates, [], '', candidates.slice(1));
    const texts = result.map((q) => q.text);
    expect(texts).not.toContain('supercharge your business growth boost revenue results today');
    expect(texts).toContain('best backlink analysis tools for new websites');
  });

  it('falls back to fallbackQueries when every candidate is a marketing slogan', () => {
    const slogans = [
      { text: 'supercharge your business growth boost revenue results', intent: 'intent', rationale: 's1' },
      { text: 'get started to empower your team streamline your workflow today', intent: 'intent', rationale: 's2' },
    ];
    const fallback = [{ text: 'acme reviews', intent: 'direct', rationale: 'fallback' }];
    const result = validateAndRankQueries(slogans, [], richBodyText, fallback);
    expect(result).toEqual(fallback);
  });
});

// ─── generateQueries + extractIdentity thin-page integration ─────────────────

describe('generateQueries on a thin page', () => {
  const thinHtml = `<!doctype html><html><head><title>Acme</title></head><body><h1>Acme</h1></body></html>`;

  it('produces at least one direct query even with minimal body text', () => {
    const identity = extractIdentity(thinHtml, 'acme.com');
    const canonicalName = buildCanonicalName(identity);
    const context = applyDisambiguationGuard(identity, canonicalName);
    const queries = generateQueries(context, '');
    expect(queries.some((q) => q.intent === 'direct')).toBe(true);
  });

  it('produces at least 2 queries on a thin page', () => {
    const identity = extractIdentity(thinHtml, 'acme.com');
    const canonicalName = buildCanonicalName(identity);
    const context = applyDisambiguationGuard(identity, canonicalName);
    const queries = generateQueries(context, '');
    expect(queries.length).toBeGreaterThanOrEqual(2);
  });
});
