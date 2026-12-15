/**
 * Evidence Ledger - extracts ~30 evidence categories from ScrapeResult.
 *
 * Every evidence item has:
 *   evidence_id, category, key, label, value_json, status, confidence, notes[]
 *
 * evidence_id is a deterministic hash generated at extraction time:
 *   EV-{sha256(auditRunId + key + status).slice(0,12)}
 * This ensures IDs exist before scoring, before DB, before BRAG gate.
 *
 * This module never throws. If extraction fails for a category,
 * the item is emitted with status='error' and a note explaining why.
 */

import { createHash } from 'crypto';
import { getPool } from '../postgresql.js';
import type { ScrapeResult, StructuredData, RobotsInfo } from '../scraper.js';

// ─── Evidence ID generation ───────────────────────────────────────────────────

/** Deterministic evidence ID: EV-{sha256(auditRunId + key + status)[0:12]} */
function generateEvidenceId(auditRunId: string, key: string, status: string): string {
  const hash = createHash('sha256')
    .update(`${auditRunId}:${key}:${status}`)
    .digest('hex')
    .slice(0, 12);
  return `EV-${hash}`;
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface EvidenceItem {
  /** Deterministic ID generated at extraction time: EV-{hash} */
  evidence_id: string;
  category: string;
  key: string;
  label: string;
  value: unknown;
  source?: string;
  selector?: string;
  attribute?: string;
  status: 'present' | 'absent' | 'partial' | 'error';
  confidence: number;
  notes: string[];
}

/** Evidence item before ID assignment, used internally by helper functions */
type RawEvidenceItem = Omit<EvidenceItem, 'evidence_id'>;

export interface EvidenceLedger {
  auditRunId: string;
  url: string;
  items: EvidenceItem[];
  contradictions: Contradiction[];
  extractedAt: string;
}

export interface Contradiction {
  a: string; // key of first evidence
  b: string; // key of second evidence
  description: string;
}

// ─── Main extraction ──────────────────────────────────────────────────────────

export function extractEvidenceFromScrapedData(
  auditRunId: string,
  scrapeResult: ScrapeResult,
): EvidenceLedger {
  const d = scrapeResult.data;
  const rawItems: RawEvidenceItem[] = [];

  // 1. Title
  rawItems.push(textEvidence('meta', 'title', 'Page title', d.title, 'head > title'));

  // 2. Meta description
  rawItems.push(textEvidence('meta', 'meta_description', 'Meta description', d.meta?.description, 'meta[name=description]'));

  // 3. OG title
  rawItems.push(textEvidence('meta', 'og_title', 'Open Graph title', d.meta?.ogTitle, 'meta[property=og:title]'));

  // 4. OG description
  rawItems.push(textEvidence('meta', 'og_description', 'Open Graph description', d.meta?.ogDescription, 'meta[property=og:description]'));

  // 5. Canonical URL
  rawItems.push(textEvidence('indexability', 'canonical', 'Canonical URL', d.canonical, 'link[rel=canonical]'));

  // 6. Headings structure
  rawItems.push(headingsEvidence(d.headings));

  // 7. Word count
  rawItems.push(numericEvidence('content', 'word_count', 'Word count', d.wordCount, undefined, d.wordCount != null && d.wordCount >= 300));

  // 8. Structured data / JSON-LD
  rawItems.push(structuredDataEvidence(d.structuredData));

  // 9. Robots / AI crawler access
  rawItems.push(robotsEvidence(d.robots));

  // 10. llms.txt
  rawItems.push(llmsTxtEvidence(d.llmsTxt));

  // 11. Internal / external links
  rawItems.push(linksEvidence(d.links));

  // 12. Images count
  rawItems.push(numericEvidence('content', 'image_count', 'Image count', d.images));

  // 13. Question H2s (FAQ-style headings)
  rawItems.push(questionH2Evidence(d.questionH2Count, d.questionH2s));

  // 14. TL;DR block
  rawItems.push(tldrEvidence(d.hasTldr, d.tldrText, d.tldrPosition));

  // 15. Performance - LCP
  rawItems.push(numericEvidence('performance', 'lcp_ms', 'Largest Contentful Paint (ms)', d.lcpMs));

  // 16. Page load time
  rawItems.push(numericEvidence('performance', 'page_load_ms', 'Page load time (ms)', d.pageLoadMs));

  // 17. Sitemap
  rawItems.push(sitemapEvidence(d.sitemap));

  // 18. Image alt text coverage
  rawItems.push(imageAltEvidence(d.images, d.imagesWithAlt));

  // 19. Lang attribute
  rawItems.push(textEvidence('meta', 'lang', 'HTML lang attribute', d.lang, 'html[lang]'));

  // 20. OG image
  rawItems.push(textEvidence('meta', 'og_image', 'Open Graph image', d.meta?.ogImage, 'meta[property=og:image]'));

  // 21. Twitter card
  rawItems.push(textEvidence('meta', 'twitter_card', 'Twitter card type', d.meta?.twitterCard, 'meta[name=twitter:card]'));

  // 22. Hreflang tags
  rawItems.push(hreflangEvidence(d.hreflang));

  // 23. Granular AI crawler access
  rawItems.push(aiCrawlerAccessEvidence(d.aiCrawlerAccess));

  // 24. JSON-LD property completeness
  rawItems.push(jsonLdCompletenessEvidence(d.structuredData));

  // 25. Ecommerce platform detection
  rawItems.push(ecommercePlatformEvidence(d.html || ''));

  // 26. Product / ProductGroup schema
  rawItems.push(ecommerceProductSchemaEvidence(d.structuredData));

  // 27. Offer / price schema
  rawItems.push(ecommerceOfferSchemaEvidence(d.structuredData));

  // 28. AggregateRating schema (reviews)
  rawItems.push(ecommerceRatingSchemaEvidence(d.structuredData, d.html || ''));

  // 29. BreadcrumbList schema depth
  rawItems.push(ecommerceBreadcrumbEvidence(d.structuredData, d.html || ''));

  // 30. Merchant / cart signals (HTML patterns)
  rawItems.push(ecommerceMerchantSignalsEvidence(d.html || ''));

  // Assign deterministic evidence IDs, IDs exist before DB, before scoring, before BRAG gate
  const items: EvidenceItem[] = rawItems.map((raw) => ({
    ...raw,
    evidence_id: generateEvidenceId(auditRunId, raw.key, raw.status),
  }));

  // Detect contradictions across evidence
  const contradictions = detectContradictions(items);

  return {
    auditRunId,
    url: scrapeResult.url,
    items,
    contradictions,
    extractedAt: new Date().toISOString(),
  };
}

// ─── Contradiction detection ──────────────────────────────────────────────────

export function detectContradictions(items: EvidenceItem[]): Contradiction[] {
  const contradictions: Contradiction[] = [];
  const byKey = new Map<string, EvidenceItem>();
  for (const item of items) byKey.set(item.key, item);

  // Title vs OG title mismatch
  const title = byKey.get('title');
  const ogTitle = byKey.get('og_title');
  if (
    title?.status === 'present' && ogTitle?.status === 'present' &&
    typeof title.value === 'string' && typeof ogTitle.value === 'string' &&
    title.value.toLowerCase() !== ogTitle.value.toLowerCase()
  ) {
    contradictions.push({
      a: 'title',
      b: 'og_title',
      description: 'Page title and OG title differ - AI crawlers may see inconsistent brand signals.',
    });
  }

  // Meta description vs OG description mismatch
  const desc = byKey.get('meta_description');
  const ogDesc = byKey.get('og_description');
  if (
    desc?.status === 'present' && ogDesc?.status === 'present' &&
    typeof desc.value === 'string' && typeof ogDesc.value === 'string' &&
    desc.value.toLowerCase() !== ogDesc.value.toLowerCase()
  ) {
    contradictions.push({
      a: 'meta_description',
      b: 'og_description',
      description: 'Meta description and OG description differ - citation extracts may be inconsistent.',
    });
  }

  // Canonical URL points elsewhere
  const canonical = byKey.get('canonical');
  if (canonical?.status === 'present' && typeof canonical.value === 'string') {
    // This is noted if present - rule engine will evaluate further
    // (no automatic contradiction here without knowing the audited URL)
  }

  // Robots blocks AI crawlers but structured data exists
  const robots = byKey.get('robots_ai_crawlers');
  const schema = byKey.get('structured_data');
  if (
    robots?.status === 'present' &&
    (robots.value as Record<string, unknown>)?.allBlocked === true &&
    schema?.status === 'present'
  ) {
    contradictions.push({
      a: 'robots_ai_crawlers',
      b: 'structured_data',
      description: 'AI crawlers are blocked via robots.txt but structured data is present - content won\'t reach AI platforms despite being well-structured.',
    });
  }

  return contradictions;
}

// ─── Evidence helpers ─────────────────────────────────────────────────────────

function textEvidence(
  category: string,
  key: string,
  label: string,
  value: string | undefined | null,
  selector?: string,
): RawEvidenceItem {
  const present = typeof value === 'string' && value.trim().length > 0;
  const notes: string[] = [];
  if (present && value!.length < 10) notes.push('Very short - may be too brief for AI extraction.');
  if (present && value!.length > 300) notes.push('Unusually long - may be truncated by AI crawlers.');
  return {
    category,
    key,
    label,
    value: present ? value!.trim() : null,
    selector,
    status: present ? 'present' : 'absent',
    confidence: 1.0,
    notes,
  };
}

function numericEvidence(
  category: string,
  key: string,
  label: string,
  value: number | undefined | null,
  selector?: string,
  passes?: boolean,
): RawEvidenceItem {
  const present = typeof value === 'number' && !isNaN(value);
  return {
    category,
    key,
    label,
    value: present ? value : null,
    selector,
    status: present ? 'present' : 'absent',
    confidence: present ? 1.0 : 0.5,
    notes: passes === false ? ['Below recommended threshold.'] : [],
  };
}

export function headingsEvidence(headings?: { h1: string[]; h2: string[]; h3: string[]; h1Raw?: string[]; h1Rendered?: string[] }): RawEvidenceItem {
  const notes: string[] = [];
  // Score H1 from the raw HTML when it was captured: that is what non-JS AI
  // crawlers read, and it does not change with which capture was selected.
  const scoredH1 = Array.isArray(headings?.h1Raw) ? headings!.h1Raw : headings?.h1 ?? [];
  const h1Count = scoredH1.length;
  const h2Count = headings?.h2?.length ?? 0;

  if (h1Count === 0) notes.push('Missing H1 - primary heading is absent.');
  if (h1Count > 1) notes.push(`Multiple H1 tags (${h1Count}) - should be exactly one.`);
  if (h2Count === 0) notes.push('No H2 headings - content lacks section structure.');
  const rendered = headings?.h1Rendered;
  const renderedDiffers = Array.isArray(rendered) && Array.isArray(headings?.h1Raw)
    && (rendered.length !== scoredH1.length || rendered.some((h, i) => h !== scoredH1[i]));
  if (renderedDiffers) {
    notes.push(
      `Warning: after JavaScript runs the page shows ${rendered!.length} H1 heading(s) (${rendered!.map((h) => `"${h.slice(0, 60)}"`).join(', ')}), ` +
        `but the raw HTML has ${h1Count}. Scored from raw HTML; JavaScript-rendering crawlers such as Google see the rendered set.`,
    );
  }

  return {
    category: 'content',
    key: 'headings',
    label: 'Heading structure',
    value: {
      h1: scoredH1,
      h2: headings?.h2 ?? [],
      h3: headings?.h3 ?? [],
      h1_source: Array.isArray(headings?.h1Raw) ? 'raw_html' : 'selected_capture',
      h1_rendered: Array.isArray(rendered) ? rendered : null,
      h1_rendered_differs: renderedDiffers,
    },
    status: h1Count > 0 ? 'present' : 'absent',
    confidence: 1.0,
    notes,
  };
}

function structuredDataEvidence(sd?: StructuredData): RawEvidenceItem {
  const notes: string[] = [];
  const count = sd?.jsonLdCount ?? 0;
  const malformedJsonLdCount = sd?.malformedJsonLdCount ?? 0;
  const types = sd?.uniqueTypes ?? [];

  if (count === 0) notes.push('No JSON-LD structured data found.');
  if (malformedJsonLdCount > 0) {
    notes.push(`${malformedJsonLdCount} JSON-LD block(s) could not be parsed and are likely malformed.`);
  }
  if (count > 0 && !sd?.hasLocalBusiness && !sd?.hasFAQ && !sd?.hasService) {
    notes.push('Structured data exists but no high-value types (LocalBusiness, FAQ, Service) detected.');
  }

  return {
    category: 'schema',
    key: 'structured_data',
    label: 'JSON-LD structured data',
    value: {
      count,
      types,
      // Rules S02/S02b/S03 read `uniqueTypes`. Before 15 Dec 2026 only `types`
      // was set, so "Product or service intent schema" and "Multiple schema
      // types" failed on every site (aivis.biz has 32 types incl. Product).
      uniqueTypes: types,
      hasLocalBusiness: sd?.hasLocalBusiness ?? false,
      hasFAQ: sd?.hasFAQ ?? false,
      hasService: sd?.hasService ?? false,
      malformedJsonLdCount,
      raw: Array.isArray(sd?.raw) ? sd.raw : [],
    },
    status: count > 0 ? 'present' : 'absent',
    confidence: 1.0,
    notes,
  };
}

function robotsEvidence(robots?: RobotsInfo): RawEvidenceItem {
  const notes: string[] = [];
  const fetched = robots?.fetched ?? false;
  const allows = robots?.allows ?? {};

  // AI answer-engine and AI-training crawlers, matched case-insensitively
  // against the robots `allows` map (the scraper stores names such as
  // "GPTBot" and "ClaudeBot"). Before 15 Dec 2026 this list held mostly
  // lowercase/Bing names that never matched, so a site blocking GPTBot,
  // ChatGPT-User, ClaudeBot, anthropic-ai and Google-Extended (coupleup.xyz,
  // Cloudflare's managed AI-bot robots.txt) scored Crawlability A/100.
  const aiAgents = [
    'GPTBot', 'ChatGPT-User', 'OAI-SearchBot',
    'ClaudeBot', 'Claude-Web', 'Anthropic-ai',
    'Google-Extended', 'PerplexityBot',
    'Applebot-Extended', 'Amazonbot', 'CCBot', 'Bytespider',
    'Meta-ExternalAgent', 'Cohere-ai', 'YouBot', 'DuckAssistBot', 'PhindBot',
    'bingbot', 'BingPreview',
  ];
  const allowsLower = new Map<string, boolean>();
  for (const [agent, allowed] of Object.entries(allows)) {
    if (typeof allowed === 'boolean') allowsLower.set(agent.toLowerCase(), allowed);
  }
  const aiBlocked = aiAgents.filter((a) => allowsLower.get(a.toLowerCase()) === false);
  const aiAllowed = aiAgents.filter((a) => allowsLower.get(a.toLowerCase()) === true);
  const allBlocked = aiBlocked.length >= 2;

  if (!fetched) {
    const status = robots?.httpStatus;
    notes.push(
      status === 404 || status === 410
        ? `robots.txt does not exist (HTTP ${status}).`
        : status
          ? `robots.txt could not be retrieved (HTTP ${status}); presence not verified.`
          : 'robots.txt could not be retrieved (network error or timeout); presence not verified.',
    );
  }
  if (allBlocked) {
    notes.push(`Multiple AI crawlers are blocked via robots.txt: ${aiBlocked.join(', ')}.`);
    if (aiAllowed.length > 0) notes.push(`Still allowed: ${aiAllowed.join(', ')}.`);
  }
  if (aiBlocked.length > 0 && !allBlocked) notes.push(`Some AI crawlers blocked: ${aiBlocked.join(', ')}`);

  return {
    category: 'crawlability',
    key: 'robots_ai_crawlers',
    label: 'AI crawler access (robots.txt)',
    value: { fetched, allows, aiBlocked, aiAllowed, allBlocked },
    status: fetched ? 'present' : 'absent',
    confidence: fetched ? 1.0 : 0.3,
    notes,
  };
}

function llmsTxtEvidence(llms?: { fetched: boolean; present: boolean; raw?: string }): RawEvidenceItem {
  const notes: string[] = [];
  const present = llms?.present ?? false;

  if (!present) notes.push('No llms.txt file found. llms.txt is an optional advisory file (not an official standard). Google AI Overviews does not use it. Adding one is low-cost and may marginally improve context for OpenAI, Anthropic, and Perplexity crawlers.');
  if (present && llms?.raw && llms.raw.length < 50) notes.push('llms.txt exists but is very short.');

  return {
    category: 'crawlability',
    key: 'llms_txt',
    label: 'llms.txt file',
    value: { present, length: llms?.raw?.length ?? 0 },
    status: present ? 'present' : 'absent',
    confidence: 1.0,
    notes,
  };
}

function linksEvidence(links?: { internal: number; external: number }): RawEvidenceItem {
  const notes: string[] = [];
  const internal = links?.internal ?? 0;
  const external = links?.external ?? 0;

  if (internal === 0) notes.push('No internal links found - crawlability is limited.');
  if (external === 0) notes.push('No external links - may appear isolated to AI crawlers.');

  return {
    category: 'content',
    key: 'link_profile',
    label: 'Internal / external link counts',
    value: { internal, external },
    status: internal > 0 || external > 0 ? 'present' : 'absent',
    confidence: 1.0,
    notes,
  };
}

function questionH2Evidence(count?: number, h2s?: string[]): RawEvidenceItem {
  const notes: string[] = [];
  const present = typeof count === 'number' && count > 0;

  if (!present) notes.push('No question-style H2 headings - FAQ-style content is absent.');
  if (present && count! >= 3) notes.push('Good FAQ coverage with multiple question headings.');

  return {
    category: 'content',
    key: 'question_h2s',
    label: 'Question-style H2 headings',
    value: { count: count ?? 0, samples: (h2s ?? []).slice(0, 5) },
    status: present ? 'present' : 'absent',
    confidence: 1.0,
    notes,
  };
}

function tldrEvidence(
  hasTldr?: boolean,
  text?: string,
  position?: 'top' | 'mid' | 'bottom' | 'none',
): RawEvidenceItem {
  const notes: string[] = [];
  const present = hasTldr === true;

  if (!present) notes.push('No TL;DR / summary block detected.');
  if (present && position === 'top') notes.push('TL;DR is near the top - optimal for snippet extraction.');
  if (present && position !== 'top') notes.push(`TL;DR position is "${position || 'unknown'}" - top is recommended.`);

  return {
    category: 'content',
    key: 'tldr_block',
    label: 'TL;DR / summary block',
    value: { present, position: position ?? 'none', length: text?.length ?? 0 },
    status: present ? 'present' : 'absent',
    confidence: 1.0,
    notes,
  };
}

// ─── New evidence helpers ─────────────────────────────────────────────────────

function sitemapEvidence(sitemap?: {
  fetched: boolean;
  present: boolean;
  urlCount?: number;
  hasLastmod?: boolean;
  freshestMod?: string;
  isIndex?: boolean;
  indexCount?: number;
  childrenSampled?: number;
  source?: 'default_path' | 'robots_directive';
  url?: string;
}): RawEvidenceItem {
  const notes: string[] = [];
  const present = sitemap?.present ?? false;

  if (!present) notes.push('No sitemap found at /sitemap.xml or in robots.txt Sitemap: lines - search engines and AI crawlers cannot discover pages efficiently.');
  if (present && sitemap?.source === 'robots_directive') notes.push(`Sitemap declared in robots.txt: ${sitemap.url}.`);
  if (present && sitemap?.isIndex) {
    notes.push(
      `Sitemap index lists ${sitemap.indexCount ?? 0} sitemaps` +
        (sitemap.childrenSampled ? `; URL count and freshness come from the first ${sitemap.childrenSampled} of them.` : '; child sitemaps could not be read.'),
    );
  }
  if (present && !sitemap?.isIndex && (sitemap?.urlCount ?? 0) === 0) notes.push('Sitemap exists but contains no URL entries.');
  if (present && (sitemap?.urlCount ?? 0) > 0) notes.push(`Sitemap contains ${sitemap!.urlCount} URLs.`);
  if (present && sitemap?.hasLastmod) {
    notes.push(`Sitemap exposes lastmod freshness signals${sitemap.freshestMod ? ` (freshest: ${sitemap.freshestMod})` : ''}.`);
  }

  return {
    category: 'indexability',
    key: 'sitemap',
    label: 'XML Sitemap',
    value: {
      present,
      urlCount: sitemap?.urlCount ?? 0,
      hasLastmod: sitemap?.hasLastmod ?? false,
      freshestMod: sitemap?.freshestMod ?? null,
      isIndex: sitemap?.isIndex ?? false,
      indexCount: sitemap?.indexCount ?? 0,
      source: sitemap?.source ?? null,
      url: sitemap?.url ?? null,
    },
    status: present ? 'present' : 'absent',
    confidence: sitemap?.fetched ? 1.0 : 0.3,
    notes,
  };
}

function imageAltEvidence(totalImages?: number, withAlt?: number): RawEvidenceItem {
  const notes: string[] = [];
  const total = totalImages ?? 0;
  const alt = withAlt ?? 0;
  const ratio = total > 0 ? alt / total : 0;

  if (total === 0) notes.push('No images found on the page.');
  else if (ratio >= 0.9) notes.push(`Excellent alt text coverage: ${alt}/${total} images (${Math.round(ratio * 100)}%).`);
  else if (ratio >= 0.5) notes.push(`Partial alt text coverage: ${alt}/${total} images (${Math.round(ratio * 100)}%).`);
  else notes.push(`Poor alt text coverage: ${alt}/${total} images (${Math.round(ratio * 100)}%) - AI crawlers cannot interpret untagged images.`);

  return {
    category: 'content',
    key: 'image_alt_coverage',
    label: 'Image alt text coverage',
    value: { total, withAlt: alt, ratio: Math.round(ratio * 100) },
    status: total === 0 ? 'absent' : ratio >= 0.5 ? 'present' : 'partial',
    confidence: 1.0,
    notes,
  };
}

function hreflangEvidence(hreflangs?: string[]): RawEvidenceItem {
  const notes: string[] = [];
  const tags = hreflangs ?? [];
  const present = tags.length > 0;

  if (present) notes.push(`${tags.length} hreflang alternate(s) declared: ${tags.slice(0, 5).join(', ')}${tags.length > 5 ? '...' : ''}`);
  // hreflang is not required - absence is informational, not a failure

  return {
    category: 'indexability',
    key: 'hreflang',
    label: 'Hreflang alternate tags',
    value: { count: tags.length, languages: tags.slice(0, 10) },
    status: present ? 'present' : 'absent',
    confidence: 1.0,
    notes,
  };
}

function aiCrawlerAccessEvidence(access?: Record<string, boolean>): RawEvidenceItem {
  const notes: string[] = [];
  if (!access) {
    return {
      category: 'crawlability',
      key: 'ai_crawler_access',
      label: 'Granular AI crawler access',
      value: null,
      status: 'absent',
      confidence: 0.3,
      notes: ['Could not determine per-crawler access - robots.txt may be missing.'],
    };
  }

  const allowed = Object.entries(access).filter(([, v]) => v).map(([k]) => k);
  const blocked = Object.entries(access).filter(([, v]) => !v).map(([k]) => k);

  if (blocked.length === 0) notes.push('All major AI crawlers are allowed.');
  else if (allowed.length === 0) notes.push('All major AI crawlers are blocked - site is invisible to AI platforms.');
  else notes.push(`Blocked: ${blocked.join(', ')}. Allowed: ${allowed.join(', ')}.`);

  return {
    category: 'crawlability',
    key: 'ai_crawler_access',
    label: 'Granular AI crawler access',
    value: access,
    status: blocked.length === 0 ? 'present' : blocked.length < Object.keys(access).length ? 'partial' : 'absent',
    confidence: 1.0,
    notes,
  };
}

/** Check JSON-LD entities for required properties completeness */
function jsonLdCompletenessEvidence(sd?: StructuredData): RawEvidenceItem {
  const notes: string[] = [];
  const malformedJsonLdCount = sd?.malformedJsonLdCount ?? 0;
  if (!sd || sd.jsonLdCount === 0) {
    return {
      category: 'schema',
      key: 'json_ld_completeness',
      label: 'JSON-LD property completeness',
      value: null,
      status: 'absent',
      confidence: 1.0,
      notes: ['No JSON-LD found to validate.'],
    };
  }

  if (malformedJsonLdCount > 0) {
    notes.push(`${malformedJsonLdCount} JSON-LD block(s) failed parsing and were excluded from completeness checks.`);
  }

  // Required properties per common @type
  const requiredProps: Record<string, string[]> = {
    Organization: ['name', 'url'],
    LocalBusiness: ['name', 'address', 'url'],
    Person: ['name'],
    Product: ['name', 'description'],
    Article: ['headline', 'author', 'datePublished'],
    BlogPosting: ['headline', 'author', 'datePublished'],
    FAQPage: ['mainEntity'],
    WebSite: ['name', 'url'],
    SoftwareApplication: ['name', 'applicationCategory'],
    Service: ['name', 'provider'],
    Event: ['name', 'startDate', 'location'],
    HowTo: ['name', 'step'],
    VideoObject: ['name', 'uploadDate', 'thumbnailUrl'],
    BreadcrumbList: ['itemListElement'],
  };

  let totalChecked = 0;
  let totalMissing = 0;
  const issues: string[] = [];

  for (const entity of (sd.raw ?? [])) {
    const type = entity?.['@type'] || entity?.type;
    const typeName = Array.isArray(type) ? type[0] : type;
    if (!typeName || typeof typeName !== 'string') continue;

    const required = requiredProps[typeName];
    if (!required) continue;

    totalChecked++;
    const missing = required.filter((p) => !entity[p] && !entity[`schema:${p}`]);
    if (missing.length > 0) {
      totalMissing += missing.length;
      issues.push(`${typeName}: missing ${missing.join(', ')}`);
    }
  }

  if (totalChecked === 0) notes.push('JSON-LD types present but none match common schemas for validation.');
  else if (issues.length === 0) notes.push(`All ${totalChecked} JSON-LD entities have required properties.`);
  else notes.push(...issues.slice(0, 5));

  return {
    category: 'schema',
    key: 'json_ld_completeness',
    label: 'JSON-LD property completeness',
    value: {
      entitiesChecked: totalChecked,
      missingProperties: totalMissing,
      malformedJsonLdCount,
      issues: issues.slice(0, 10),
    },
    status:
      totalChecked > 0 && issues.length === 0 && malformedJsonLdCount === 0
        ? 'present'
        : (issues.length > 0 || malformedJsonLdCount > 0)
          ? 'partial'
          : 'absent',
    confidence: 1.0,
    notes,
  };
}

// ─── Ecommerce evidence helpers ───────────────────────────────────────────────

function ecommercePlatformEvidence(html: string): RawEvidenceItem {
  const lower = html.toLowerCase();
  let platform = 'none';
  if (lower.includes('shopify')) platform = 'shopify';
  else if (lower.includes('woocommerce') || lower.includes('wc-block')) platform = 'woocommerce';
  // "mage/" alone matched "image/png" in every favicon link, so nearly every
  // site was classed as a Magento store (coupleup.xyz, 15 Dec 2026). Match
  // Magento's real asset paths instead.
  else if (
    lower.includes('magento') ||
    /(^|[^a-z0-9])mage\/(cookies|requirejs|bootstrap|translate|apply|dataPost|validation)/i.test(lower) ||
    /\/static\/(version\d+\/)?frontend\//.test(lower)
  ) platform = 'magento';
  else if (lower.includes('bigcommerce')) platform = 'bigcommerce';
  else if (lower.includes('prestashop')) platform = 'prestashop';
  else if (
    // Whole-token matches only. A bare substring test for "sku" matched
    // ordinary words and asset hashes (e.g. "husky", "dusk", minified JS),
    // so a date-ideas site (coupleup.xyz, 15 Dec 2026) got Product, Offer,
    // AggregateRating and merchant-trust "ecommerce" recommendations.
    /(^|[^a-z0-9])(add[-_]to[-_]cart|product[-_]price|cart[-_]item)([^a-z0-9]|$)/.test(lower) ||
    /itemprop=["']sku["']|["']sku["']\s*:/.test(lower)
  ) platform = 'generic_ecommerce';

  const isEcommerce = platform !== 'none';
  const notes: string[] = [];
  if (isEcommerce) notes.push(`Detected platform: ${platform}. Ecommerce schema validation is active.`);
  else notes.push('No ecommerce platform detected. Ecommerce rules will not penalise this site.');

  return {
    category: 'ecommerce',
    key: 'ecommerce_platform',
    label: 'Ecommerce platform detected',
    value: { platform, isEcommerce },
    status: isEcommerce ? 'present' : 'absent',
    confidence: 1.0,
    notes,
  };
}

function structuredDataEntries(raw: Array<Record<string, unknown>>): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];
  const visit = (value: unknown) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    const obj = value as Record<string, unknown>;
    if (Array.isArray(obj['@graph'])) {
      obj['@graph'].forEach(visit);
      return;
    }
    out.push(obj);
  };
  raw.forEach(visit);
  return out;
}

