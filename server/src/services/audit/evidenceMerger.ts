/**
 * evidenceMerger.ts
 *
 * Cross-reference evidence from multiple independent scrapers (Playwright + GeekFlare)
 * to eliminate false positives/negatives on critical structural signals.
 *
 * MERGE LOGIC (per evidence key):
 *   Both present  → 'present', confidence boosted (agreement)
 *   PW missing, GF present → 'partial', note "Playwright missed; GeekFlare found"
 *   PW present, GF missing → 'present', confidence slightly reduced (GF may have timed out)
 *   Both missing  → 'missing', confidence boosted (genuine confirmed absence)
 *
 * CRITICAL KEYS: require BOTH sources to agree "missing" before recording hard missing.
 * All others pass through as-is when only one source has them.
 *
 * This is display-only evidence quality improvement — it does NOT alter scoring weights
 * or the deterministic score formula. Only confidence and notes are adjusted.
 */

import * as cheerio from 'cheerio';
import type { EvidenceItem } from './evidenceLedger.js';
import type { GFMetaSignals } from '../geekflareService.js';

// Keys where a single-source "missing" is treated as "partial" pending cross-ref.
// These are the highest false-positive risk signals.
const CRITICAL_KEYS = new Set([
  'headings',
  'structured_data',
  'title',
  'meta_description',
  'canonical',
  'og_title',
  'og_description',
  'og_image',
  'word_count',
  'json_ld_completeness',
]);

export interface GFStructuralSignals {
  h1s: string[];
  h2s: string[];
  h3s: string[];
  jsonLdTypes: string[];
  jsonLdCount: number;
  title: string | null;
  metaDescription: string | null;
  canonical: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogImage: string | null;
  twitterCard: string | null;
  lang: string | null;
  wordCount: number;
  hasOrganizationSchema: boolean;
  hasFAQSchema: boolean;
}

/**
 * Parse raw HTML from GeekFlare's JS-rendered scrape into structural signals.
 * Operates on the returned HTML string (format: 'html-llm' or plain HTML).
 */
export function parseGFHTML(html: string): GFStructuralSignals {
  const $ = cheerio.load(html);

  // Headings
  const h1s: string[] = [];
  const h2s: string[] = [];
  const h3s: string[] = [];
  $('h1').each((_, el) => { const t = $(el).text().trim(); if (t) h1s.push(t); });
  $('h2').each((_, el) => { const t = $(el).text().trim(); if (t) h2s.push(t); });
  $('h3').each((_, el) => { const t = $(el).text().trim(); if (t) h3s.push(t); });

  // JSON-LD
  const jsonLdTypes: string[] = [];
  let jsonLdCount = 0;
  let hasOrganizationSchema = false;
  let hasFAQSchema = false;
  $('script[type="application/ld+json"]').each((_, el) => {
    try {
      const raw = JSON.parse($(el).html() ?? '');
      const items = Array.isArray(raw) ? raw : raw?.['@graph'] ?? [raw];
      for (const item of items) {
        const t = item?.['@type'];
        if (typeof t === 'string') {
          jsonLdTypes.push(t);
          if (/^(organization|localbusiness|corporation|nonprofit)/i.test(t)) hasOrganizationSchema = true;
          if (/^faqpage$/i.test(t)) hasFAQSchema = true;
        } else if (Array.isArray(t)) {
          jsonLdTypes.push(...t.map(String));
        }
        jsonLdCount++;
      }
    } catch {
      // malformed JSON-LD, count it but don't throw
      jsonLdCount++;
    }
  });

  // Meta / OG
  const title = $('title').first().text().trim() || null;
  const metaDescription = $('meta[name="description"]').attr('content')?.trim() || null;
  const canonical = $('link[rel="canonical"]').attr('href')?.trim() || null;
  const ogTitle = $('meta[property="og:title"]').attr('content')?.trim() || null;
  const ogDescription = $('meta[property="og:description"]').attr('content')?.trim() || null;
  const ogImage = $('meta[property="og:image"]').attr('content')?.trim() || null;
  const twitterCard = $('meta[name="twitter:card"]').attr('content')?.trim() || null;
  const lang = $('html').attr('lang')?.trim() || null;

  // Word count from body text
  const bodyText = $('body').text().replace(/\s+/g, ' ').trim();
  const wordCount = bodyText ? bodyText.split(' ').filter(Boolean).length : 0;

  return {
    h1s, h2s, h3s,
    jsonLdTypes, jsonLdCount,
    title, metaDescription, canonical,
    ogTitle, ogDescription, ogImage,
    twitterCard, lang,
    wordCount,
    hasOrganizationSchema,
    hasFAQSchema,
  };
}

/**
 * Build a lightweight evidence map from GeekFlare structural signals.
 * Optionally enriched with GFMetaSignals from metaScrape (more reliable for meta/OG).
 * Keys match the evidence keys used in evidenceLedger.ts so they can be
 * cross-referenced 1:1.
 */
