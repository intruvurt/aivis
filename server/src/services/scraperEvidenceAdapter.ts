/**
 * Scraper Evidence Adapter — bridges existing scraper to evidence pipeline
 *
 * This adapter converts the existing ScrapeResult into the new Evidence<T> format
 * without breaking the existing pipeline. It wraps each signal extraction in an
 * Evidence<T> object that preserves raw values, normalized values, provenance,
 * and confidence.
 *
 * Usage:
 *   const evidenceResult = await scrapeEvidence(url);
 *   const legacyResult = toLegacyTierSignalResult(evidenceResult);
 *   return legacyResult;
 */

import type {
  ScraperEvidence as Evidence,
  EvidenceStatus,
  SignalType,
  FieldResolution,
  JsonLdNode,
  SemanticExtraction,
  SitemapUrl,
  PageIdentity,
  AccuracyGates,
  ScrapeStage,
  StageResult,
  TierSignalScrapeResult,
  EvidencePipelineResult,
} from '@aivis/shared-types';
import type { ScrapeResult } from './scraper.js';
import { randomUUID } from 'crypto';

// ---------------------------------------------------------------------------
// Helper: create Evidence<T> from raw value
// ---------------------------------------------------------------------------

function createEvidence<T>(
  status: EvidenceStatus,
  value: T | undefined,
  rawValue: string | undefined,
  sourceUrl: string,
  sourceType: Evidence<unknown>['sourceType'],
  locator: string | undefined,
  capturedAt: string,
  extractorVersion: string,
  confidence: number,
  warnings: string[],
  contentHash?: string,
): Evidence<T> {
  return {
    status,
    value,
    rawValue,
    sourceUrl,
    sourceType,
    locator,
    capturedAt,
    extractorVersion,
    confidence,
    warnings,
    contentHash,
  };
}

// ---------------------------------------------------------------------------
// Helper: determine evidence status from value presence
// ---------------------------------------------------------------------------

function determineStatus(value: unknown, rawValue: string | undefined): EvidenceStatus {
  if (value === undefined || value === null || value === '') {
    return rawValue ? 'invalid' : 'absent_confirmed';
  }
  return 'present';
}

// ---------------------------------------------------------------------------
// Helper: compute content hash (simplified)
// ---------------------------------------------------------------------------