function hasSchemaTypeValue(value: unknown, matcher: RegExp): boolean {
  if (Array.isArray(value)) return value.some((item) => matcher.test(String(item)));
  return matcher.test(String(value || ''));
}

function ecommerceProductSchemaEvidence(sd?: StructuredData): RawEvidenceItem {
  const types = sd?.uniqueTypes ?? [];
  const raw = structuredDataEntries(sd?.raw ?? []);
  const hasProduct = types.some((t) => /^Product$|^ProductGroup$/i.test(t)) || raw.some((e) => hasSchemaTypeValue(e?.['@type'], /^Product$|^ProductGroup$/i));

  const notes: string[] = [];
  if (hasProduct) {
    const productEntities = raw.filter((e) => {
      const t = e?.['@type'];
      return hasSchemaTypeValue(t, /^Product$|^ProductGroup$/i);
    });
    notes.push(`Found ${productEntities.length} Product entity(ies) in JSON-LD.`);
    // Check for required Product properties
    const missing = productEntities.flatMap((e) => {
      const m: string[] = [];
      if (!e.name) m.push('name');
      if (!e.description && !e.offers) m.push('description or offers');
      return m;
    });
    if (missing.length > 0) notes.push(`Missing Product properties: ${[...new Set(missing)].join(', ')}.`);
  } else {
    notes.push('No Product schema found. Ecommerce sites must include Product JSON-LD for AI citation eligibility.');
  }

  return {
    category: 'ecommerce',
    key: 'product_schema',
    label: 'Product JSON-LD schema',
    value: { present: hasProduct, types: types.filter((t) => /^Product/i.test(t)) },
    status: hasProduct ? 'present' : 'absent',
    confidence: 1.0,
    notes,
  };
}

