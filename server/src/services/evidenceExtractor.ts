/**
 * evidenceExtractor.ts - Extracts structured SSFR evidence items from
 * scraper output + AI analysis result.
 *
 * Maps raw crawl data to Source/Signal/Fact/Relationship evidence items
 * that feed the SSFR rule engine.
 */

import type { ScrapeResult } from './scraper.js';
import type { AnalysisResponse, SSFREvidenceItem, SSFRFamily, SSFREvidenceStatus } from '@aivis/shared-types';

// ─── Helpers ────────────────────────────────────────────────────────────────

// OGP global og:type values (https://ogp.me — verticals + no-vertical globals).
const OG_GLOBAL_TYPES = new Set([
  'website', 'article', 'book', 'profile', 'payment.link',
  'music.song', 'music.album', 'music.playlist', 'music.radio_station',
  'video.movie', 'video.episode', 'video.tv_show', 'video.other',
]);

// Widely supported de-facto types (Facebook commerce era) that are not OGP
// globals. Parseable in practice, so partial rather than invalid.
const OG_DEFACTO_TYPES = new Set([
  'product', 'place', 'restaurant.restaurant', 'business.business', 'product.item',
]);

function isPositiveInt(value: string): boolean {
  return /^\d+$/.test(value) && Number.parseInt(value, 10) >= 1;
}

function isIso8601(value: string): boolean {
  // Date with optional time component, per OGP DateTime (ISO 8601).
  if (!/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(value)) return false;
  return Number.isFinite(new Date(value).getTime());
}

function normalizeUrlForComparison(url: string): string {
  try {
    const parsed = new URL(url);
    const pathname = parsed.pathname.replace(/\/+$/, '') || '/';
    // Protocol intentionally ignored: og:url vs canonical http/https variance
    // is a hygiene nit, not an identity contradiction.
    return `${parsed.hostname.toLowerCase().replace(/^www\./, '')}${pathname}${parsed.search}`;
  } catch {
    return url.trim().toLowerCase().replace(/\/+$/, '');
  }
}

function checkHeadingHierarchy(sequence: Array<{ level: number; text: string }>): number {
  // Count violations where heading jumps more than 1 level (e.g., H1→H3)
  let violations = 0;
  for (let i = 1; i < sequence.length; i++) {
    const prev = sequence[i - 1].level;
    const curr = sequence[i].level;
    if (curr > prev + 1) {
      violations++;
    }
  }
  return violations;
}

function ev(
  family: SSFRFamily,
  key: string,
  value: unknown,
  status: SSFREvidenceStatus,
  source = 'scraper',
  confidence = 1.0,
  notes?: unknown
): SSFREvidenceItem {
  return { family, evidence_key: key, value, source, status, confidence, notes };
}

function present(v: unknown): SSFREvidenceStatus {
  if (v === null || v === undefined || v === '') return 'missing';
  if (typeof v === 'string' && v.trim().length === 0) return 'missing';
  if (typeof v === 'number' && v === 0) return 'missing';
  if (Array.isArray(v) && v.length === 0) return 'missing';
  return 'present';
}

function titleQuality(title: string | undefined): SSFREvidenceStatus {
  if (!title || title.trim().length === 0) return 'missing';
  if (title.length < 20 || title.length > 70) return 'partial';
  return 'present';
}

function metaDescQuality(desc: string | undefined): SSFREvidenceStatus {
  if (!desc || desc.trim().length === 0) return 'missing';
  if (desc.length < 50 || desc.length > 160) return 'partial';
  return 'present';
}

// ─── Extraction ─────────────────────────────────────────────────────────────