function computeContentHash(content: string): string {
  // Simple hash for now — in production, use crypto.createHash('sha256')
  let hash = 0;
  for (let i = 0; i < content.length; i++) {
    const char = content.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return `hash_${Math.abs(hash).toString(16)}`;
}

// ---------------------------------------------------------------------------
// Convert ScrapeResult to EvidencePipelineResult
// ---------------------------------------------------------------------------

export function convertToEvidencePipeline(
  scrapeResult: ScrapeResult,
  correlationId: string,
  tier: string,
  stages: StageResult[],
  attemptedMethods: string[],
  candidateCount: number,
  thinHttpAvailable: boolean,
  totalElapsedMs: number,
): EvidencePipelineResult {
  const now = new Date().toISOString();
  const data = scrapeResult.data;
  const sourceUrl = scrapeResult.url;

  // Create evidence for each signal type
  const signals: Record<SignalType, Evidence<unknown>> = {
    html_title: createEvidence(
      determineStatus(data.title, data.title),
      data.title,
      data.title,
      sourceUrl,
      'html',
      'title',
      now,
      'scraper-v1',
      data.title ? 0.9 : 0,
      [],
    ),
    h1: createEvidence(
      determineStatus(data.headings?.h1?.[0], data.headings?.h1?.[0]),
      data.headings?.h1?.[0],
      data.headings?.h1?.[0],
      sourceUrl,
      'html',
      'h1',
      now,
      'scraper-v1',
      data.headings?.h1?.[0] ? 0.9 : 0,
      [],
    ),
    h2: createEvidence(
      determineStatus(data.headings?.h2?.[0], data.headings?.h2?.[0]),
      data.headings?.h2?.[0],
      data.headings?.h2?.[0],
      sourceUrl,
      'html',
      'h2',
      now,
      'scraper-v1',
      data.headings?.h2?.[0] ? 0.8 : 0,
      [],
    ),
    h3: createEvidence(
      determineStatus(data.headings?.h3?.[0], data.headings?.h3?.[0]),
      data.headings?.h3?.[0],
      data.headings?.h3?.[0],
      sourceUrl,
      'html',
      'h3',
      now,
      'scraper-v1',
      data.headings?.h3?.[0] ? 0.7 : 0,
      [],
    ),
    meta_description: createEvidence(
      determineStatus(data.meta?.description, data.meta?.description),
      data.meta?.description,
      data.meta?.description,
      sourceUrl,
      'meta',
      'meta[name="description"]',
      now,
      'scraper-v1',
      data.meta?.description ? 0.9 : 0,
      [],
    ),
    canonical: createEvidence(
      determineStatus(data.canonical, data.canonical),
      data.canonical,
      data.canonical,
      sourceUrl,
      'html',
      'link[rel="canonical"]',
      now,
      'scraper-v1',
      data.canonical ? 0.9 : 0,
      [],
    ),
    robots_directives: createEvidence(
      determineStatus(data.robots?.fetched, data.robots?.raw),
      data.robots?.fetched ? data.robots : undefined,
      data.robots?.raw,
      sourceUrl,
      'http_header',
      'robots.txt',
      now,
      'scraper-v1',
      data.robots?.fetched ? 0.8 : 0,
      [],
    ),
    og_title: createEvidence(
      determineStatus(data.meta?.ogTitle, data.meta?.ogTitle),
      data.meta?.ogTitle,
      data.meta?.ogTitle,
      sourceUrl,
      'meta',
      'meta[property="og:title"]',
      now,
      'scraper-v1',
      data.meta?.ogTitle ? 0.8 : 0,
      [],
    ),
    og_description: createEvidence(
      determineStatus(data.meta?.ogDescription, data.meta?.ogDescription),
      data.meta?.ogDescription,
      data.meta?.ogDescription,
      sourceUrl,
      'meta',
      'meta[property="og:description"]',
      now,
      'scraper-v1',
      data.meta?.ogDescription ? 0.8 : 0,
      [],
    ),
    og_image: createEvidence(
      determineStatus(data.meta?.ogImage, data.meta?.ogImage),
      data.meta?.ogImage,
      data.meta?.ogImage,
      sourceUrl,
      'meta',
      'meta[property="og:image"]',
      now,
      'scraper-v1',
      data.meta?.ogImage ? 0.7 : 0,
      [],
    ),
    og_url: createEvidence(
      determineStatus(data.meta?.ogUrl, data.meta?.ogUrl),
      data.meta?.ogUrl,
      data.meta?.ogUrl,
      sourceUrl,
      'meta',
      'meta[property="og:url"]',
      now,
      'scraper-v1',
      data.meta?.ogUrl ? 0.8 : 0,
      [],
    ),
    og_type: createEvidence(
      determineStatus(data.meta?.ogType, data.meta?.ogType),
      data.meta?.ogType,
      data.meta?.ogType,
      sourceUrl,
      'meta',
      'meta[property="og:type"]',
      now,
      'scraper-v1',
      data.meta?.ogType ? 0.7 : 0,
      [],
    ),
    twitter_card: createEvidence(
      determineStatus(data.meta?.twitterCard, data.meta?.twitterCard),
      data.meta?.twitterCard,
      data.meta?.twitterCard,
      sourceUrl,
      'meta',
      'meta[name="twitter:card"]',
      now,
      'scraper-v1',
      data.meta?.twitterCard ? 0.7 : 0,
      [],
    ),
    twitter_title: createEvidence(
      determineStatus(data.meta?.twitterTitle, data.meta?.twitterTitle),
      data.meta?.twitterTitle,
      data.meta?.twitterTitle,
      sourceUrl,
      'meta',
      'meta[name="twitter:title"]',
      now,
      'scraper-v1',
      data.meta?.twitterTitle ? 0.7 : 0,
      [],
    ),
    twitter_description: createEvidence(
      determineStatus(data.meta?.twitterDescription, data.meta?.twitterDescription),
      data.meta?.twitterDescription,
      data.meta?.twitterDescription,
      sourceUrl,
      'meta',
      'meta[name="twitter:description"]',
      now,
      'scraper-v1',
      data.meta?.twitterDescription ? 0.7 : 0,
      [],
    ),
    json_ld: createEvidence(
      determineStatus(data.structuredData?.jsonLdCount, data.structuredData?.raw ? JSON.stringify(data.structuredData.raw) : undefined),
      data.structuredData?.raw,
      data.structuredData?.raw ? JSON.stringify(data.structuredData.raw) : undefined,
      sourceUrl,
      'json_ld',
      'script[type="application/ld+json"]',
      now,
      'scraper-v1',
      (data.structuredData?.jsonLdCount || 0) > 0 ? 0.9 : 0,
      [],
    ),
    sitemap: createEvidence(
      determineStatus(data.sitemap?.present, data.sitemap?.present ? 'present' : undefined),
      data.sitemap,
      data.sitemap?.present ? 'present' : undefined,
      sourceUrl,
      'sitemap',
      'sitemap.xml',
      now,
      'scraper-v1',
      data.sitemap?.present ? 0.8 : 0,
      [],
    ),
    http_headers: createEvidence(
      determineStatus(data.robots?.fetched, data.robots?.raw),
      data.robots,
      data.robots?.raw,
      sourceUrl,
      'http_header',
      'response-headers',
      now,
      'scraper-v1',
      data.robots?.fetched ? 0.7 : 0,
      [],
    ),
    llms_txt: createEvidence(
      determineStatus(data.llmsTxt?.present, data.llmsTxt?.raw),
      data.llmsTxt,
      data.llmsTxt?.raw,
      sourceUrl,
      'http_header',
      '/llms.txt',
      now,
      'scraper-v1',
      data.llmsTxt?.present ? 0.8 : 0,
      [],
    ),
    ai_txt: createEvidence(
      determineStatus(data.aiTxt?.present, data.aiTxt?.raw),
      data.aiTxt,
      data.aiTxt?.raw,
      sourceUrl,
      'http_header',
      '/ai.txt',
      now,
      'scraper-v1',
      data.aiTxt?.present ? 0.8 : 0,
      [],
    ),
    content_signals: createEvidence(
      determineStatus(data.contentSignals?.present, data.contentSignals?.raw),
      data.contentSignals,
      data.contentSignals?.raw,
      sourceUrl,
      'http_header',
      '/content-signals.txt',
      now,
      'scraper-v1',
      data.contentSignals?.present ? 0.8 : 0,
      [],
    ),
    cf_markdown_agents: createEvidence(
      determineStatus(data.cfMarkdownAgents?.supported, data.cfMarkdownAgents?.contentSignalHeader),
      data.cfMarkdownAgents,
      data.cfMarkdownAgents?.contentSignalHeader,
      sourceUrl,
      'http_header',
      'Accept: text/markdown',
      now,
      'scraper-v1',
      data.cfMarkdownAgents?.supported ? 0.9 : 0,
      [],
    ),
    word_count: createEvidence(
      determineStatus(data.wordCount, data.wordCount?.toString()),
      data.wordCount,
      data.wordCount?.toString(),
      sourceUrl,
      'html',
      'body',
      now,
      'scraper-v1',
      (data.wordCount || 0) >= 50 ? 0.9 : 0.3,
      [],
    ),
    language: createEvidence(
      determineStatus(data.lang, data.lang),
      data.lang,
      data.lang,
      sourceUrl,
      'html',
      'html[lang]',
      now,
      'scraper-v1',
      data.lang ? 0.8 : 0,
      [],
    ),
    hreflang: createEvidence(
      determineStatus(data.hreflang?.length, data.hreflang?.join(',')),
      data.hreflang,
      data.hreflang?.join(','),
      sourceUrl,
      'html',
      'link[rel="alternate"][hreflang]',
      now,
      'scraper-v1',
      (data.hreflang?.length || 0) > 0 ? 0.7 : 0,
      [],
    ),
    internal_links: createEvidence(
      determineStatus(data.links?.internal, data.links?.internal?.toString()),
      data.links?.internal,
      data.links?.internal?.toString(),
      sourceUrl,
      'html',
      'a[href]',
      now,
      'scraper-v1',
      (data.links?.internal || 0) > 0 ? 0.8 : 0,
      [],
    ),
    external_links: createEvidence(
      determineStatus(data.links?.external, data.links?.external?.toString()),
      data.links?.external,
      data.links?.external?.toString(),
      sourceUrl,
      'html',
      'a[href]',
      now,
      'scraper-v1',
      (data.links?.external || 0) > 0 ? 0.7 : 0,
      [],
    ),
    images: createEvidence(
      determineStatus(data.images, data.images?.toString()),
      data.images,
      data.images?.toString(),
      sourceUrl,
      'html',
      'img',
      now,
      'scraper-v1',
      (data.images || 0) > 0 ? 0.7 : 0,
      [],
    ),
    images_with_alt: createEvidence(
      determineStatus(data.imagesWithAlt, data.imagesWithAlt?.toString()),
      data.imagesWithAlt,
      data.imagesWithAlt?.toString(),
      sourceUrl,
      'html',
      'img[alt]',
      now,
      'scraper-v1',
      (data.imagesWithAlt || 0) > 0 ? 0.7 : 0,
      [],
    ),
    structured_data: createEvidence(
      determineStatus(data.structuredData?.jsonLdCount, data.structuredData?.raw ? JSON.stringify(data.structuredData.raw) : undefined),
      data.structuredData,
      data.structuredData?.raw ? JSON.stringify(data.structuredData.raw) : undefined,
      sourceUrl,
      'json_ld',
      'script[type="application/ld+json"]',
      now,
      'scraper-v1',
      (data.structuredData?.jsonLdCount || 0) > 0 ? 0.9 : 0,
      [],
    ),
    microdata: createEvidence(
      determineStatus(data.structuredData?.microdata?.length, data.structuredData?.microdata ? JSON.stringify(data.structuredData.microdata) : undefined),
      data.structuredData?.microdata,
      data.structuredData?.microdata ? JSON.stringify(data.structuredData.microdata) : undefined,
      sourceUrl,
      'html',
      '[itemscope]',
      now,
      'scraper-v1',
      (data.structuredData?.microdata?.length || 0) > 0 ? 0.8 : 0,
      [],
    ),
    rdfa: createEvidence(
      determineStatus(data.structuredData?.rdfa?.length, data.structuredData?.rdfa ? JSON.stringify(data.structuredData.rdfa) : undefined),
      data.structuredData?.rdfa,
      data.structuredData?.rdfa ? JSON.stringify(data.structuredData.rdfa) : undefined,
      sourceUrl,
      'html',
      '[property]',
      now,
      'scraper-v1',
      (data.structuredData?.rdfa?.length || 0) > 0 ? 0.7 : 0,
      [],
    ),
    question_h2s: createEvidence(
      determineStatus(data.questionH2Count, data.questionH2s?.join(',')),
      data.questionH2s,
      data.questionH2s?.join(','),
      sourceUrl,
      'html',
      'h2',
      now,
      'scraper-v1',
      (data.questionH2Count || 0) > 0 ? 0.8 : 0,
      [],
    ),
    tldr: createEvidence(
      determineStatus(data.hasTldr, data.tldrText),
      data.tldrText,
      data.tldrText,
      sourceUrl,
      'html',
      'body',
      now,
      'scraper-v1',
      data.hasTldr ? 0.7 : 0,
      [],
    ),
    lcp_ms: createEvidence(
      determineStatus(data.lcpMs, data.lcpMs?.toString()),
      data.lcpMs,
      data.lcpMs?.toString(),
      sourceUrl,
      'html',
      'PerformanceObserver',
      now,
      'scraper-v1',
      (data.lcpMs || 0) > 0 ? 0.8 : 0,
      [],
    ),
    page_load_ms: createEvidence(
      determineStatus(data.pageLoadMs, data.pageLoadMs?.toString()),
      data.pageLoadMs,
      data.pageLoadMs?.toString(),
      sourceUrl,
      'html',
      'performance.timing',
      now,
      'scraper-v1',
      (data.pageLoadMs || 0) > 0 ? 0.8 : 0,
      [],
    ),
    javascript_detection: createEvidence(
      determineStatus(data.javascriptDetection, data.javascriptDetection ? JSON.stringify(data.javascriptDetection) : undefined),
      data.javascriptDetection,
      data.javascriptDetection ? JSON.stringify(data.javascriptDetection) : undefined,
      sourceUrl,
      'html',
      'javascript_detection',
      now,
      'scraper-v1',
      data.javascriptDetection ? 0.8 : 0,
      [],
    ),
    ocr_data: createEvidence(
      determineStatus(data.ocrData, data.ocrData ? JSON.stringify(data.ocrData) : undefined),
      data.ocrData,
      data.ocrData ? JSON.stringify(data.ocrData) : undefined,
      sourceUrl,
      'html',
      'img',
      now,
      'scraper-v1',
      data.ocrData ? 0.7 : 0,
      [],
    ),
  };

  // Build conflict matrix for key fields
  const conflicts: FieldResolution[] = [];

  // Canonical URL conflict detection
  const canonicalCandidates: Evidence<string>[] = [];
  if (data.canonical) {
    canonicalCandidates.push(createEvidence('present', data.canonical, data.canonical, sourceUrl, 'html', 'link[rel="canonical"]', now, 'scraper-v1', 0.9, []));
  }
  if (data.meta?.ogUrl) {
    canonicalCandidates.push(createEvidence('present', data.meta.ogUrl, data.meta.ogUrl, sourceUrl, 'meta', 'meta[property="og:url"]', now, 'scraper-v1', 0.8, []));
  }
  if (data.sitemap?.sitemapUrls?.includes(sourceUrl)) {
    canonicalCandidates.push(createEvidence('present', sourceUrl, sourceUrl, sourceUrl, 'sitemap', 'sitemap.xml', now, 'scraper-v1', 0.7, []));
  }

  if (canonicalCandidates.length > 1) {
    const uniqueValues = new Set(canonicalCandidates.map(c => c.value));
    if (uniqueValues.size > 1) {
      conflicts.push({
        field: 'canonicalUrl',
        candidates: canonicalCandidates,
        status: 'conflicting',
        rationale: `Multiple canonical declarations: ${Array.from(uniqueValues).join(', ')}`,
      });
    } else {
      conflicts.push({
        field: 'canonicalUrl',
        candidates: canonicalCandidates,
        selected: canonicalCandidates[0],
        status: 'consistent',
        rationale: 'All canonical declarations agree',
      });
    }
  } else if (canonicalCandidates.length === 1) {
    conflicts.push({
      field: 'canonicalUrl',
      candidates: canonicalCandidates,
      selected: canonicalCandidates[0],
      status: 'consistent',
      rationale: 'Single canonical declaration',
    });
  } else {
    conflicts.push({
      field: 'canonicalUrl',
      candidates: [],
      status: 'missing',
      rationale: 'No canonical URL found',
    });
  }

  // Title conflict detection
  const titleCandidates: Evidence<string>[] = [];
  if (data.title) {
    titleCandidates.push(createEvidence('present', data.title, data.title, sourceUrl, 'html', 'title', now, 'scraper-v1', 0.9, []));
  }
  if (data.meta?.ogTitle) {
    titleCandidates.push(createEvidence('present', data.meta.ogTitle, data.meta.ogTitle, sourceUrl, 'meta', 'meta[property="og:title"]', now, 'scraper-v1', 0.8, []));
  }
  if (data.meta?.twitterTitle) {
    titleCandidates.push(createEvidence('present', data.meta.twitterTitle, data.meta.twitterTitle, sourceUrl, 'meta', 'meta[name="twitter:title"]', now, 'scraper-v1', 0.7, []));
  }

  if (titleCandidates.length > 1) {
    const uniqueValues = new Set(titleCandidates.map(c => c.value));
    if (uniqueValues.size > 1) {
      conflicts.push({
        field: 'title',
        candidates: titleCandidates,
        status: 'conflicting',
        rationale: `Multiple title declarations: ${Array.from(uniqueValues).join(', ')}`,
      });
    } else {
      conflicts.push({
        field: 'title',
        candidates: titleCandidates,
        selected: titleCandidates[0],
        status: 'consistent',
        rationale: 'All title declarations agree',
      });
    }
  } else if (titleCandidates.length === 1) {
    conflicts.push({
      field: 'title',
      candidates: titleCandidates,
      selected: titleCandidates[0],
      status: 'consistent',
      rationale: 'Single title declaration',
    });
  } else {
    conflicts.push({
      field: 'title',
      candidates: [],
      status: 'missing',
      rationale: 'No title found',
    });
  }

  // Description conflict detection
  const descCandidates: Evidence<string>[] = [];
  if (data.meta?.description) {
    descCandidates.push(createEvidence('present', data.meta.description, data.meta.description, sourceUrl, 'meta', 'meta[name="description"]', now, 'scraper-v1', 0.9, []));
  }
  if (data.meta?.ogDescription) {
    descCandidates.push(createEvidence('present', data.meta.ogDescription, data.meta.ogDescription, sourceUrl, 'meta', 'meta[property="og:description"]', now, 'scraper-v1', 0.8, []));
  }
  if (data.meta?.twitterDescription) {
    descCandidates.push(createEvidence('present', data.meta.twitterDescription, data.meta.twitterDescription, sourceUrl, 'meta', 'meta[name="twitter:description"]', now, 'scraper-v1', 0.7, []));
  }

  if (descCandidates.length > 1) {
    const uniqueValues = new Set(descCandidates.map(c => c.value));
    if (uniqueValues.size > 1) {
      conflicts.push({
        field: 'description',
        candidates: descCandidates,
        status: 'conflicting',
        rationale: `Multiple description declarations: ${Array.from(uniqueValues).join(', ')}`,
      });
    } else {
      conflicts.push({
        field: 'description',
        candidates: descCandidates,
        selected: descCandidates[0],
        status: 'consistent',
        rationale: 'All description declarations agree',
      });
    }
  } else if (descCandidates.length === 1) {
    conflicts.push({
      field: 'description',
      candidates: descCandidates,
      selected: descCandidates[0],
      status: 'consistent',
      rationale: 'Single description declaration',
    });
  } else {
    conflicts.push({
      field: 'description',
      candidates: [],
      status: 'missing',
      rationale: 'No description found',
    });
  }

  // Build semantic extraction
  const semantic: SemanticExtraction = {
    primaryTopic: data.title || data.headings?.h1?.[0] || 'Unknown',
    pagePurpose: determinePagePurpose(data),
    primaryEntity: data.structuredData?.entities?.[0]?.name,
    audience: undefined,
    claims: [],
    confidence: 0.5,
  };

  // Build accuracy gates
  const accuracyGates: AccuracyGates = {
    fetchConfidence: scrapeResult.data.wordCount ? 0.9 : 0.3,
    extractionConfidence: (data.wordCount || 0) >= 50 ? 0.9 : 0.3,
    consistencyConfidence: conflicts.filter(c => c.status === 'conflicting').length === 0 ? 0.9 : 0.5,
    entityConfidence: data.structuredData?.entities?.length ? 0.8 : 0.3,
    freshnessConfidence: data.meta?.articleModifiedTime ? 0.8 : 0.5,
    provenanceCompleteness: 0.7,
  };

  // Build diagnostics
  const diagnostics: TierSignalScrapeResult = {
    outcome: 'complete',
    signal: scrapeResult,
    stages,
    correlationId,
    tier,
    attemptedMethods,
    candidateCount,
    thinHttpAvailable,
    totalElapsedMs,
  };

  return {
    url: sourceUrl,
    fetchedAt: now,
    finalUrl: scrapeResult.url,
    httpStatus: 200, // Default — actual status not tracked in current ScrapeResult
    contentType: 'text/html',
    redirectChain: [],
    signals,
    conflicts,
    semantic,
    accuracyGates,
    diagnostics,
    contentHash: computeContentHash(data.html || ''),
    extractorVersion: 'scraper-v1',
  };
}

// ---------------------------------------------------------------------------
// Helper: determine page purpose from scrape data
// ---------------------------------------------------------------------------

function determinePagePurpose(data: ScrapeResult['data']): SemanticExtraction['pagePurpose'] {
  const title = (data.title || '').toLowerCase();
  const h1 = (data.headings?.h1?.[0] || '').toLowerCase();
  const ogType = (data.meta?.ogType || '').toLowerCase();

  if (ogType === 'product' || title.includes('pricing') || title.includes('buy')) {
    return 'product';
  }
  if (ogType === 'article' || title.includes('blog') || title.includes('guide') || title.includes('tutorial')) {
    return 'article';
  }
  if (title.includes('docs') || title.includes('documentation') || title.includes('api') || title.includes('reference')) {
    return 'documentation';
  }
  if (title.includes('category') || title.includes('collection') || title.includes('browse')) {
    return 'category';
  }
  if (title.includes('tool') || title.includes('calculator') || title.includes('generator')) {
    return 'tool';
  }
  return 'other';
}

// ---------------------------------------------------------------------------
// Convert EvidencePipelineResult back to legacy ScrapeResult
// ---------------------------------------------------------------------------

export function toLegacyScrapeResult(evidenceResult: EvidencePipelineResult): ScrapeResult {
  const signals = evidenceResult.signals;
  return {
    url: evidenceResult.finalUrl,
    data: {
      title: (signals.html_title.value as string) || '',
      body: '', // Not preserved in evidence pipeline
      html: '', // Not preserved in evidence pipeline
      wordCount: (signals.word_count.value as number) || 0,
      structuredData: signals.structured_data.value as any,
      robots: signals.robots_directives.value as any,
      llmsTxt: signals.llms_txt.value as any,
      sitemap: signals.sitemap.value as any,
      aiTxt: signals.ai_txt.value as any,
      contentSignals: signals.content_signals.value as any,
      cfMarkdownAgents: signals.cf_markdown_agents.value as any,
      meta: {
        description: (signals.meta_description.value as string) || '',
        keywords: '',
        ogTitle: (signals.og_title.value as string) || '',
        ogDescription: (signals.og_description.value as string) || '',
        ogImage: (signals.og_image.value as string) || '',
        ogType: (signals.og_type.value as string) || '',
        ogUrl: (signals.og_url.value as string) || '',
        ogImageAlt: '',
        ogImageWidth: '',
        ogImageHeight: '',
        articlePublishedTime: '',
        articleModifiedTime: '',
        twitterCard: (signals.twitter_card.value as string) || '',
        twitterTitle: (signals.twitter_title.value as string) || '',
        twitterDescription: (signals.twitter_description.value as string) || '',
      },
      headings: {
        h1: signals.h1.value ? [signals.h1.value as string] : [],
        h2: signals.h2.value ? [signals.h2.value as string] : [],
        h3: signals.h3.value ? [signals.h3.value as string] : [],
      },
      canonical: (signals.canonical.value as string) || '',
      links: {
        internal: (signals.internal_links.value as number) || 0,
        external: (signals.external_links.value as number) || 0,
      },
      images: (signals.images.value as number) || 0,
      imagesWithAlt: (signals.images_with_alt.value as number) || 0,
      lang: (signals.language.value as string) || undefined,
      hreflang: signals.hreflang.value as string[] | undefined,
      questionH2Count: (signals.question_h2s.value as string[])?.length || 0,
      questionH2s: signals.question_h2s.value as string[] | undefined,
      hasTldr: signals.tldr.value ? true : false,
      tldrText: signals.tldr.value as string | undefined,
      tldrPosition: signals.tldr.value ? 'top' : 'none',
      lcpMs: signals.lcp_ms.value as number | undefined,
      pageLoadMs: signals.page_load_ms.value as number | undefined,
      javascriptDetection: signals.javascript_detection.value as any,
      ocrData: signals.ocr_data.value as any,
    },
  };
}