function ecommerceOfferSchemaEvidence(sd?: StructuredData): RawEvidenceItem {
  const types = sd?.uniqueTypes ?? [];
  const raw = structuredDataEntries(sd?.raw ?? []);
  const hasOffer = types.some((t) => /^Offer$|^AggregateOffer$/i.test(t)) || raw.some((e) => hasSchemaTypeValue(e?.['@type'], /^Offer$|^AggregateOffer$/i));

  // Also check nested offers inside Product entities
  const hasNestedOffer = raw.some((e) => {
    const offers = e?.offers;
    if (!offers) return false;
    if (typeof offers === 'object' && !Array.isArray(offers)) {
      const t = (offers as Record<string, unknown>)?.['@type'];
      return t === 'Offer' || t === 'AggregateOffer';
    }
    if (Array.isArray(offers)) return offers.some((o) => o?.['@type'] === 'Offer');
    return false;
  });

  const present = hasOffer || hasNestedOffer;
  const notes: string[] = [];
  if (present) {
    notes.push('Offer schema found. Price and availability are machine-readable.');
    // Check for price in offers
    const offerEntities = raw.flatMap((e) => {
      if (!e?.offers) return [];
      return Array.isArray(e.offers) ? e.offers : [e.offers];
    });
    const missingPrice = offerEntities.filter((o) => !o?.price && !o?.priceRange).length;
    if (missingPrice > 0) notes.push(`${missingPrice} Offer(s) missing price property.`);
  } else {
    notes.push('No Offer schema detected. Without price/availability markup AI assistants cannot extract product details.');
  }

  return {
    category: 'ecommerce',
    key: 'offer_schema',
    label: 'Offer / price schema',
    value: { present, nested: hasNestedOffer },
    status: present ? 'present' : 'absent',
    confidence: 1.0,
    notes,
  };
}