export function extractEvidenceFromScrape(scrape: ScrapeResult): SSFREvidenceItem[] {
  const d = scrape.data;
  const items: SSFREvidenceItem[] = [];

  // ════════ SOURCE family ════════
  // Source: identity, authority, authorship, structural identity

  // Organization schema
  const hasOrgSchema = d.structuredData?.uniqueTypes?.some(
    (t: string) => t.toLowerCase().includes('organization') || t.toLowerCase().includes('localbusiness')
  ) ?? false;
  items.push(ev('source', 'organization_schema', hasOrgSchema, hasOrgSchema ? 'present' : 'missing'));

  // sameAs / social verification
  const ldJsonItems: any[] = d.structuredData?.raw || [];
  const sameAsLinks: string[] = [];
  for (const item of ldJsonItems) {
    if (item && typeof item === 'object') {
      const raw = item as Record<string, unknown>;
      if (Array.isArray(raw.sameAs)) sameAsLinks.push(...(raw.sameAs as string[]));
      else if (typeof raw.sameAs === 'string') sameAsLinks.push(raw.sameAs);
    }
  }
  items.push(ev('source', 'same_as_links', sameAsLinks, sameAsLinks.length > 0 ? 'present' : 'missing'));

  // Author entity in structured data
  const hasAuthor = ldJsonItems.some((item: any) => {
    if (!item || typeof item !== 'object') return false;
    const raw = item as Record<string, unknown>;
    // Inline author property (e.g. Article.author, WebPage.author)
    if (raw.author && typeof raw.author === 'object') return true;
    // Standalone Person block counts as author entity
    const types = Array.isArray(raw['@type']) ? raw['@type'] : [raw['@type']];
    return types.some((t: unknown) => typeof t === 'string' && t.toLowerCase() === 'person');
  });
  items.push(ev('source', 'author_entity', hasAuthor, hasAuthor ? 'present' : 'missing'));

  // Canonical URL
  items.push(ev('source', 'canonical_url', d.canonical || null, present(d.canonical)));

  // robots.txt
  const robotsFetched = d.robots?.fetched ?? false;
  items.push(ev('source', 'robots_txt', robotsFetched, robotsFetched ? 'present' : 'missing'));

  // AI crawler access
  const crawlerAccess = d.aiCrawlerAccess || {};
  const allAllowed = Object.values(crawlerAccess).every(v => v === true);
  const someBlocked = Object.values(crawlerAccess).some(v => v === false);
  items.push(ev('source', 'ai_crawler_access', crawlerAccess,
    Object.keys(crawlerAccess).length === 0 ? 'missing' : someBlocked ? 'partial' : 'present',
    'scraper', allAllowed ? 1.0 : 0.5
  ));

  // llms.txt
  const llmsPresent = d.llmsTxt?.present ?? false;
  items.push(ev('source', 'llms_txt', llmsPresent, llmsPresent ? 'present' : 'missing'));

  // llms.txt depth — content quality beyond mere presence (items 4/12/13)
  const llmsParsed = d.llmsTxt?.parsed;
  items.push(ev('source', 'llms_txt_depth',
    llmsParsed
      ? { sections: llmsParsed.sectionCount, links: llmsParsed.linkCount, has_entity: llmsParsed.hasEntityInfo, has_qa: llmsParsed.hasQA }
      : null,
    llmsParsed && llmsParsed.sectionCount >= 2 && llmsParsed.hasEntityInfo ? 'present'
      : llmsParsed && (llmsParsed.sectionCount >= 1 || llmsParsed.linkCount >= 1) ? 'partial'
        : 'missing',
    'scraper',
    llmsParsed
      ? Math.min((llmsParsed.sectionCount + (llmsParsed.hasEntityInfo ? 2 : 0) + (llmsParsed.hasQA ? 1 : 0)) / 6, 1.0)
      : 0,
  ));

  // ai.txt, per-agent AI usage policy (training/inference/citation)
  const aiTxt = d.aiTxt;
  items.push(ev('source', 'ai_txt', aiTxt?.parsed ?? aiTxt?.present ?? false,
    aiTxt?.present ? 'present' : 'missing',
    'scraper', 1.0,
    aiTxt?.parsed ? { aiTraining: aiTxt.parsed.aiTraining, citationRequired: aiTxt.parsed.citationRequired } : undefined
  ));

  // content-signals.txt, Content Signals declaration (search/ai-input/ai-train)
  const cs = d.contentSignals;
  items.push(ev('source', 'content_signals', cs?.signals ?? cs?.present ?? false,
    cs?.present ? 'present' : 'missing',
    'scraper', 1.0,
    cs?.signals ? { ...cs.signals } : undefined
  ));

  // Cloudflare Markdown for Agents — edge HTML→Markdown conversion support
  const cfMd = d.cfMarkdownAgents;
  items.push(ev('source', 'cf_markdown_agents', cfMd?.supported ?? false,
    cfMd?.supported ? 'present' : 'missing',
    'scraper', 1.0,
    cfMd?.supported ? {
      contentSignal: cfMd.contentSignalHeader,
      aiTrain: cfMd.signals?.aiTrain,
      aiInput: cfMd.signals?.aiInput,
      markdownTokens: cfMd.markdownTokens,
      jsonLdPreserved: cfMd.jsonLdPreserved,
    } : undefined
  ));

  // ════════ SIGNAL family ════════
  // Signal: structural markers, schema consistency, meta coherence

  // Title tag
  items.push(ev('signal', 'title_tag', d.title, titleQuality(d.title)));

  // Meta description
  items.push(ev('signal', 'meta_description', d.meta?.description, metaDescQuality(d.meta?.description)));

  // OG tags
  const hasOgTitle = !!d.meta?.ogTitle;
  const hasOgDesc = !!d.meta?.ogDescription;
  const hasOgImage = !!d.meta?.ogImage;
  const ogComplete = hasOgTitle && hasOgDesc && hasOgImage;
  items.push(ev('signal', 'og_tags', { title: hasOgTitle, description: hasOgDesc, image: hasOgImage },
    ogComplete ? 'present' : (hasOgTitle || hasOgDesc) ? 'partial' : 'missing'
  ));

  // og:type — OGP spec: an unmarked page is *treated as* og:type=website by
  // consumers, so omitting it on an article/product page silently misclassifies
  // the entity in every graph that ingests it.
  const ogType = (d.meta?.ogType || '').trim().toLowerCase();
  if (!ogType) {
    items.push(ev('signal', 'og_type', null, 'missing', 'scraper', 1.0,
      { warning: 'No og:type declared. Consumers default this page to "website", which misclassifies non-generic pages.' }
    ));
  } else if (OG_GLOBAL_TYPES.has(ogType) || ogType.includes(':')) {
    // Spec global type, or a user-defined CURIE (namespace:type per spec).
    items.push(ev('signal', 'og_type', ogType, 'present'));
  } else if (OG_DEFACTO_TYPES.has(ogType)) {
    items.push(ev('signal', 'og_type', ogType, 'partial', 'scraper', 0.8,
      { warning: `og:type "${ogType}" is widely supported but not an OGP global type.` }
    ));
  } else {
    items.push(ev('signal', 'og_type', ogType, 'invalid', 'scraper', 1.0,
      { warning: `og:type "${ogType}" is not an OGP global type and not a namespaced CURIE. Parsers will not recognize it.` }
    ));
  }

  // og:url vs canonical — two machine-readable identity claims about the page.
  // When they disagree, that is an entity contradiction, not a technicality.
  const ogUrl = (d.meta?.ogUrl || '').trim();
  const canonicalUrl = (d.canonical || '').trim();
  if (!ogUrl) {
    items.push(ev('signal', 'og_url_consistency', null, 'missing'));
  } else if (!canonicalUrl) {
    items.push(ev('signal', 'og_url_consistency', { ogUrl }, 'partial', 'scraper', 0.7,
      { warning: 'og:url declared but no canonical link to corroborate it.' }
    ));
  } else if (normalizeUrlForComparison(ogUrl) === normalizeUrlForComparison(canonicalUrl)) {
    items.push(ev('signal', 'og_url_consistency', { ogUrl, canonical: canonicalUrl }, 'present'));
  } else {
    items.push(ev('signal', 'og_url_consistency', { ogUrl, canonical: canonicalUrl }, 'invalid', 'scraper', 1.0,
      { warning: `og:url (${ogUrl}) and canonical (${canonicalUrl}) disagree about this page's identity.` }
    ));
  }

  // og:image structured quality — og:image:alt is the only image description a
  // text-only consumer sees; width/height is what prevents blank-card first shares.
  const ogImageAlt = (d.meta?.ogImageAlt || '').trim();
  const ogImageWidth = (d.meta?.ogImageWidth || '').trim();
  const ogImageHeight = (d.meta?.ogImageHeight || '').trim();
  if (!hasOgImage) {
    items.push(ev('signal', 'og_image_quality', null, 'missing'));
  } else {
    const widthValid = !ogImageWidth || isPositiveInt(ogImageWidth);
    const heightValid = !ogImageHeight || isPositiveInt(ogImageHeight);
    const hasDims = isPositiveInt(ogImageWidth) && isPositiveInt(ogImageHeight);
    const detail = { image: d.meta?.ogImage, alt: ogImageAlt || null, width: ogImageWidth || null, height: ogImageHeight || null };
    if (!widthValid || !heightValid) {
      items.push(ev('signal', 'og_image_quality', detail, 'invalid', 'scraper', 1.0,
        { warning: 'og:image:width/height declared but not parseable as positive integers (OGP requires Integer).' }
      ));
    } else if (ogImageAlt && hasDims) {
      items.push(ev('signal', 'og_image_quality', detail, 'present'));
    } else {
      const gaps: string[] = [];
      if (!ogImageAlt) gaps.push('og:image:alt missing (no image description for text-only consumers)');
      if (!hasDims) gaps.push('og:image:width/height missing (risks blank card on first share)');
      items.push(ev('signal', 'og_image_quality', detail, 'partial', 'scraper', 0.9, { warning: gaps.join('; ') }));
    }
  }

  // article:published_time / article:modified_time — how AI engines date content.
  // Ledger-only diagnostic: emitted when the page claims to be an article or
  // carries date tags; intentionally NOT in CATEGORY_EVIDENCE_KEYS so generic
  // homepages are not zero-penalized for a type-specific property.
  const publishedTime = (d.meta?.articlePublishedTime || '').trim();
  const modifiedTime = (d.meta?.articleModifiedTime || '').trim();
  if (ogType === 'article' || publishedTime || modifiedTime) {
    const publishedValid = publishedTime ? isIso8601(publishedTime) : null;
    const modifiedValid = modifiedTime ? isIso8601(modifiedTime) : null;
    const detail = { publishedTime: publishedTime || null, modifiedTime: modifiedTime || null };
    if (publishedValid === false || modifiedValid === false) {
      items.push(ev('signal', 'article_dates', detail, 'invalid', 'scraper', 1.0,
        { warning: 'article date tags present but not valid ISO 8601 — parsers extract noise.' }
      ));
    } else if (publishedValid && modifiedValid) {
      items.push(ev('signal', 'article_dates', detail, 'present'));
    } else if (publishedValid || modifiedValid) {
      items.push(ev('signal', 'article_dates', detail, 'partial', 'scraper', 0.9,
        { warning: publishedValid ? 'article:modified_time missing — freshness unverifiable.' : 'article:published_time missing — publication date unverifiable.' }
      ));
    } else {
      items.push(ev('signal', 'article_dates', detail, 'missing', 'scraper', 1.0,
        { warning: 'og:type=article with no article:published_time / article:modified_time. AI engines read missing dates as unverifiable freshness.' }
      ));
    }
  }

  // JSON-LD count
  const jsonLdCount = d.structuredData?.uniqueTypes?.length ?? 0;
  items.push(ev('signal', 'json_ld_schemas', d.structuredData?.uniqueTypes || [], jsonLdCount > 0 ? 'present' : 'missing'));

  // FAQ schema
  const hasFaq = d.structuredData?.uniqueTypes?.some((t: string) => t.toLowerCase().includes('faqpage')) ?? false;
  items.push(ev('signal', 'faq_schema', hasFaq, hasFaq ? 'present' : 'missing'));

  // H1 heading
  const h1s = d.headings?.h1 || [];
  items.push(ev('signal', 'h1_heading', h1s,
    h1s.length === 1 ? 'present' : h1s.length === 0 ? 'missing' : 'partial',
    'scraper', h1s.length === 1 ? 1.0 : 0.5,
    h1s.length > 1 ? { warning: 'Multiple H1 tags detected' } : undefined
  ));

  // Heading hierarchy — deterministic status + continuous score reflecting
  // actual page state. Previously this defaulted to 'partial' whenever h1=0,
  // making a page with NO headings score the same as a slightly-broken page.
  const h2s = d.headings?.h2 || [];
  const h3s = d.headings?.h3 || [];
  const sequence = d.headings?.sequence || [];

  const violations = sequence.length > 0 ? checkHeadingHierarchy(sequence) : 0;
  const firstHeadingLevel = sequence[0]?.level ?? null;
  const h1StartsDom = firstHeadingLevel === 1;

  let hierarchyStatus: SSFREvidenceStatus;
  let hierarchyWarning: string | undefined;
  // Continuous 0–100 score, persisted in `value` so the audit worker can roll
  // it up without re-bucketing via the 3-stop status mapping.
  let hierarchyScore = 0;

  if (h1s.length === 0) {
    hierarchyStatus = 'missing';
    hierarchyWarning = 'No H1 on the page. AI engines have no anchor for the page topic.';
    hierarchyScore = 0;
  } else if (h1s.length > 1) {
    hierarchyStatus = 'partial';
    hierarchyWarning = `Multiple H1 tags (${h1s.length}). Use exactly one H1 stating the page topic.`;
    hierarchyScore = Math.max(20, 50 - (h1s.length - 1) * 10);
  } else {
    // Exactly one H1. Quality now depends on subsection coverage + DOM order +
    // level-jump violations.
    let score = 60; // baseline for "one clean H1"
    if (h2s.length >= 2) score += 15;
    else if (h2s.length === 1) score += 7;
    if (h3s.length >= 2) score += 10;
    else if (h3s.length === 1) score += 5;
    if (sequence.length > 0 && h1StartsDom) score += 10;
    score -= Math.min(40, violations * 10);
    score = Math.max(0, Math.min(100, score));
    hierarchyScore = score;

    if (score >= 85) {
      hierarchyStatus = 'present';
    } else {
      hierarchyStatus = 'partial';
      if (sequence.length > 0 && !h1StartsDom) {
        hierarchyWarning = `First heading is H${firstHeadingLevel}, not H1.`;
      } else if (violations > 0) {
        hierarchyWarning = `Heading hierarchy skips levels (e.g. H1→H3). Found ${violations} violation(s).`;
      } else if (h2s.length < 2) {
        hierarchyWarning = `H1 present but only ${h2s.length} H2 subsection(s). Add 2+ descriptive H2s for AI chunking.`;
      }
    }
  }

  items.push(ev('signal', 'heading_hierarchy',
    {
      h1: h1s.length,
      h2: h2s.length,
      h3: h3s.length,
      sequenceLength: sequence.length,
      firstHeadingLevel,
      levelJumpViolations: violations,
      score: hierarchyScore,
    },
    hierarchyStatus,
    'scraper',
    hierarchyStatus === 'present' ? 1.0 : 0.5,
    hierarchyWarning ? { warning: hierarchyWarning } : undefined
  ));

  // Sitemap
  const sitemapPresent = d.sitemap?.present ?? false;
  items.push(ev('signal', 'sitemap', d.sitemap, sitemapPresent ? 'present' : 'missing'));

  // Sitemap freshness + quality — agent-aware coverage (item 9)
  const sitemapUrlCount = d.sitemap?.urlCount ?? 0;
  const sitemapHasLastmod = d.sitemap?.hasLastmod ?? false;
  const sitemapFreshestMod = d.sitemap?.freshestMod;
  const sitemapAgeDays = sitemapFreshestMod
    ? Math.floor((Date.now() - new Date(sitemapFreshestMod).getTime()) / 86400000)
    : null;
  items.push(ev('signal', 'sitemap_freshness',
    { url_count: sitemapUrlCount, has_lastmod: sitemapHasLastmod, freshest_mod: sitemapFreshestMod, age_days: sitemapAgeDays },
    sitemapPresent && sitemapHasLastmod && sitemapAgeDays !== null && sitemapAgeDays <= 30 ? 'present'
      : sitemapPresent && sitemapUrlCount > 0 ? 'partial'
        : 'missing',
    'scraper',
    sitemapAgeDays !== null && sitemapAgeDays <= 30 ? 1.0 : sitemapPresent ? 0.5 : 0,
  ));

  // Language tag
  items.push(ev('signal', 'lang_attribute', d.lang, present(d.lang)));

  // Twitter card
  items.push(ev('signal', 'twitter_card', d.meta?.twitterCard, present(d.meta?.twitterCard)));

  // ════════ FACT family ════════
  // Fact: content depth, information gain, factual indicators

  // Word count
  const wc = d.wordCount ?? 0;
  items.push(ev('fact', 'word_count', wc,
    wc >= 800 ? 'present' : wc >= 300 ? 'partial' : 'missing',
    'scraper', Math.min(wc / 800, 1.0)
  ));

  // Question headings
  const qh2 = d.questionH2Count ?? 0;
  items.push(ev('fact', 'question_headings', { count: qh2, items: d.questionH2s || [] },
    qh2 >= 3 ? 'present' : qh2 >= 1 ? 'partial' : 'missing'
  ));

  // TL;DR / summary block
  items.push(ev('fact', 'tldr_block', { present: d.hasTldr ?? false, position: d.tldrPosition, text: d.tldrText },
    d.hasTldr ? 'present' : 'missing'
  ));

  // Image count + alt text coverage
  const totalImages = d.images ?? 0;
  const withAlt = d.imagesWithAlt ?? 0;
  const altCoverage = totalImages > 0 ? withAlt / totalImages : 0;
  items.push(ev('fact', 'image_alt_coverage', { total: totalImages, with_alt: withAlt, coverage: altCoverage },
    altCoverage >= 0.9 ? 'present' : altCoverage >= 0.5 ? 'partial' : totalImages === 0 ? 'missing' : 'invalid'
  ));

  // Internal links
  const intLinks = d.links?.internal ?? 0;
  items.push(ev('fact', 'internal_links', intLinks,
    intLinks >= 3 ? 'present' : intLinks >= 1 ? 'partial' : 'missing'
  ));

  // Internal link quality — descriptive anchor ratio + content-link distribution (item 3)
  const anchorRatio = d.links?.descriptiveAnchorRatio ?? 0;
  const contentAnchors = (d.links?.internalAnchors ?? []).filter((a) => a.context === 'content');
  items.push(ev('fact', 'internal_link_quality',
    { descriptive_ratio: anchorRatio, content_anchors: contentAnchors.length, total: intLinks },
    anchorRatio >= 0.5 && intLinks >= 5 ? 'present'
      : anchorRatio >= 0.3 || intLinks >= 3 ? 'partial'
        : 'missing',
    'scraper', anchorRatio > 0 ? anchorRatio : 0,
  ));

  // Documentation depth — /docs, /help, /faq, /api pages linked from site (item 6)
  const docAnchors = (d.links?.internalAnchors ?? []).filter((a) =>
    /\/(docs?|help|faq|support|api|guide|tutorial|reference|knowledge(-base)?)\b/i.test(a.href),
  );
  items.push(ev('fact', 'docs_depth',
    { doc_links_found: docAnchors.length, examples: docAnchors.slice(0, 3).map((a) => a.href) },
    docAnchors.length >= 3 ? 'present' : docAnchors.length >= 1 ? 'partial' : 'missing',
  ));

  // Content export paths — RSS/feed/JSON API export for agent consumption (item 12)
  const exportAnchors = (d.links?.internalAnchors ?? []).filter((a) =>
    /\/(feed|rss|atom)\b/i.test(a.href) || /\.(xml|json)$/.test(a.href),
  );
  items.push(ev('source', 'content_export',
    { export_paths: exportAnchors.slice(0, 5).map((a) => a.href) },
    exportAnchors.length >= 1 ? 'present' : 'missing',
  ));

  // Agent routing — MCP endpoint, agent skill manifest, .well-known agent paths (item 15)
  const agentAnchors = (d.links?.internalAnchors ?? []).filter((a) =>
    /\/(mcp|\.well-known\/(mcp|agent[-_]skills?|agent)|copilot)\b/i.test(a.href),
  );
  const hasWellKnownAgent = agentAnchors.some((a) => /\.well-known/i.test(a.href));
  items.push(ev('source', 'agent_routing',
    { agent_paths: agentAnchors.slice(0, 3).map((a) => a.href), has_well_known: hasWellKnownAgent },
    hasWellKnownAgent ? 'present' : agentAnchors.length >= 1 ? 'partial' : 'missing',
  ));

  // Retrieval chunk quality — avg words-per-section estimate (item 13)
  // Heading tags define natural chunk boundaries; 150–600 words/section is
  // optimal for vector retrieval (context window headroom without dilution).
  const sectionCount = h2s.length + h3s.length + (h1s.length > 0 ? 1 : 0);
  const avgWordsPerSection = sectionCount > 0 ? Math.round(wc / sectionCount) : wc;
  items.push(ev('fact', 'chunk_quality',
    { avg_words_per_section: avgWordsPerSection, section_count: sectionCount, total_words: wc },
    avgWordsPerSection >= 150 && avgWordsPerSection <= 600 ? 'present'
      : avgWordsPerSection > 0 && avgWordsPerSection <= 1200 ? 'partial'
        : 'missing',
    'scraper',
    avgWordsPerSection >= 150 && avgWordsPerSection <= 600 ? 1.0
      : avgWordsPerSection > 0 ? 0.5 : 0,
  ));

  // External links
  const extLinks = d.links?.external ?? 0;
  items.push(ev('fact', 'external_links', extLinks,
    extLinks >= 2 ? 'present' : extLinks >= 1 ? 'partial' : 'missing'
  ));

  // ════════ RELATIONSHIP family ════════
  // Relationship: citation anchors, cross-referencing, proof claims

  // Hreflang (internationalization)
  const hreflang = d.hreflang || [];
  items.push(ev('relationship', 'hreflang', hreflang, hreflang.length > 0 ? 'present' : 'missing'));

  // Structured data depth (multiple schema types = relationship signals)
  const schemaTypes = d.structuredData?.uniqueTypes || [];
  items.push(ev('relationship', 'schema_depth', schemaTypes,
    schemaTypes.length >= 3 ? 'present' : schemaTypes.length >= 1 ? 'partial' : 'missing'
  ));

  // Link ratio (internal vs external balance)
  const totalLinks = intLinks + extLinks;
  const linkDiversity = totalLinks > 0 ? Math.min(intLinks, extLinks) / totalLinks : 0;
  items.push(ev('relationship', 'link_diversity', { internal: intLinks, external: extLinks, ratio: linkDiversity },
    linkDiversity >= 0.15 ? 'present' : linkDiversity > 0 ? 'partial' : 'missing'
  ));

  // LCP / performance
  const lcpMs = d.lcpMs ?? 0;
  const loadMs = d.pageLoadMs ?? 0;
  items.push(ev('relationship', 'performance', { lcp_ms: lcpMs, page_load_ms: loadMs },
    lcpMs > 0 && lcpMs < 2500 ? 'present' : lcpMs > 0 && lcpMs < 4000 ? 'partial' : lcpMs > 0 ? 'invalid' : 'missing',
    'scraper', lcpMs > 0 ? Math.max(0, 1.0 - (lcpMs - 1000) / 5000) : 0
  ));

  return items;
}