export function gfSignalsToEvidenceMap(
  gf: GFStructuralSignals,
  meta?: GFMetaSignals | null,
): Map<string, { status: 'present' | 'absent'; value: unknown }> {
  const m = new Map<string, { status: 'present' | 'absent'; value: unknown }>();

  const set = (key: string, present: boolean, value: unknown) =>
    m.set(key, { status: present ? 'present' : 'absent', value });

  // Structural signals from HTML parse
  set('headings', gf.h1s.length > 0, { h1: gf.h1s, h2: gf.h2s, h3: gf.h3s });
  set('structured_data', gf.jsonLdCount > 0, { count: gf.jsonLdCount, types: gf.jsonLdTypes });
  set('word_count', gf.wordCount >= 50, gf.wordCount);
  set('json_ld_completeness', gf.jsonLdCount > 0, {
    hasOrganization: gf.hasOrganizationSchema,
    hasFAQ: gf.hasFAQSchema,
    types: gf.jsonLdTypes,
  });

  // Meta signals: prefer metaScrape (dedicated API) over HTML parse when available
  const title = meta?.title ?? gf.title;
  const metaDescription = meta?.description ?? gf.metaDescription;
  const canonical = meta?.canonical ?? gf.canonical;
  const ogTitle = meta?.ogTitle ?? gf.ogTitle;
  const ogDescription = meta?.ogDescription ?? gf.ogDescription;
  const ogImage = meta?.ogImage ?? gf.ogImage;
  const twitterCard = meta?.twitterCard ?? gf.twitterCard;
  const lang = meta?.lang ?? gf.lang;

  set('title', !!title, title);
  set('meta_description', !!metaDescription, metaDescription);
  set('canonical', !!canonical, canonical);
  set('og_title', !!ogTitle, ogTitle);
  set('og_description', !!ogDescription, ogDescription);
  set('og_image', !!ogImage, ogImage);
  set('twitter_card', !!twitterCard, twitterCard);
  set('lang', !!lang, lang);

  return m;
}

type EvidenceStatus = 'present' | 'absent' | 'partial' | 'error';

/**
 * Merge Playwright evidence items against GeekFlare signals.
 * Returns a new array with updated confidence/status/notes for critical keys.
 * Non-critical keys are returned unchanged.
 */
export function mergeEvidenceWithGF(
  pwItems: EvidenceItem[],
  gfSignals: GFStructuralSignals,
  gfMeta?: GFMetaSignals | null,
): EvidenceItem[] {
  const gfMap = gfSignalsToEvidenceMap(gfSignals, gfMeta);

  return pwItems.map((item): EvidenceItem => {
    const gf = gfMap.get(item.key);

    // Only merge keys we have a GF signal for
    if (!gf) return item;

    const pwPresent = item.status === 'present' || item.status === 'partial';
    const gfPresent = gf.status === 'present';

    // Both agree
    if (pwPresent && gfPresent) {
      return {
        ...item,
        confidence: Math.min(0.99, item.confidence * 1.12),
        notes: [...item.notes, '✓ Confirmed by independent GeekFlare render.'],
        source: item.source ? `${item.source}+geekflare` : 'playwright+geekflare',
      };
    }

    // Playwright says missing, GeekFlare found it → false positive caught
    if (!pwPresent && gfPresent && CRITICAL_KEYS.has(item.key)) {
      return {
        ...item,
        status: 'partial' as EvidenceStatus,
        confidence: 0.65,
        notes: [
          ...item.notes,
          `⚠ Playwright did not detect this signal, but GeekFlare's independent render found it. Marked partial — may be JS-deferred content. Manual review recommended.`,
          `GeekFlare found: ${JSON.stringify(gf.value).slice(0, 120)}`,
        ],
        source: 'playwright+geekflare:dispute',
      };
    }

    // Playwright found it, GeekFlare missed it → keep present, slight confidence reduction
    if (pwPresent && !gfPresent) {
      return {
        ...item,
        confidence: Math.max(0.6, item.confidence * 0.88),
        notes: [
          ...item.notes,
          `ℹ GeekFlare render did not detect this signal (may be timing/render difference). Playwright result retained.`,
        ],
        source: item.source ? `${item.source}+geekflare:unconfirmed` : 'playwright:unconfirmed',
      };
    }

    // Both missing → high confidence true negative (what we wanted)
    if (!pwPresent && !gfPresent && CRITICAL_KEYS.has(item.key)) {
      return {
        ...item,
        confidence: Math.min(0.99, item.confidence * 1.15),
        notes: [
          ...item.notes,
          '✓ Confirmed absent by both Playwright and GeekFlare renders. High-confidence missing signal.',
        ],
        source: 'playwright+geekflare:confirmed-absent',
      };
    }

    return item;
  });
}

/**
 * Inject supplemental evidence items from GF that Playwright didn't produce at all.
 * Currently: if Playwright produced 0 headings items but GF found H1s — add a partial item.
 * Keeps the ledger complete even when Playwright has a total extraction failure.
 */
export function injectGFOnlyItems(
  pwItems: EvidenceItem[],
  gfSignals: GFStructuralSignals,
  auditRunId: string,
): EvidenceItem[] {
  const pwKeys = new Set(pwItems.map((i) => i.key));
  const extra: EvidenceItem[] = [];

  if (!pwKeys.has('headings') && (gfSignals.h1s.length > 0 || gfSignals.h2s.length > 0)) {
    extra.push({
      evidence_id: `EV-gf-headings-${auditRunId.slice(0, 8)}`,
      category: 'content',
      key: 'headings',
      label: 'Heading structure (GeekFlare only)',
      value: { h1: gfSignals.h1s, h2: gfSignals.h2s, h3: gfSignals.h3s },
      status: gfSignals.h1s.length > 0 ? 'partial' : 'absent',
      confidence: 0.7,
      notes: ['Extracted from GeekFlare render only — Playwright did not produce a headings item.'],
      source: 'geekflare',
    });
  }

  if (!pwKeys.has('structured_data') && gfSignals.jsonLdCount > 0) {
    extra.push({
      evidence_id: `EV-gf-schema-${auditRunId.slice(0, 8)}`,
      category: 'schema',
      key: 'structured_data',
      label: 'JSON-LD structured data (GeekFlare only)',
      value: { count: gfSignals.jsonLdCount, types: gfSignals.jsonLdTypes },
      status: 'partial',
      confidence: 0.7,
      notes: ['Extracted from GeekFlare render only — Playwright did not produce a structured_data item.'],
      source: 'geekflare',
    });
  }

  return [...pwItems, ...extra];
}