/**
 * Whether the page visibly shows customer reviews or star ratings: review
 * microdata/classes, star glyphs, or "4.8 out of 5"-style text.
 */
export function detectVisibleReviews(html: string): boolean {
  if (!html) return false;
  const lower = html.toLowerCase();
  if (/itemprop=["'](review|reviewrating|ratingvalue)["']/.test(lower)) return true;
  const reviewClassTokens = new Set(['review', 'reviews', 'customer-review', 'customer-reviews', 'testimonial', 'testimonials', 'star-rating', 'rating-stars']);
  for (const m of lower.matchAll(/class=["']([^"']*)["']/g)) {
    if (m[1].split(/\s+/).some((token) => reviewClassTokens.has(token))) return true;
  }
  if (/[★⭐]{3,}/.test(html)) return true;
  const text = html.replace(/<[^>]+>/g, ' ');
  if (/\b[1-5](?:\.\d)?\s*(?:\/\s*5|out of 5)\s*stars?\b/i.test(text)) return true;
  if (/\brated\s+[1-5](?:\.\d)?\s*(?:\/\s*5|out of 5)/i.test(text)) return true;
  return false;
}

function ecommerceRatingSchemaEvidence(sd?: StructuredData, html = ''): RawEvidenceItem {
  const types = sd?.uniqueTypes ?? [];
  const raw = structuredDataEntries(sd?.raw ?? []);
  const hasRating = types.some((t) => /^AggregateRating$/i.test(t)) || raw.some((e) => hasSchemaTypeValue(e?.['@type'], /^AggregateRating$/i));

  // Also check nested aggregateRating
  const hasNestedRating = raw.some((e) => {
    const r = e?.aggregateRating;
    if (!r) return false;
    const rating = r as Record<string, unknown>;
    return rating?.['@type'] === 'AggregateRating' || (typeof rating === 'object' && Boolean(rating.ratingValue));
  });

  const present = hasRating || hasNestedRating;
  // AggregateRating may only describe real reviews shown to users. Without
  // visible reviews on the page there is nothing honest to mark up, so the
  // rule must not ask for it (aivis.biz 15 Dec 2026: "Biggest gap:
  // AggregateRating schema present" on a site that deliberately removed
  // unsourced ratings).
  const visibleReviewsDetected = detectVisibleReviews(html);
  const notes: string[] = [];
  if (present) {
    notes.push('AggregateRating schema found. Review signals are machine-readable for AI platforms.');
  } else if (visibleReviewsDetected) {
    notes.push('Reviews or ratings are shown on the page but are not marked up with AggregateRating schema.');
  } else {
    notes.push('No reviews or ratings are shown on the page, so no AggregateRating markup is expected. Add it only for genuine, sourced reviews.');
  }

  return {
    category: 'ecommerce',
    key: 'aggregate_rating_schema',
    label: 'AggregateRating (review) schema',
    value: { present, visibleReviewsDetected },
    status: present ? 'present' : 'absent',
    confidence: 1.0,
    notes,
  };
}

function ecommerceBreadcrumbEvidence(sd?: StructuredData, html?: string): RawEvidenceItem {
  const types = sd?.uniqueTypes ?? [];
  const raw = structuredDataEntries(sd?.raw ?? []);
  const hasSchemaBreadcrumb = types.some((t) => /^BreadcrumbList$/i.test(t)) || raw.some((e) => hasSchemaTypeValue(e?.['@type'], /^BreadcrumbList$/i));

  let depth = 0;
  if (hasSchemaBreadcrumb) {
    const breadcrumb = raw.find((e) => hasSchemaTypeValue(e?.['@type'], /^BreadcrumbList$/i));
    const items = breadcrumb?.itemListElement;
    depth = Array.isArray(items) ? items.length : 0;
  }

  // Fallback: check HTML for breadcrumb nav patterns
  const hasHtmlBreadcrumb =
    !hasSchemaBreadcrumb &&
    html != null &&
    (html.toLowerCase().includes('breadcrumb') || html.includes('aria-label="breadcrumb"'));

  const present = hasSchemaBreadcrumb || hasHtmlBreadcrumb;
  const notes: string[] = [];
  if (hasSchemaBreadcrumb) {
    notes.push(`BreadcrumbList found with depth ${depth}. ${depth >= 3 ? 'Good category hierarchy.' : 'Shallow, consider deeper hierarchy.'}`);
  } else if (hasHtmlBreadcrumb) {
    notes.push('HTML breadcrumb detected but no BreadcrumbList JSON-LD. Add schema markup for AI extractability.');
  } else {
    notes.push('No breadcrumb navigation found. Breadcrumbs improve product page hierarchy signals for AI crawlers.');
  }

  return {
    category: 'ecommerce',
    key: 'breadcrumb_schema',
    label: 'Breadcrumb navigation structure',
    value: { present, schemaBreadcrumb: hasSchemaBreadcrumb, htmlBreadcrumb: hasHtmlBreadcrumb, depth },
    status: hasSchemaBreadcrumb ? 'present' : present ? 'partial' : 'absent',
    confidence: 1.0,
    notes,
  };
}

function ecommerceMerchantSignalsEvidence(html: string): RawEvidenceItem {
  const lower = html.toLowerCase();
  const signals: string[] = [];

  if (lower.includes('add-to-cart') || lower.includes('add_to_cart') || lower.includes('addtocart')) signals.push('cart');
  if (lower.includes('checkout') || lower.includes('buy-now') || lower.includes('buy now')) signals.push('checkout');
  if (lower.includes('in-stock') || lower.includes('in stock') || lower.includes('availability')) signals.push('availability');
  if (lower.includes('free-shipping') || lower.includes('free shipping')) signals.push('free_shipping');
  if (lower.includes('return-policy') || lower.includes('return policy') || lower.includes('30-day')) signals.push('return_policy');
  if (lower.includes('secure-checkout') || lower.includes('ssl') || lower.includes('https://')) signals.push('secure_checkout');
  if (/\$[\d,]+\.?\d{0,2}|€[\d,]+|£[\d,]+/.test(html)) signals.push('price_display');

  const isEcommerce = signals.length >= 2;
  const notes: string[] = [];
  if (signals.length > 0) notes.push(`Merchant signals detected: ${signals.join(', ')}.`);
  else notes.push('No merchant signals detected in HTML.');

  return {
    category: 'ecommerce',
    key: 'merchant_signals',
    label: 'Merchant page signals',
    value: { signals, count: signals.length, isEcommerce },
    status: signals.length >= 2 ? 'present' : signals.length === 1 ? 'partial' : 'absent',
    confidence: 0.9,
    notes,
  };
}

// ─── SERP / Knowledge Graph evidence injection ─────────────────────────────────
//
// These items are injected POST-scrape from real API calls. They carry the same
// EvidenceItem interface and are persisted to audit_evidence alongside all other items.
//
// Keys are prefixed `serp_` and `kg_` to avoid collision with scrape-derived keys.

export interface SerpEvidenceInput {
  organicPosition?: number | null;
  hasFeaturedSnippet?: boolean;
  hasKnowledgePanel?: boolean;
  knowledgePanelData?: Record<string, unknown>;
  paaQuestions?: string[];
  richResults?: boolean;
}

export interface KgEvidenceInput {
  entityPresent?: boolean;
  entityTypes?: string[];
  entityDescription?: string;
  resultScore?: number;
  kgId?: string;
}

export function buildSerpEvidenceItems(opts: {
  serp?: SerpEvidenceInput;
  kg?: KgEvidenceInput;
  brand?: string;
  auditRunId?: string;
}): EvidenceItem[] {
  const rawItems: RawEvidenceItem[] = [];
  const { serp, kg } = opts;

  // SERP organic position
  if (serp !== undefined) {
    const pos = serp.organicPosition;
    const found = typeof pos === 'number' && pos > 0;
    const notes: string[] = [];
    if (found) notes.push(`Brand appears at organic position ${pos} in SERP.`);
    else notes.push('Brand not found in SERP organic results (positions 1-10 checked).');

    rawItems.push({
      category: 'authority',
      key: 'serp_organic_position',
      label: 'SERP organic position',
      value: { position: pos ?? 0, found },
      source: 'serp_api',
      status: found && pos! <= 5 ? 'present' : found ? 'partial' : 'absent',
      confidence: 0.95,
      notes,
    });

    // Featured snippet
    const featuredNotes: string[] = [];
    if (serp.hasFeaturedSnippet) featuredNotes.push('Site owns a featured snippet, highest AI citation priority signal.');
    else featuredNotes.push('No featured snippet. Structured Q&A content can help claim one.');

    rawItems.push({
      category: 'authority',
      key: 'serp_featured_snippet',
      label: 'SERP featured snippet',
      value: { present: serp.hasFeaturedSnippet ?? false },
      source: 'serp_api',
      status: serp.hasFeaturedSnippet ? 'present' : 'absent',
      confidence: 0.95,
      notes: featuredNotes,
    });

    // Knowledge panel
    const kpNotes: string[] = [];
    if (serp.hasKnowledgePanel) kpNotes.push('Knowledge panel present, entity is recognized by Google\'s Knowledge Graph.');
    else kpNotes.push('No knowledge panel. Adding Organization/Person schema and claiming entities can help.');

    rawItems.push({
      category: 'authority',
      key: 'serp_knowledge_panel',
      label: 'SERP knowledge panel',
      value: { present: serp.hasKnowledgePanel ?? false, data: serp.knowledgePanelData ?? null },
      source: 'serp_api',
      status: serp.hasKnowledgePanel ? 'present' : 'absent',
      confidence: 0.95,
      notes: kpNotes,
    });

    // PAA coverage
    if (Array.isArray(serp.paaQuestions) && serp.paaQuestions.length > 0) {
      rawItems.push({
        category: 'authority',
        key: 'serp_paa_questions',
        label: 'SERP "People Also Ask" questions',
        value: { count: serp.paaQuestions.length, questions: serp.paaQuestions.slice(0, 5) },
        source: 'serp_api',
        status: 'present',
        confidence: 0.95,
        notes: [`${serp.paaQuestions.length} PAA questions found. Answering these with FAQ schema improves coverage.`],
      });
    }
  }

  // KG entity confirmation
  if (kg !== undefined) {
    const confirmed = kg.entityPresent === true;
    const kgNotes: string[] = [];
    if (confirmed) {
      kgNotes.push(`Brand entity confirmed in Google Knowledge Graph.`);
      if (kg.entityTypes && kg.entityTypes.length > 0) kgNotes.push(`Entity types: ${kg.entityTypes.join(', ')}.`);
      if (kg.entityDescription) kgNotes.push(`Description: "${kg.entityDescription.substring(0, 100)}${kg.entityDescription.length > 100 ? '...' : ''}"`);
    } else {
      kgNotes.push('Brand entity not found in Google Knowledge Graph. This reduces AI citability.');
    }

    rawItems.push({
      category: 'authority',
      key: 'kg_entity_confirmed',
      label: 'Google Knowledge Graph entity',
      value: {
        present: confirmed,
        types: kg.entityTypes ?? [],
        description: kg.entityDescription ?? null,
        kgId: kg.kgId ?? null,
        resultScore: kg.resultScore ?? 0,
      },
      source: 'google_kg_api',
      status: confirmed ? 'present' : 'absent',
      confidence: 0.95,
      notes: kgNotes,
    });
  }

  const runId = opts.auditRunId || 'serp';
  return rawItems.map((raw) => ({
    ...raw,
    evidence_id: generateEvidenceId(runId, raw.key, raw.status),
  }));
}

// ─── Persistence ──────────────────────────────────────────────────────────────

export async function persistEvidenceItems(
  auditRunId: string,
  url: string,
  items: EvidenceItem[],
): Promise<void> {
  const pool = getPool();

  for (const item of items) {
    await pool.query(
      `INSERT INTO audit_evidence
         (audit_run_id, url, category, key, label, value_json, source, selector, attribute, status, confidence, notes_json, evidence_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        auditRunId,
        url,
        item.category,
        item.key,
        item.label,
        JSON.stringify(item.value),
        item.source ?? null,
        item.selector ?? null,
        item.attribute ?? null,
        item.status,
        item.confidence,
        JSON.stringify(item.notes),
        item.evidence_id,
      ],
    );
  }
}

export async function loadEvidenceForRun(auditRunId: string): Promise<EvidenceItem[]> {
  const pool = getPool();
  const result = await pool.query(
    `SELECT category, key, label, value_json, source, selector, attribute, status, confidence, notes_json, evidence_id
     FROM audit_evidence
     WHERE audit_run_id = $1
     ORDER BY created_at ASC`,
    [auditRunId],
  );

  return result.rows.map((row: Record<string, unknown>) => ({
    evidence_id: typeof row.evidence_id === 'string' ? row.evidence_id : '',
    category: String(row.category),
    key: String(row.key),
    label: String(row.label),
    value: row.value_json,
    source: row.source as string | undefined,
    selector: row.selector as string | undefined,
    attribute: row.attribute as string | undefined,
    status: String(row.status) as EvidenceItem['status'],
    confidence: Number(row.confidence),
    notes: Array.isArray(row.notes_json) ? (row.notes_json as string[]) : [],
  }));
}

// ─── Geekflare evidence ───────────────────────────────────────────────────────

import type {
  GeekflareEnrichment,
} from '../geekflareService.js';
import { backlinkAuthorityTier } from '../backlinkSignal.js';

export type GeekflareEvidenceInput = GeekflareEnrichment;

export function buildGeekflareEvidenceItems(opts: {
  gf: GeekflareEvidenceInput;
  auditRunId?: string;
}): EvidenceItem[] {
  const { gf, auditRunId = 'gf' } = opts;
  const rawItems: RawEvidenceItem[] = [];

  // ── 1. Lighthouse scores ──────────────────────────────────────────────────
  const lh = gf.lighthouse;
  if (lh) {
    // Performance
    rawItems.push({
      category: 'technical',
      key: 'lighthouse_performance',
      label: 'Lighthouse performance score',
      value: {
        score: lh.performance,
        fcp_ms: lh.first_contentful_paint_ms,
        lcp_ms: lh.largest_contentful_paint_ms,
        tbt_ms: lh.total_blocking_time_ms,
        cls: lh.cumulative_layout_shift,
      },
      status: lh.performance >= 80 ? 'present' : lh.performance >= 50 ? 'partial' : 'error',
      confidence: 0.95,
      notes: [
        `Lighthouse performance: ${lh.performance}/100`,
        lh.first_contentful_paint_ms > 0 ? `FCP: ${lh.first_contentful_paint_ms}ms` : null,
        lh.largest_contentful_paint_ms > 0 ? `LCP: ${lh.largest_contentful_paint_ms}ms` : null,
        lh.performance < 50
          ? 'Poor performance degrades AI crawler success rate, bots may timeout before page loads.'
          : null,
      ].filter(Boolean) as string[],
    });

    // SEO
    rawItems.push({
      category: 'technical',
      key: 'lighthouse_seo',
      label: 'Lighthouse SEO score',
      value: { score: lh.seo },
      status: lh.seo >= 80 ? 'present' : lh.seo >= 50 ? 'partial' : 'error',
      confidence: 0.95,
      notes: [
        `Lighthouse SEO: ${lh.seo}/100`,
        lh.seo < 80
          ? 'Low SEO score signals missing meta, broken canonical, or unindexable content.'
          : 'Strong Lighthouse SEO, page signals are machine-readable.',
      ],
    });

    // Accessibility
    rawItems.push({
      category: 'technical',
      key: 'lighthouse_accessibility',
      label: 'Lighthouse accessibility score',
      value: { score: lh.accessibility },
      status: lh.accessibility >= 80 ? 'present' : 'partial',
      confidence: 0.9,
      notes: [`Lighthouse accessibility: ${lh.accessibility}/100`],
    });
  }

  // ── 2. Load time (crawlability latency gate) ──────────────────────────────
  const lt = gf.loadtime;
  if (lt) {
    const slowCrawl = lt.ttfb_ms > 2000;
    const critical = lt.ttfb_ms > 5000;
    rawItems.push({
      category: 'technical',
      key: 'page_load_ttfb',
      label: 'Page TTFB and load timing',
      value: {
        total_ms: lt.total_ms,
        ttfb_ms: lt.ttfb_ms,
        dns_ms: lt.dns_ms,
        connect_ms: lt.connect_ms,
      },
      status: critical ? 'error' : slowCrawl ? 'partial' : 'present',
      confidence: 0.95,
      notes: [
        `TTFB: ${lt.ttfb_ms}ms, DNS: ${lt.dns_ms}ms, Total: ${lt.total_ms}ms`,
        critical
          ? 'Critical TTFB (>5s): AI crawlers likely timeout before content is accessible.'
          : slowCrawl
            ? 'High TTFB (>2s): may cause AI crawler partial fetches and citation misses.'
            : 'Page responds within crawlable latency thresholds.',
      ],
    });
  }

  // ── 3. TLS / trust gate ───────────────────────────────────────────────────
  const tls = gf.tls;
  if (tls) {
    const expiringSoon = tls.days_remaining > 0 && tls.days_remaining <= 30;
    const expired = !tls.valid || tls.days_remaining <= 0;
    rawItems.push({
      category: 'technical',
      key: 'tls_certificate',
      label: 'TLS/SSL certificate validity',
      value: {
        valid: tls.valid,
        issuer: tls.issuer,
        expires_at: tls.expires_at,
        days_remaining: tls.days_remaining,
        protocol: tls.protocol,
      },
      status: expired ? 'error' : expiringSoon ? 'partial' : 'present',
      confidence: 0.99,
      notes: [
        expired
          ? `CRITICAL: TLS certificate is invalid or expired, AI crawlers will refuse to index this page.`
          : expiringSoon
            ? `TLS certificate expires in ${tls.days_remaining} days. Renew before expiry to prevent indexing loss.`
            : `TLS valid (${tls.protocol}), ${tls.days_remaining} days remaining.`,
        tls.issuer ? `Issuer: ${tls.issuer}` : null,
      ].filter(Boolean) as string[],
    });
  }

  // ── 4. Broken links (content integrity) ───────────────────────────────────
  const bl = gf.broken_links;
  if (bl && bl.total_checked > 0) {
    const ratio = bl.broken_count / Math.max(bl.total_checked, 1);
    rawItems.push({
      category: 'authority',
      key: 'broken_link_ratio',
      label: 'Internal broken link ratio',
      value: {
        broken_count: bl.broken_count,
        total_checked: bl.total_checked,
        ratio: Math.round(ratio * 100),
        sample_urls: bl.broken_urls.slice(0, 5),
      },
      status: bl.broken_count === 0 ? 'present' : ratio > 0.1 ? 'error' : 'partial',
      confidence: 0.9,
      notes: [
        `${bl.broken_count} broken links out of ${bl.total_checked} checked (${Math.round(ratio * 100)}%).`,
        bl.broken_count > 0
          ? 'Broken internal links degrade page authority and signal low maintenance to AI crawlers.'
          : 'No broken internal links, strong content integrity.',
      ],
    });
  }

  // ── 5. Backlink authority signal ──────────────────────────────────────────
  const bk = gf.backlinks;
  if (bk) {
    const { tier, label } = backlinkAuthorityTier(bk.referring_domains);
    const isEstimate = bk.is_estimate;
    rawItems.push({
      category: 'authority',
      key: 'backlink_authority',
      label: 'Referring domain authority',
      value: {
        referring_domains: bk.referring_domains,
        total_backlinks: bk.total_backlinks,
        follow_links: bk.follow_links,
        nofollow_links: bk.nofollow_links,
        domain_rank: bk.domain_rank,
        sample_domains: bk.sample_domains,
        source: bk.source,
        is_estimate: isEstimate,
      },
      status: tier === 'established' ? 'present'
            : tier === 'growing'     ? 'present'
            : tier === 'emerging'    ? 'partial'
            : 'absent',
      confidence: isEstimate ? 0.6 : 0.92,
      notes: [
        label,
        isEstimate
          ? `Estimate based on web search index — DataForSEO not configured for precise counts.`
          : `Source: DataForSEO backlink summary (domain rank: ${bk.domain_rank ?? 'n/a'}).`,
        bk.total_backlinks !== undefined
          ? `${bk.total_backlinks.toLocaleString()} total backlinks — ${bk.follow_links ?? 0} follow / ${bk.nofollow_links ?? 0} nofollow.`
          : null,
        bk.sample_domains.length > 0
          ? `Sample referring domains: ${bk.sample_domains.slice(0, 5).join(', ')}.`
          : null,
        tier === 'unknown' || tier === 'emerging'
          ? 'Low backlink authority reduces the probability of AI models treating this site as a reliable citation source.'
          : null,
      ].filter(Boolean) as string[],
    });
  }

  // ── 6. Mixed content (HTTPS security / SEO signal) ────────────────────────
  const mc = gf.mixed_content;
  if (mc) {
    rawItems.push({
      category: 'technical',
      key: 'mixed_content',
      label: 'Mixed content (HTTP resources on HTTPS page)',
      value: {
        has_mixed_content: mc.has_mixed_content,
        insecure_count: mc.insecure_count,
        secure_count: mc.secure_count,
        sample_insecure: mc.insecure_urls.slice(0, 5),
      },
      status: mc.has_mixed_content ? (mc.insecure_count > 5 ? 'error' : 'partial') : 'present',
      confidence: 0.95,
      notes: [
        mc.has_mixed_content
          ? `${mc.insecure_count} insecure (HTTP) resource${mc.insecure_count !== 1 ? 's' : ''} found on HTTPS page — browsers block mixed content, breaking assets and suppressing SEO signals.`
          : 'No mixed content detected. All resources are served over HTTPS.',
        mc.has_mixed_content && mc.insecure_urls.length > 0
          ? `Insecure resources include: ${mc.insecure_urls.slice(0, 3).join(', ')}`
          : null,
      ].filter(Boolean) as string[],
    });
  }

  // Finalize with IDs
  return rawItems.map(item => ({
    ...item,
    evidence_id: generateEvidenceId(auditRunId, item.key, item.status),
    source: 'geekflare' as const,
  })) as EvidenceItem[];
}