/**
 * Enrich evidence with AI analysis output - adds fact/relationship items
 * that can only be determined after the AI pipeline runs.
 */
export function enrichEvidenceFromAnalysis(
  existing: SSFREvidenceItem[],
  analysis: AnalysisResponse
): SSFREvidenceItem[] {
  const items = [...existing];

  // Recommendation evidence coverage (from AI pipeline)
  const evidenceSummary = analysis.recommendation_evidence_summary;
  if (evidenceSummary) {
    items.push(ev('fact', 'recommendation_evidence_coverage',
      { coverage_pct: evidenceSummary.evidence_coverage_percent, integrity_pct: evidenceSummary.evidence_ref_integrity_percent },
      evidenceSummary.evidence_coverage_percent >= 80 ? 'present' : evidenceSummary.evidence_coverage_percent >= 50 ? 'partial' : 'missing',
      'ai_pipeline', evidenceSummary.evidence_coverage_percent / 100
    ));
  }

  // GEO signal profile (if computed)
  const geo = analysis.geo_signal_profile;
  if (geo) {
    items.push(ev('source', 'geo_source_verified', geo.source_verified, geo.source_verified ? 'present' : 'missing', 'ai_pipeline'));
    items.push(ev('signal', 'geo_signal_consistent', geo.signal_consistent, geo.signal_consistent ? 'present' : 'missing', 'ai_pipeline'));
    items.push(ev('fact', 'geo_fact_unique', geo.fact_unique, geo.fact_unique ? 'present' : 'missing', 'ai_pipeline'));
    items.push(ev('relationship', 'geo_relationship_anchored', geo.relationship_anchored, geo.relationship_anchored ? 'present' : 'missing', 'ai_pipeline'));
    items.push(ev('fact', 'information_gain', geo.information_gain,
      geo.information_gain === 'unique' ? 'present' : geo.information_gain === 'standard' ? 'partial' : 'missing',
      'ai_pipeline'
    ));
  }

  // Contradiction report
  const contradictions = analysis.contradiction_report;
  if (contradictions) {
    items.push(ev('relationship', 'contradiction_status', contradictions.status,
      contradictions.status === 'clean' ? 'present' : contradictions.status === 'attention' ? 'partial' : 'invalid',
      'ai_pipeline', contradictions.status === 'clean' ? 1.0 : contradictions.blocker_count > 0 ? 0.2 : 0.5
    ));
  }

  // Category grades
  if (analysis.category_grades && analysis.category_grades.length > 0) {
    for (const grade of analysis.category_grades) {
      items.push(ev('fact', `category_grade_${grade.label.toLowerCase().replace(/\s+/g, '_')}`,
        { grade: grade.grade, score: grade.score },
        grade.score >= 70 ? 'present' : grade.score >= 40 ? 'partial' : 'invalid',
        'ai_pipeline', grade.score / 100
      ));
    }
  }

  return items;
}
