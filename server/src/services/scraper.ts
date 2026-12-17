// server/src/services/scraper.ts
/// <reference lib="dom" />
import { chromium, type Browser, type Page } from 'playwright';
import fs from 'fs';
import { URL } from 'url';
import { randomUUID } from 'crypto';
import parseJSON from '../ingestion/parsers/jsonParser.js';
import { normalizePublicHttpUrl, normalizeAndResolvePublicHttpUrl } from '../lib/urlSafety.js';
import { isCfBrowserRunAvailable, cfFetchContent } from './cfBrowserRun.js';
import { scrapeGeekflare, isGeekflareAvailable } from './geekflareService.js';
import { isFirecrawlAvailable, extractPage } from './firecrawlService.js';
import { fetchBrowserWorkerCitableSignals } from './browserWorkerClient.js';
import { getPool } from './postgresql.js';
import { hashNormalizedUrl } from '../utils/urlHash.js';
import { getCachedOrFreshExtraction as getIngestPipelineCache } from './ingestPipeline.js';
import type { CanonicalTier, ScrapeMethod, BragScrapeInfo, BragPipelineStep, JavaScriptDetectionReport, JavaScriptSiteClassification } from '@aivis/shared-types';

// ── Ethical scraping: user-agent rotation ────────────────────────────────────
// Current Chrome/Firefox/Safari stable versions — rotate so no single UA is
// over-represented. Must look real enough to pass bot-detection middleware.
const UA_POOL: readonly string[] = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:126.0) Gecko/20100101 Firefox/126.0',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4.1 Safari/605.1.15',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
];

function pickUA(): string {
  return UA_POOL[Math.floor(Math.random() * UA_POOL.length)]!;
}

// ── Optional egress proxy ─────────────────────────────────────────────────────
// SCRAPER_PROXY_URL = 'http://user:pass@proxy.host:port'
// Applied at Playwright context level and (when undici exposes dispatcher) to
// native fetch calls. Works with Bright Data, Oxylabs, Smartproxy, etc.
const SCRAPER_PROXY_URL = (process.env.SCRAPER_PROXY_URL ?? '').trim();

// ── Domain-level crawl delay (ethical compliance) ────────────────────────────
// Prevents hammering the same domain. Default 1 s between fetches to the same
// origin. Override via SCRAPER_CRAWL_DELAY_MS=0 to disable (not recommended).
const DEFAULT_CRAWL_DELAY_MS = Math.max(0, Number(process.env.SCRAPER_CRAWL_DELAY_MS ?? 1000));
const domainLastFetch = new Map<string, number>();

async function enforceCrawlDelay(hostname: string, overrideMs?: number): Promise<void> {
  const delay = overrideMs ?? DEFAULT_CRAWL_DELAY_MS;
  if (delay <= 0) return;
  const last = domainLastFetch.get(hostname) ?? 0;
  const wait = delay - (Date.now() - last);
  if (wait > 0) await new Promise<void>(r => setTimeout(r, wait));
  domainLastFetch.set(hostname, Date.now());
}

export interface ScrapeWebsiteOptions {
  tier?: CanonicalTier | string;
  ignoreCache?: boolean;
}

type ScrapeExecutionTier = CanonicalTier | 'agency';

type ScrapeTierProfile = {
  primaryMethods: ScrapeMethod[];
  confirmMethods: ScrapeMethod[];
  fallbackMethods: ScrapeMethod[];
  allowThinHttpFallback: boolean;
  httpTimeoutMs: number;
};

// ── Diagnostic instrumentation types ─────────────────────────────────────────
// Structured stage tracking for evidence pipeline diagnostics.
// Each stage result captures timing, success/failure, and details for debugging.

export type ScrapeStage =
  | "url_validation"
  | "cache_lookup"
  | "robots_pre_fetch"
  | "crawl_delay"
  | "fetch"
  | "redirect_validation"
  | "response_validation"
  | "html_parse"
  | "metadata_extract"
  | "content_extract"
  | "json_ld_extract"
  | "entity_resolution"
  | "tier_signal_derive"
  | "enrichment"
  | "candidate_selection"
  | "thin_http_fallback";

export type StageResult =
  | { status: "passed"; stage: ScrapeStage; elapsedMs: number; details?: Record<string, unknown> }
  | { status: "failed"; stage: ScrapeStage; elapsedMs: number; code: string; message: string; details?: Record<string, unknown> }
  | { status: "skipped"; stage: ScrapeStage; reason: string };

export interface TierSignalScrapeResult {
  outcome: "complete" | "partial" | "inconclusive" | "failed";
  signal: ScrapeResult | null;
  stages: StageResult[];
  correlationId: string;
  tier: ScrapeExecutionTier;
  attemptedMethods: string[];
  candidateCount: number;
  thinHttpAvailable: boolean;
  totalElapsedMs: number;
}

// ── Diagnostic helpers ───────────────────────────────────────────────────────
function createStageResult(
  stage: ScrapeStage,
  status: "passed" | "failed" | "skipped",
  elapsedMs: number,
  details?: Record<string, unknown>,
  code?: string,
  message?: string,
  reason?: string,
): StageResult {
  if (status === "passed") {
    return { status: "passed", stage, elapsedMs, details };
  } else if (status === "failed") {
    return { status: "failed", stage, elapsedMs, code: code || "UNKNOWN", message: message || "Unknown error", details };
  } else {
    return { status: "skipped", stage, reason: reason || "Skipped" };
  }
}

function logStageResult(stageResult: StageResult, correlationId: string): void {
  const prefix = `[Scraper][${correlationId.slice(0, 8)}]`;
  if (stageResult.status === "passed") {
    console.log(`${prefix} ${stageResult.stage}: PASSED (${stageResult.elapsedMs}ms)`, stageResult.details || '');
  } else if (stageResult.status === "failed") {
    console.error(`${prefix} ${stageResult.stage}: FAILED (${stageResult.elapsedMs}ms) code=${stageResult.code} msg=${stageResult.message}`, stageResult.details || '');
  } else {
    console.warn(`${prefix} ${stageResult.stage}: SKIPPED reason=${stageResult.reason}`);
  }
}

function buildTierSignalScrapeResult(
  outcome: "complete" | "partial" | "inconclusive" | "failed",
  signal: ScrapeResult | null,
  stages: StageResult[],
  correlationId: string,
  tier: ScrapeExecutionTier,
  attemptedMethods: string[],
  candidateCount: number,
  thinHttpAvailable: boolean,
  totalElapsedMs: number,
): TierSignalScrapeResult {
  return {
    outcome,
    signal,
    stages,
    correlationId,
    tier,
    attemptedMethods,
    candidateCount,
    thinHttpAvailable,
    totalElapsedMs,
  };
}

type ScrapeCandidate = {
  method: ScrapeMethod;
  result: ScrapeResult;
  score: number;
};

function normalizeScrapeTier(tier?: CanonicalTier | string): ScrapeExecutionTier {
  const normalized = String(tier || '').trim().toLowerCase();
  if (
    normalized === 'observer' ||
    normalized === 'starter' ||
    normalized === 'alignment' ||
    normalized === 'signal' ||
    normalized === 'agency' ||
    normalized === 'scorefix'
  ) {
    return normalized as ScrapeExecutionTier;
  }
  return 'observer';
}

function getScrapeTierProfile(tier?: CanonicalTier | string): ScrapeTierProfile {
  const normalized = normalizeScrapeTier(tier);
  const browserWorkerEnabled = isBrowserWorkerScrapeEnabled();
  switch (normalized) {
    case 'observer':
      return {
        primaryMethods: ['playwright'],
        confirmMethods: [],
        // When Playwright is unavailable/flaky, escalate to alternative JS
        // renderers (Geekflare / Cloudflare browser) BEFORE giving up to a thin
        // HTTP read, otherwise JS-rendered pages return 0 words. These no-op
        // safely when their API keys aren't configured.
        fallbackMethods: ['cf_browser_run', 'geekflare_scrape', 'http_fetch'],
        allowThinHttpFallback: true,
        httpTimeoutMs: 8000,
      };
    case 'starter':
      return {
        primaryMethods: ['playwright', 'http_fetch'],
        confirmMethods: [],
        fallbackMethods: [],
        allowThinHttpFallback: false,
        httpTimeoutMs: 7000,
      };
    case 'alignment':
      return {
        primaryMethods: ['geekflare_scrape', 'playwright'],
        confirmMethods: [],
        fallbackMethods: [],
        allowThinHttpFallback: false,
        httpTimeoutMs: 0,
      };
    case 'scorefix':
      return {
        primaryMethods: [
          ...(browserWorkerEnabled ? (['browser_worker'] as ScrapeMethod[]) : []),
          'cf_browser_run',
          'geekflare_scrape',
          'playwright',
        ],
        confirmMethods: [],
        fallbackMethods: [],
        allowThinHttpFallback: false,
        httpTimeoutMs: 0,
      };
    case 'agency':
    case 'signal':
      return {
        primaryMethods: [
          ...(browserWorkerEnabled ? (['browser_worker'] as ScrapeMethod[]) : []),
          'cf_browser_run',
          'geekflare_scrape',
          'playwright',
          'http_fetch',
        ],
        confirmMethods: [],
        fallbackMethods: ['http_fetch'],
        allowThinHttpFallback: true,
        httpTimeoutMs: 6000,
      };
    default:
      return {
        primaryMethods: ['playwright'],
        confirmMethods: [],
        // Same render-recovery escalation as observer (see note above).
        fallbackMethods: ['cf_browser_run', 'geekflare_scrape', 'http_fetch'],
        allowThinHttpFallback: true,
        httpTimeoutMs: 8000,
      };
  }
}

/* ── capture-size caps (bytes of text kept per field) ────────────────── */
const MAX_HTML_CAPTURE_CHARS = 1_000_000;  // 1MB: capture full HTML for SaaS homepages
const MAX_BODY_CAPTURE_CHARS = 500_000;    // 500KB: comprehensive content for depth analysis (increased from 50KB which truncated mature SaaS sites)
const MAX_JSONLD_BLOCK_CHARS = 80_000;
const MAX_SITEMAP_CHARS = 50_000;
const EXTRACTION_CACHE_TTL_HOURS = Math.max(1, Number(process.env.EXTRACTION_CACHE_TTL_HOURS || 24));

type ExtractionCacheRow = {
  data: unknown;
};

function isScrapeMethod(value: unknown): value is ScrapeMethod {
  return (
    value === 'http_fetch' ||
    value === 'playwright' ||
    value === 'browser_worker' ||
    value === 'cf_browser_run' ||
    value === 'geekflare_scrape' ||
    value === 'firecrawl'
  );
}

function isTruthy(value: string): boolean {
  return /^(1|true|yes|on)$/i.test(String(value || '').trim());
}

function isBrowserWorkerScrapeEnabled(): boolean {
  const enabledRaw = String(process.env.ENABLE_BROWSER_WORKER_SCRAPE || '').trim();
  const workerUrl = String(process.env.CF_BIX_WORKER_URL || process.env.BROWSER_WORKER_URL || '').trim();
  if (!workerUrl) return false;
  if (!enabledRaw) return true;
  return isTruthy(enabledRaw);
}

function deriveBrandFromUrl(inputUrl: string): string {
  try {
    const hostname = new URL(inputUrl).hostname.toLowerCase();
    const base = hostname.replace(/^www\./, '').split('.')[0] || hostname;
    return base
      .split(/[-_]+/g)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ')
      .trim() || 'Brand';
  } catch {
    return 'Brand';
  }
}

function escapeHtmlText(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function synthesizeHtmlFromCitableContent(title: string, description: string, body: string): string {
  const paragraphs = String(body || '')
    .split(/\n{2,}/g)
    .map((part) => part.trim())
    .filter(Boolean)
    .slice(0, 24)
    .map((part) => `<p>${escapeHtmlText(part)}</p>`)
    .join('');

  const safeTitle = escapeHtmlText(title || 'Extracted Content');
  const safeDescription = escapeHtmlText(description || '');

  return [
    '<!doctype html><html><head>',
    `<title>${safeTitle}</title>`,
    safeDescription ? `<meta name="description" content="${safeDescription}" />` : '',
    '</head><body>',
    paragraphs || '<p></p>',
    '</body></html>',
  ].join('');
}

/**
 * Unified cache lookup via ingestPipeline with forceRefresh=true.
 * This checks the extraction_cache table but does NOT trigger Firecrawl,
 * allowing the scraper's multi-method pipeline to handle extraction.
 * Returns cache result as ScrapeResult or null on miss.
 */
async function getCachedOrFreshExtraction(targetUrl: string, ignoreCache = false): Promise<ScrapeResult | null> {
  if (ignoreCache) return null;

  try {
    // Query extraction_cache directly with same TTL logic as ingestPipeline
    const urlHash = hashNormalizedUrl(targetUrl);
    const ttlHours = EXTRACTION_CACHE_TTL_HOURS;
    const res = await getPool().query<ExtractionCacheRow>(
      `SELECT data FROM extraction_cache
       WHERE url_hash = $1
         AND created_at > NOW() - ($2 || ' hours')::interval
       LIMIT 1`,
      [urlHash, ttlHours],
    );
    if (!res.rows.length) return null;

    const cached = res.rows[0]?.data;
    if (!cached || typeof cached !== 'object') return null;

    // Coerce cached record to ScrapeResult shape
    return cached as ScrapeResult;
  } catch (err: any) {
    console.warn(`[Scraper] extraction cache lookup failed (non-fatal): ${err?.message || err}`);
    return null;
  }
}

async function upsertExtractionCache(targetUrl: string, payload: ScrapeResult): Promise<void> {
  const urlHash = hashNormalizedUrl(targetUrl);

  try {
    // Upsert to extraction_cache with same key strategy as ingestPipeline
    await getPool().query(
      `INSERT INTO extraction_cache (url_hash, url, data, created_at)
       VALUES ($1, $2, $3::jsonb, NOW())
       ON CONFLICT (url_hash)
       DO UPDATE SET
         url = EXCLUDED.url,
         data = EXCLUDED.data,
         created_at = NOW()`,
      [urlHash, targetUrl, JSON.stringify(payload)],
    );
    console.info(`[Scraper] Cache upserted for ${targetUrl}`);
  } catch (err: any) {
    console.warn(`[Scraper] extraction cache upsert failed (non-fatal): ${err?.message || err}`);
  }
}

/** One Schema.org item extracted via HTML Microdata (itemscope/itemtype/itemprop). */
export type MicrodataItem = {
  type: string;      // Short type name — last path segment of itemtype URL
  id?: string;       // itemid attribute when present
  properties: Record<string, string[]>;
};

/** One RDFa Lite triple extracted from property/content attributes. */
export type RdfaTriple = {
  subject?: string;      // typeof or resource attribute on same element
  property: string;      // property= value (may be CURIE like schema:name)
  value: string;         // content= or inner text
  objectType?: string;   // typeof= when co-located with property=
};

/** Flattened entity from any structured-data source (JSON-LD, Microdata, RDFa). */
export type NormalizedEntity = {
  id?: string;
  type: string;
  name?: string;
  source: 'json-ld' | 'microdata' | 'rdfa';
  properties: Record<string, unknown>;
};

export type StructuredData = {
  jsonLdCount: number;
  malformedJsonLdCount: number;
  types: Record<string, number>;
  uniqueTypes: string[];
  hasLocalBusiness: boolean;
  hasFAQ: boolean;
  hasService: boolean;
  raw: any[];
  microdata?: MicrodataItem[];
  rdfa?: RdfaTriple[];
  entities?: NormalizedEntity[];
};

export type RobotsInfo = {
  fetched: boolean;
  /** HTTP status of the final response; undefined when the request itself failed. */
  httpStatus?: number;
  raw?: string;
  allows?: Record<string, boolean>;
  rules?: Record<string, { allow: string[]; disallow: string[]; crawlDelay?: number }>;
  sitemapDirectives?: string[];
  /** Smallest crawl-delay (seconds) declared for any matching rule — for ethical rate limiting. */
  crawlDelayS?: number;
};

export interface ScrapeResult {
  url: string;
  /** BRAG: which scrape method produced this result */
  scrapeMethod?: ScrapeMethod;
  /** BRAG: full pipeline execution info */
  bragInfo?: BragScrapeInfo;
  data: {
    title: string;
    body: string;
    html: string;
    structuredData?: StructuredData;
    robots?: RobotsInfo;
    llmsTxt?: {
      fetched: boolean;
      present: boolean;
      raw?: string;
      parsed?: {
        title?: string;
        description?: string;
        sectionCount: number;
        linkCount: number;
        hasEntityInfo: boolean;
        hasCanonicalPages: boolean;
        hasQA: boolean;
        sections: string[];
      };
    };
    sitemap?: {
      fetched: boolean;
      present: boolean;
      urlCount?: number;
      isIndex?: boolean;
      indexCount?: number;
      hasLastmod?: boolean;
      freshestMod?: string;
      sitemapUrls?: string[];
      source?: 'default_path' | 'robots_directive';
      url?: string;
    };
    /** /ai.txt, per-agent AI usage policy (training/inference/citation) */
    aiTxt?: {
      fetched: boolean;
      present: boolean;
      raw?: string;
      parsed?: {
        aiTraining?: string;        // 'allow' | 'disallow' | mixed
        aiUsePolicy?: string;       // e.g. 'inference'
        citationRequired: boolean;
        directiveCount: number;
      };
    };
    /** /content-signals.txt, Content Signals declaration (search/ai-input/ai-train) */
    contentSignals?: {
      fetched: boolean;
      present: boolean;
      raw?: string;
      signals?: {
        search?: string;            // 'yes' | 'no'
        aiInput?: string;           // 'yes' | 'no'
        aiTrain?: string;           // 'yes' | 'no'
      };
    };

    questionH2Count?: number;
    questionH2s?: string[];
    hasTldr?: boolean;
    tldrText?: string;
    tldrPosition?: 'top' | 'mid' | 'bottom' | 'none';

    meta?: {
      description?: string;
      keywords?: string;
      ogTitle?: string;
      ogSiteName?: string;
      ogDescription?: string;
      ogImage?: string;
      /** og:type, e.g. website | article | product (OGP spec: unset is treated as website) */
      ogType?: string;
      /** og:url, the page's self-declared canonical identity */
      ogUrl?: string;
      /** og:image:alt, the only image description a text-only consumer sees */
      ogImageAlt?: string;
      /** og:image:width / og:image:height raw values (validated downstream as integers) */
      ogImageWidth?: string;
      ogImageHeight?: string;
      /** article:published_time / article:modified_time (ISO 8601 per OGP spec) */
      articlePublishedTime?: string;
      articleModifiedTime?: string;
      twitterCard?: string;
      twitterTitle?: string;
      twitterDescription?: string;
    };
    headings?: {
      h1: string[];
      h2: string[];
      h3: string[];
      sequence?: Array<{ level: 1 | 2 | 3 | 4 | 5 | 6; text: string }>;
      /** H1s in the raw HTML (what non-JS AI crawlers read), when an http_fetch capture exists. */
      h1Raw?: string[];
      /** H1s after JavaScript, when a browser capture exists. */
      h1Rendered?: string[];
    };
    canonical?: string;
    links?: {
      internal: number;
      external: number;
      internalAnchors?: Array<{ href: string; text: string; context: 'nav' | 'content' | 'footer' | 'header' | 'sidebar' }>;
      /** About/legal links found anywhere on the page (internalAnchors stops at 50). */
      identityAnchors?: Array<{ href: string; text: string }>;
      descriptiveAnchorRatio?: number;
    };
    images?: number;
    imagesWithAlt?: number;
    /** Extracted image src + alt for OCR processing */
    imageDetails?: Array<{ src: string; alt: string }>;
    wordCount?: number;
    lang?: string;
    hreflang?: string[];

    aiCrawlerAccess?: Record<string, boolean>;

    lcpMs?: number;
    /** Time for one plain GET of the page (or the browser render time if no plain GET ran). */
    pageLoadMs?: number;
    /** Where pageLoadMs came from: http_fetch_response | cf_browser_run_render | not_measured. */
    pageLoadSource?: string;
    /** Wall time of the whole scrape pipeline (all methods). Not a page-speed measure. */
    scrapePipelineMs?: number;
    javascriptDetection?: JavaScriptDetectionReport;

    /** OCR results from page images (populated post-scrape) */
    ocrData?: import('./ocrService.js').OcrPageResult;

    /**
     * Cloudflare Markdown for Agents probe result.
     * Checks whether the origin supports Accept: text/markdown content negotiation
     * (Cloudflare AI Crawl Control feature). Positive = real edge-level AI signal.
     */
    cfMarkdownAgents?: {
      supported: boolean;
      /** Content-Signal response header value (e.g. "ai-train=yes, search=yes, ai-input=yes") */
      contentSignalHeader?: string;
      /** Parsed content signals from the CF header */
      signals?: {
        aiTrain?: string;   // 'yes' | 'no'
        search?: string;
        aiInput?: string;
      };
      /** x-markdown-tokens from CF response */
      markdownTokens?: number;
      /** x-original-tokens from CF response */
      originalTokens?: number;
      /** Whether JSON-LD blocks were preserved in the markdown output */
      jsonLdPreserved?: boolean;
    };
  };
}

type EvalData = {
  title: string;
  body: string;
  html: string;
  ldJson: string[];
  meta: {
    description: string;
    keywords: string;
    ogTitle: string;
    /** og:site_name; the brand name, unlike og:title which often carries a slogan. */
    ogSiteName?: string;
    ogDescription: string;
    ogImage: string;
    ogType: string;
    ogUrl: string;
    ogImageAlt: string;
    ogImageWidth: string;
    ogImageHeight: string;
    articlePublishedTime: string;
    articleModifiedTime: string;
    twitterCard: string;
    twitterTitle: string;
    twitterDescription: string;
  };
  headings: {
    h1: string[];
    h2: string[];
    h3: string[];
    sequence: Array<{ level: 1 | 2 | 3 | 4 | 5 | 6; text: string }>;
  };
  canonical: string;
  links: {
    internal: number;
    external: number;
    internalAnchors?: Array<{ href: string; text: string; context: 'nav' | 'content' | 'footer' | 'header' | 'sidebar' }>;
      /** About/legal links found anywhere on the page (internalAnchors stops at 50). */
      identityAnchors?: Array<{ href: string; text: string }>;
    descriptiveAnchorRatio?: number;
  };
  images: number;
  imagesWithAlt: number;
  imageDetails: Array<{ src: string; alt: string }>;
  wordCount: number;
  lang: string;
  hreflang: string[];

  robots: RobotsInfo;
  structuredData: StructuredData;

  questionH2Count: number;
  questionH2s: string[];
  hasTldr: boolean;
  tldrText?: string;
  tldrPosition: 'top' | 'mid' | 'bottom' | 'none';

  lcpMs?: number;
  llmsTxt?: {
    fetched: boolean;
    present: boolean;
    raw?: string;
    parsed?: {
      title?: string;
      description?: string;
      sectionCount: number;
      linkCount: number;
      hasEntityInfo: boolean;
      hasCanonicalPages: boolean;
      hasQA: boolean;
      sections: string[];
    };
  };
  sitemap?: {
    fetched: boolean;
    present: boolean;
    urlCount?: number;
    isIndex?: boolean;
    indexCount?: number;
    hasLastmod?: boolean;
    freshestMod?: string;
    sitemapUrls?: string[];
    source?: 'default_path' | 'robots_directive';
    url?: string;
  };
  aiCrawlerAccess?: Record<string, boolean>;
};

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  if (!ms || ms <= 0) return p;
  let t: ReturnType<typeof setTimeout> | null = null;
  const timeout = new Promise<never>((_, reject) => {
    t = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
  });
  return Promise.race([p, timeout]).finally(() => {
    if (t) clearTimeout(t);
  }) as Promise<T>;
}

/** Hostname without a leading "www." for same-site comparisons. */
function bareHost(host: string): string {
  return String(host || '').toLowerCase().replace(/^www\./, '');
}

/**
 * fetch() that follows redirects only within the same site (apex <-> www,
 * http -> https) and only to public hosts. robots.txt, sitemap.xml and
 * llms.txt on many sites (nike.com -> www.nike.com) sit behind a 301; with
 * redirect:'manual' those files were recorded as missing. Cross-site or
 * private-network redirects are not followed (SSRF guard).
 */
export async function fetchSameSiteFollow(target: string, init: RequestInit, maxHops = 4): Promise<Response> {
  let current = target;
  const startHost = bareHost(new URL(target).hostname);
  for (let hop = 0; ; hop++) {
    const res = await fetch(current, { ...init, redirect: 'manual' });
    const location = res.headers.get('location');
    if (res.status < 300 || res.status >= 400 || !location || hop >= maxHops) return res;
    let next: URL;
    try {
      next = new URL(location, current);
    } catch {
      return res;
    }
    const safe = normalizePublicHttpUrl(next.toString());
    if (!safe.ok || bareHost(next.hostname) !== startHost) return res;
    current = next.toString();
  }
}

/**
 * Where the audited page really lives. peerpush.net 301s every path to
 * peerpush.com; the page scrapers followed that redirect, but robots.txt,
 * sitemap and llms.txt were read from peerpush.net, where the cross-site 301
 * is not followed, so a site that allows every AI crawler was reported as
 * "robots.txt could not be fetched" (15 Dec 2026). Follow the page's own
 * redirect chain (every hop must be a public host) and read the site files
 * from the final origin. Falls back to the requested URL on any failure.
 */
export async function resolveFinalPageUrl(target: URL, maxHops = 5, timeoutMs = 6000): Promise<URL> {
  let current = target.href;
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);
  try {
    for (let hop = 0; hop < maxHops; hop++) {
      const res = await fetch(current, {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': pickUA(), Accept: 'text/html,*/*;q=0.8' },
      });
      try {
        await res.body?.cancel();
      } catch {
        /* body already closed */
      }
      const location = res.headers.get('location');
      if (res.status < 300 || res.status >= 400 || !location) break;
      const safe = await normalizeAndResolvePublicHttpUrl(new URL(location, current).toString());
      if (!safe.ok) break;
      current = safe.url;
    }
    return new URL(current);
  } catch {
    return target;
  } finally {
    clearTimeout(t);
  }
}

/**
 * Fetch robots.txt, llms.txt, sitemap.xml, ai.txt, content-signals and the
 * Cloudflare markdown probe into `data`. Also run on a cached scrape, so a
 * re-audit never reuses stale site-file results (they are cheap to fetch and
 * the cached copy may predate fixes or site changes).
 */
async function refreshSiteFiles(requestedUrl: URL, data: ScrapeResult['data'], resolvedUrl?: URL): Promise<void> {
  try {
    const parsedUrl = resolvedUrl ?? (await resolveFinalPageUrl(requestedUrl));
    if (parsedUrl.origin !== requestedUrl.origin) {
      (data as Record<string, unknown>).siteFilesOrigin = parsedUrl.origin;
      console.log(`[Scraper] Site files read from ${parsedUrl.origin} (${requestedUrl.origin} redirects there)`);
    }
    const robotsPromise = fetchRobotsForOrigin(parsedUrl.origin);
    const [robotsResult, llmsResult, sitemapResult, aiTxtResult, contentSignalsResult, cfMarkdownResult] = await Promise.all([
      robotsPromise,
      fetchLlmsTxt(parsedUrl.origin),
      robotsPromise.then((r) => fetchSitemap(parsedUrl.origin, r.sitemapDirectives || [])),
      fetchAiTxt(parsedUrl.origin),
      fetchContentSignals(parsedUrl.origin),
      fetchCfMarkdownAgents(parsedUrl.href),
    ]);
    data.robots = robotsResult;
    data.llmsTxt = llmsResult;
    data.sitemap = sitemapResult;
    data.aiTxt = aiTxtResult;
    data.contentSignals = contentSignalsResult;
    data.cfMarkdownAgents = cfMarkdownResult;

    if (robotsResult.fetched && robotsResult.rules) {
      const crawlers = ['GPTBot', 'ChatGPT-User', 'ClaudeBot', 'Anthropic-ai', 'Google-Extended', 'PerplexityBot', 'Applebot-Extended', 'Amazonbot', 'CCBot', 'Bytespider', 'FacebookBot', 'Meta-ExternalAgent', 'Cohere-ai', 'YouBot', 'BingPreview', 'bingbot', 'AdIdxBot', 'MicrosoftPreview', 'BingVideoPreview', 'OAI-SearchBot', 'DuckAssistBot', 'PhindBot'];
      const access: Record<string, boolean> = {};
      for (const crawler of crawlers) {
        access[crawler] = evaluateAgentAllowed(robotsResult.rules, crawler);
      }
      data.aiCrawlerAccess = access;
    }
  } catch {
    // Non-fatal enrichment.
  }
}

/**
 * Fetch and parse robots.txt for the given origin.
 * Returns a simple structure indicating allow/disallow for common AI crawlers.
 */
async function fetchRobotsForOrigin(origin: string): Promise<RobotsInfo> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 4000);

  const target = `${origin.replace(/\/$/, '')}/robots.txt`;
  try {
    const res = await fetchSameSiteFollow(target, {
      signal: controller.signal,
      redirect: 'manual',
      headers: { 'User-Agent': 'ai-visible-engine-bot/1.0' },
    });
    if (!res.ok) return { fetched: false, httpStatus: res.status };

    const txt = await res.text();
    const parsed = parseRobotsTxt(txt);

    // Comprehensive AI crawler list covering 30+ answer engines
    const agentsOfInterest = [
      'GPTBot', 'ChatGPT-User', 'OpenAI',             // OpenAI (ChatGPT, SearchGPT)
      'Google-Extended', 'Googlebot',                    // Google (Gemini, AI Overviews)
      'ClaudeBot', 'Anthropic-ai',                       // Anthropic (Claude)
      'PerplexityBot',                                   // Perplexity
      'Applebot-Extended',                               // Apple Intelligence
      'Bytespider',                                      // ByteDance (Doubao)
      'CCBot',                                           // Common Crawl (training data)
      'Amazonbot',                                       // Amazon (Alexa, Rufus)
      'FacebookBot', 'Meta-ExternalAgent',               // Meta AI
      'Cohere-ai',                                       // Cohere (Command)
      'YouBot',                                          // You.com
      'BingPreview', 'bingbot', 'AdIdxBot', 'MicrosoftPreview', 'BingVideoPreview', // Microsoft (Bing + Copilot)
      'Googlebot-Image',                                 // Google image
      'OAI-SearchBot',                                   // OpenAI search
      'DuckAssistBot',                                   // DuckDuckGo AI Chat
      'PhindBot',                                        // Phind
      '*',                                               // Default wildcard
    ];
    const allows: Record<string, boolean> = {};
    for (const a of agentsOfInterest) allows[a] = evaluateAgentAllowed(parsed, a);

    // Extract Sitemap: directives
    const sitemapDirectives: string[] = [];
    for (const line of txt.split(/\r?\n/)) {
      const sm = line.match(/^sitemap:\s*(\S+)/i);
      if (sm) sitemapDirectives.push(sm[1].trim());
    }

    // Smallest crawl-delay across wildcard and known-bot rules
    const crawlDelayS = (() => {
      const candidates = ['*', 'ai-visible-engine-bot', 'googlebot']
        .map(a => parsed[a]?.crawlDelay)
        .filter((v): v is number => v !== undefined);
      return candidates.length ? Math.min(...candidates) : undefined;
    })();

    return { fetched: true, httpStatus: res.status, raw: txt, allows, rules: parsed, sitemapDirectives, ...(crawlDelayS !== undefined ? { crawlDelayS } : {}) };
  } catch {
    return { fetched: false };
  } finally {
    clearTimeout(t);
  }
}

/**
 * Fetch /llms.txt - the emerging standard for AI crawler guidance.
 * Parses title, description, sections, link count, entity info, Q&A blocks.
 * 4-second timeout; never throws.
 */
async function fetchLlmsTxt(origin: string): Promise<{
  fetched: boolean;
  present: boolean;
  raw?: string;
  parsed?: {
    title?: string;
    description?: string;
    sectionCount: number;
    linkCount: number;
    hasEntityInfo: boolean;
    hasCanonicalPages: boolean;
    hasQA: boolean;
    sections: string[];
  };
}> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 4000);
  const target = `${origin.replace(/\/$/, '')}/llms.txt`;
  try {
    const res = await fetchSameSiteFollow(target, {
      signal: controller.signal,
      redirect: 'manual',
      headers: { 'User-Agent': 'ai-visible-engine-bot/1.0' },
    });
    if (!res.ok) return { fetched: true, present: false };
    const raw = (await res.text()).slice(0, 8000);

    // Parse llms.txt structure
    const lines = raw.split(/\r?\n/);
    const titleMatch = lines[0]?.match(/^#\s+(.+)/);
    const title = titleMatch ? titleMatch[1].trim() : undefined;

    // Description: lines starting with > after title
    const descLines: string[] = [];
    for (let i = 1; i < lines.length; i++) {
      const l = lines[i].trim();
      if (l.startsWith('>')) descLines.push(l.replace(/^>\s*/, ''));
      else if (l === '') continue;
      else break;
    }
    const description = descLines.length > 0 ? descLines.join(' ').trim() : undefined;

    // Sections: ## headings
    const sectionHeadings: string[] = [];
    for (const line of lines) {
      const sm = line.match(/^##\s+(.+)/);
      if (sm) sectionHeadings.push(sm[1].trim());
    }

    // Count links (markdown link syntax or bare URLs)
    const linkMatches = raw.match(/https?:\/\/[^\s)>\]]+/g) || [];
    const linkCount = linkMatches.length;

    // Entity signals: look for identity/entity/name/type/creator/sameAs patterns
    const entityRe = /\b(entity|identity|type:|creator:|founded:|headquarters:|sameAs|organization|company)\b/i;
    const hasEntityInfo = entityRe.test(raw);

    // Canonical page signals
    const canonicalRe = /\b(canonical|preferred|homepage|pricing|methodology|about|faq)\b/i;
    const hasCanonicalPages = canonicalRe.test(raw) && linkCount >= 3;

    // Q&A signals
    const qaRe = /\bQ:\s|^Q:\s|FAQ|frequently asked|question/im;
    const hasQA = qaRe.test(raw);

    return {
      fetched: true,
      present: true,
      raw,
      parsed: {
        title,
        description,
        sectionCount: sectionHeadings.length,
        linkCount,
        hasEntityInfo,
        hasCanonicalPages,
        hasQA,
        sections: sectionHeadings,
      },
    };
  } catch {
    return { fetched: false, present: false };
  } finally {
    clearTimeout(t);
  }
}

/**
 * Fetch /ai.txt, the per-agent AI usage policy file (training/inference/citation).
 * Real, target-grounded signal for the AI Readability dimension. 4s timeout; never throws.
 */
async function fetchAiTxt(origin: string): Promise<NonNullable<ScrapeResult['data']['aiTxt']>> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 4000);
  const target = `${origin.replace(/\/$/, '')}/ai.txt`;
  try {
    const res = await fetchSameSiteFollow(target, {
      signal: controller.signal,
      redirect: 'manual',
      headers: { 'User-Agent': 'ai-visible-engine-bot/1.0' },
    });
    if (!res.ok) return { fetched: true, present: false };
    const raw = (await res.text()).slice(0, 8000);

    // Collect every AI-training directive; if values disagree, report 'mixed'.
    const trainingValues = (raw.match(/^\s*AI-training:\s*(\w+)/gim) || [])
      .map((l) => l.split(':')[1].trim().toLowerCase());
    const uniqueTraining = [...new Set(trainingValues)];
    const aiTraining =
      uniqueTraining.length === 0 ? undefined : uniqueTraining.length === 1 ? uniqueTraining[0] : 'mixed';

    const usePolicyMatch = raw.match(/^\s*AI-use-policy:\s*([\w-]+)/im);
    const aiUsePolicy = usePolicyMatch ? usePolicyMatch[1].trim().toLowerCase() : undefined;

    const citationRequired = /^\s*AI-citation:\s*required/im.test(raw);
    const directiveCount = (raw.match(/^\s*AI-[\w-]+:/gim) || []).length;

    return {
      fetched: true,
      present: true,
      raw,
      parsed: { aiTraining, aiUsePolicy, citationRequired, directiveCount },
    };
  } catch {
    return { fetched: false, present: false };
  } finally {
    clearTimeout(t);
  }
}

/**
 * Fetch /content-signals.txt, the Content Signals declaration
 * (search / ai-input / ai-train = yes|no). Real, target-grounded signal.
 * 4s timeout; never throws.
 */
async function fetchContentSignals(origin: string): Promise<NonNullable<ScrapeResult['data']['contentSignals']>> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 4000);
  const target = `${origin.replace(/\/$/, '')}/content-signals.txt`;
  try {
    const res = await fetchSameSiteFollow(target, {
      signal: controller.signal,
      redirect: 'manual',
      headers: { 'User-Agent': 'ai-visible-engine-bot/1.0' },
    });
    if (!res.ok) return { fetched: true, present: false };
    const raw = (await res.text()).slice(0, 8000);

    // Directive form "search: yes" and inline "Content-Signal: search=yes, ..."
    const readSignal = (name: string): string | undefined => {
      const direct = raw.match(new RegExp(`^\\s*${name}\\s*:\\s*(yes|no)`, 'im'));
      if (direct) return direct[1].toLowerCase();
      const inline = raw.match(new RegExp(`${name}\\s*=\\s*(yes|no)`, 'i'));
      return inline ? inline[1].toLowerCase() : undefined;
    };

    const signals = {
      search: readSignal('search'),
      aiInput: readSignal('ai-input'),
      aiTrain: readSignal('ai-train'),
    };
    const present = Boolean(signals.search || signals.aiInput || signals.aiTrain);

    return { fetched: true, present, raw, signals };
  } catch {
    return { fetched: false, present: false };
  } finally {
    clearTimeout(t);
  }
}

/**
 * Probe Cloudflare Markdown for Agents support via Accept: text/markdown.
 * https://developers.cloudflare.com/fundamentals/reference/markdown-for-agents/
 *
 * When a Cloudflare zone has AI Crawl Control enabled, requesting with
 * Accept: text/markdown triggers edge-side HTML→Markdown conversion and adds:
 *   Content-Type: text/markdown
 *   Content-Signal: ai-train=yes, search=yes, ai-input=yes
 *   x-markdown-tokens: <estimated token count>
 *   x-original-tokens: <original HTML token count>
 *
 * This is a direct AI readability signal: the site has opted into structured
 * machine-readable delivery for AI crawlers. 4-second timeout; never throws.
 */
async function fetchCfMarkdownAgents(url: string): Promise<NonNullable<ScrapeResult['data']['cfMarkdownAgents']>> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetchSameSiteFollow(url, {
      signal: controller.signal,
      redirect: 'manual',
      headers: {
        'Accept': 'text/markdown',
        'User-Agent': 'ai-visible-engine-bot/1.0',
      },
    });

    const contentType = res.headers.get('content-type') || '';
    const supported = contentType.includes('text/markdown');

    if (!supported) {
      return { supported: false };
    }

    // Parse Content-Signal header
    const contentSignalHeader = res.headers.get('content-signal') || undefined;
    const signals: NonNullable<ScrapeResult['data']['cfMarkdownAgents']>['signals'] = {};
    if (contentSignalHeader) {
      for (const part of contentSignalHeader.split(',')) {
        const [k, v] = part.trim().split('=').map((s) => s.trim().toLowerCase());
        if (k === 'ai-train') signals.aiTrain = v;
        else if (k === 'search') signals.search = v;
        else if (k === 'ai-input') signals.aiInput = v;
      }
    }

    const markdownTokens = Number(res.headers.get('x-markdown-tokens')) || undefined;
    const originalTokens = Number(res.headers.get('x-original-tokens')) || undefined;

    // Check if JSON-LD was preserved (CF appends it as a fenced json block)
    const body = await res.text().catch(() => '');
    const jsonLdPreserved = /```json[\s\S]*?"@context"/.test(body);

    return {
      supported: true,
      contentSignalHeader,
      signals: Object.keys(signals).length > 0 ? signals : undefined,
      markdownTokens: Number.isFinite(markdownTokens) ? markdownTokens : undefined,
      originalTokens: Number.isFinite(originalTokens) ? originalTokens : undefined,
      jsonLdPreserved,
    };
  } catch {
    return { supported: false };
  } finally {
    clearTimeout(t);
  }
}

/**
 * Fetch /sitemap.xml - check presence, extract URLs, detect sitemap index,
 * extract lastmod dates, and return first 100 URLs for crawl seeding.
 * 4-second timeout; never throws.
 */
const CF_BROWSER_RUN_TIMEOUT_MS = Math.max(5_000, Number(process.env.CF_BROWSER_RUN_TIMEOUT_MS || 16_000) || 16_000);

type SitemapResult = {
  fetched: boolean;
  present: boolean;
  urlCount?: number;
  isIndex?: boolean;
  indexCount?: number;
  hasLastmod?: boolean;
  freshestMod?: string;
  sitemapUrls?: string[];
  /** Where the sitemap was found: the default /sitemap.xml or a robots.txt Sitemap: line. */
  source?: 'default_path' | 'robots_directive';
  /** The sitemap URL that was read. */
  url?: string;
  /** Number of same-site Sitemap: lines read from robots.txt. */
  declaredCount?: number;
  /** For an index: child sitemaps read to count URLs (urlCount covers only these). */
  childrenSampled?: number;
};

/**
 * Sitemap at /sitemap.xml, else the first readable `Sitemap:` URL declared in
 * robots.txt (same site, public hosts only). nike.com has no /sitemap.xml but
 * lists 7 sitemaps in robots.txt; checking only the default path called that
 * "missing".
 */
export async function fetchSitemap(origin: string, robotsDirectives: string[] = []): Promise<SitemapResult> {
  const base = origin.replace(/\/$/, '');
  const primary = await fetchSitemapAt(`${base}/sitemap.xml`);
  if (primary.present) return { ...primary, source: 'default_path', url: `${base}/sitemap.xml` };
  const originHost = bareHost(new URL(base).hostname);
  const candidates = [...new Set(robotsDirectives)]
    .filter((u) => {
      try {
        const h = bareHost(new URL(u).hostname);
        return normalizePublicHttpUrl(u).ok && (h === originHost || h.endsWith(`.${originHost}`));
      } catch {
        return false;
      }
    })
    .slice(0, 8);
  // Read every declared sitemap and keep the most useful one: an index first
  // (it covers the others), then the freshest lastmod. Taking the first one
  // picked nike.com's help-centre sitemap, last updated in 2019.
  const results = await Promise.all(candidates.map(async (url) => ({ url, r: await fetchSitemapAt(url) })));
  const anyFetched = primary.fetched || results.some((x) => x.r.fetched);
  const present = results.filter((x) => x.r.present);
  if (!present.length) return { fetched: anyFetched, present: false };
  present.sort((a, b) =>
    Number(Boolean(b.r.isIndex)) - Number(Boolean(a.r.isIndex))
    || String(b.r.freshestMod || '').localeCompare(String(a.r.freshestMod || ''))
    || (b.r.urlCount || 0) - (a.r.urlCount || 0));
  const best = present[0];
  return { ...best.r, source: 'robots_directive', url: best.url, declaredCount: candidates.length };
}

/**
 * A sitemap index lists child sitemaps, not pages. Read the first two children
 * (same site only) so URL count and freshness describe real
 * pages instead of "0 URLs, no lastmod" (nike.com landing-page index).
 */
async function fetchSitemapAt(target: string, depth = 0): Promise<SitemapResult> {
  const r = await fetchSitemapFile(target);
  if (!r.present || !r.isIndex || depth > 0 || !r.sitemapUrls?.length) return r;
  const host = bareHost(new URL(target).hostname);
  const children = r.sitemapUrls
    .filter((u) => {
      try {
        const h = bareHost(new URL(u).hostname);
        return normalizePublicHttpUrl(u).ok && (h === host || h.endsWith(`.${host}`));
      } catch {
        return false;
      }
    })
    .slice(0, 2);
  const kids = await Promise.all(children.map((u) => fetchSitemapFile(u)));
  const ok = kids.filter((k) => k.present && !k.isIndex);
  if (!ok.length) return r;
  const mods = [r.freshestMod, ...ok.map((k) => k.freshestMod)].filter((d): d is string => Boolean(d)).sort((a, b) => b.localeCompare(a));
  return {
    ...r,
    urlCount: ok.reduce((n, k) => n + (k.urlCount || 0), 0),
    hasLastmod: Boolean(r.hasLastmod || ok.some((k) => k.hasLastmod)),
    freshestMod: mods[0],
    childrenSampled: ok.length,
  };
}

async function fetchSitemapFile(target: string): Promise<SitemapResult> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetchSameSiteFollow(target, {
      signal: controller.signal,
      redirect: 'manual',
      headers: { 'User-Agent': 'ai-visible-engine-bot/1.0' },
    });
    if (!res.ok) return { fetched: true, present: false };
    const raw = (await res.text()).slice(0, MAX_SITEMAP_CHARS);
    // A 200 HTML page (soft 404) is not a sitemap.
    if (!/<(urlset|sitemapindex)\b/i.test(raw)) return { fetched: true, present: false };

    // Detect sitemap index vs urlset
    const isIndex = /<sitemapindex/i.test(raw);

    if (isIndex) {
      // Extract child sitemap <loc> URLs
      const indexLocs: string[] = [];
      const locRe = /<loc>\s*(.*?)\s*<\/loc>/gi;
      let m: RegExpExecArray | null;
      while ((m = locRe.exec(raw)) !== null) {
        indexLocs.push(m[1].trim());
      }
      const indexMods: string[] = [];
      const modRe = /<lastmod>\s*(.*?)\s*<\/lastmod>/gi;
      while ((m = modRe.exec(raw)) !== null) indexMods.push(m[1].trim());
      const freshestIndexMod = indexMods.filter((d) => /^\d{4}/.test(d)).sort((a, b) => b.localeCompare(a))[0];
      return {
        fetched: true,
        present: true,
        urlCount: 0,
        isIndex: true,
        indexCount: indexLocs.length,
        hasLastmod: indexMods.length > 0,
        freshestMod: freshestIndexMod,
        sitemapUrls: indexLocs.slice(0, 20),
      };
    }

    // Standard urlset: extract <loc> URLs and <lastmod> dates
    const urls: string[] = [];
    const lastmods: string[] = [];

    // Extract all <url> entries or just <loc> tags
    const locRe = /<loc>\s*(.*?)\s*<\/loc>/gi;
    let m: RegExpExecArray | null;
    while ((m = locRe.exec(raw)) !== null) {
      urls.push(m[1].trim());
    }

    const lastmodRe = /<lastmod>\s*(.*?)\s*<\/lastmod>/gi;
    while ((m = lastmodRe.exec(raw)) !== null) {
      lastmods.push(m[1].trim());
    }

    const hasLastmod = lastmods.length > 0;
    let freshestMod: string | undefined;
    if (hasLastmod) {
      // Sort by date descending to find freshest
      const sorted = lastmods
        .filter((d) => /^\d{4}/.test(d))
        .sort((a, b) => b.localeCompare(a));
      freshestMod = sorted[0];
    }

    return {
      fetched: true,
      present: true,
      urlCount: urls.length,
      isIndex: false,
      hasLastmod,
      freshestMod,
      sitemapUrls: urls.slice(0, 100),
    };
  } catch {
    return { fetched: false, present: false };
  } finally {
    clearTimeout(t);
  }
}


function parseRobotsTxt(
  txt: string,
): Record<string, { allow: string[]; disallow: string[]; crawlDelay?: number }> {
  const lines = txt.split(/\r?\n/).map(l => l.trim());
  const groups: Array<{ agents: string[]; allow: string[]; disallow: string[]; crawlDelay?: number }> = [];
  let current: { agents: string[]; allow: string[]; disallow: string[]; crawlDelay?: number } | null = null;

  for (const rawLine of lines) {
    if (!rawLine || rawLine.startsWith('#')) continue;
    const m = rawLine.match(/^([^:]+):\s*(.*)$/);
    if (!m) continue;

    const key = m[1].toLowerCase().trim();
    const val = (m[2] ?? '').trim();

    if (key === 'user-agent') {
      if (current) groups.push(current);
      current = { agents: [val], allow: [], disallow: [] };
    } else if (!current) {
      continue;
    } else if (key === 'allow') {
      current.allow.push(val);
    } else if (key === 'disallow') {
      current.disallow.push(val);
    } else if (key === 'crawl-delay') {
      const n = Number(val);
      if (Number.isFinite(n) && n >= 0) current.crawlDelay = n;
    }
  }
  if (current) groups.push(current);

  const map: Record<string, { allow: string[]; disallow: string[]; crawlDelay?: number }> = {};
  for (const g of groups) {
    for (const a of g.agents) {
      map[a.toLowerCase()] = {
        allow: g.allow.slice(),
        disallow: g.disallow.slice(),
        ...(g.crawlDelay !== undefined ? { crawlDelay: g.crawlDelay } : {}),
      };
    }
  }
  return map;
}

function evaluateAgentAllowed(
  rules: Record<string, { allow: string[]; disallow: string[] }>,
  agent: string
): boolean {
  const a = agent.toLowerCase();
  const hasExact = Object.prototype.hasOwnProperty.call(rules, a);
  const hasStar = Object.prototype.hasOwnProperty.call(rules, '*');
  if (!hasExact && !hasStar) return true;

  const g = hasExact ? rules[a] : rules['*'];
  if (g.disallow.some((d) => d.trim() === '/')) return false;

  return true;
}

let browserInstance: Browser | null = null;
let playwrightBinaryMissing = false;

const MAX_BROWSER_CONCURRENCY = Math.max(1, Number(process.env.PLAYWRIGHT_MAX_CONCURRENCY || 2));
let activeBrowserContexts = 0;
const browserContextWaiters: Array<() => void> = [];

async function acquireBrowserContextSlot(): Promise<void> {
  if (activeBrowserContexts < MAX_BROWSER_CONCURRENCY) {
    activeBrowserContexts += 1;
    return;
  }
  await new Promise<void>((resolve) => browserContextWaiters.push(resolve));
  activeBrowserContexts += 1;
}

function releaseBrowserContextSlot(): void {
  activeBrowserContexts = Math.max(0, activeBrowserContexts - 1);
  browserContextWaiters.shift()?.();
}

// Launch mutex to prevent concurrent browser launches
let browserLaunchPromise: Promise<Browser> | null = null;

async function getBrowser(): Promise<Browser> {
  if (playwrightBinaryMissing) {
    throw new Error('Playwright browser binary unavailable (cached)');
  }
  if (browserInstance && browserInstance.isConnected()) return browserInstance;

  // If another launch is already in flight, wait for it
  if (browserLaunchPromise) return browserLaunchPromise;

  browserLaunchPromise = (async () => {
    try {
      // Re-check after acquiring the "lock" - another caller may have resolved
      if (browserInstance && browserInstance.isConnected()) return browserInstance;

      console.log('[Scraper] Launching Playwright browser...');
      // Cold chromium launch on a constrained container routinely exceeds 4.5s.
      // A too-tight timeout fails the render → thin scrape → score 0. 15s gives
      // real headroom; warm relaunches resolve in well under a second.
      const launchTimeoutMs = Number(process.env.PLAYWRIGHT_LAUNCH_TIMEOUT_MS || 15_000);

      const browser = await withTimeout(
        chromium.launch({
          headless: true,
          args: [
            '--no-sandbox',
            '--disable-setuid-sandbox',
            '--disable-dev-shm-usage',
            '--disable-accelerated-2d-canvas',
            '--disable-gpu',
            '--window-size=1920,1080',
            '--disable-blink-features=AutomationControlled',
          ],
        }),
        launchTimeoutMs,
        'Playwright launch'
      );

      // Handle unexpected browser disconnection (crash, OOM) - clear stale ref
      browser.on('disconnected', () => {
        console.warn('[Scraper] Browser disconnected unexpectedly - clearing instance');
        if (browserInstance === browser) browserInstance = null;
      });

      browserInstance = browser;
      return browser;
    } finally {
      browserLaunchPromise = null;
    }
  })();

  return browserLaunchPromise;
}

export async function closeBrowser(): Promise<void> {
  if (browserInstance) {
    await browserInstance.close();
    browserInstance = null;
    console.log('[Scraper] Browser closed');
  }
}

/**
 * Eagerly launch the browser at worker startup so the FIRST audit after a deploy
 * does not pay the cold-launch cost (which previously timed out → thin scrape →
 * score 0). Also surfaces a missing/broken chromium binary immediately in the
 * logs instead of silently degrading every scan to http_fetch. Safe to call
 * multiple times; never throws.
 */
export async function prewarmBrowser(): Promise<boolean> {
  try {
    // If the image did not include Playwright browser artifacts (e.g. /ms-playwright
    // is empty because INSTALL_PLAYWRIGHT=false at build time), avoid attempting
    // to launch and surface a noisy error. Treat as a graceful non-fatal skip.
    try {
      const dir = '/ms-playwright';
      if (!fs.existsSync(dir) || fs.readdirSync(dir).length === 0) {
        playwrightBinaryMissing = true;
        // Expected on images built without bundled Playwright artifacts.
        // Use stdout so log aggregators do not classify this graceful skip as an error.
        console.log('[Scraper] Playwright browsers not present at /ms-playwright; skipping prewarm.');
        return false;
      }
    } catch (e) {
      // Non-fatal filesystem check failure; fall back to attempted prewarm which
      // will handle missing binary errors.
    }

    const browser = await getBrowser();
    const ok = browser.isConnected();
    console.log(`[Scraper] Playwright prewarm ${ok ? 'OK' : 'FAILED'} (chromium ${ok ? 'ready' : 'not connected'})`);
    return ok;
  } catch (err: any) {
    if (isPlaywrightBinaryMissingError(err)) {
      playwrightBinaryMissing = true;
      console.warn('[Scraper] Playwright CHROMIUM BINARY MISSING, every scrape will fall back to http_fetch (SPAs will be blank). Fix the image: `playwright install --with-deps chromium`. Error:', err?.message || err);
    } else {
      console.warn('[Scraper] Playwright prewarm failed (non-fatal, will retry on first scrape):', err?.message || err);
    }
    return false;
  }
}

function isPlaywrightBinaryMissingError(error: unknown): boolean {
  const message = (error as { message?: string })?.message || String(error || '');
  return (
    message.includes("Executable doesn't exist") ||
    message.includes('download new browsers') ||
    message.includes('playwright install')
  );
}

/** Extract structured data from raw HTML string (used by the fetch fallback) */
export function parseHtml(html: string, baseUrl: string, opts: { rendered?: boolean } = {}): ScrapeResult['data'] {
  // In browser-rendered HTML, <noscript> fallback markup is not part of the
  // visible page; counting its headings double-counts H1s (e.g. a noscript H1
  // plus the rendered hero H1). Raw HTML keeps it: non-JS crawlers read it.
  const headingHtml = opts.rendered ? html.replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ') : html;
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch
    ? titleMatch[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim()
    : '';

  const getMeta = (attr: string, val: string) => {
    const r = new RegExp(`<meta[^>]+${attr}=["']${val}["'][^>]+content=["']([^"']+)["']`, 'i');
    const r2 = new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+${attr}=["']${val}["']`, 'i');
    return (html.match(r) || html.match(r2) || [])[1] || '';
  };

  const description = getMeta('name', 'description');
  const keywords = getMeta('name', 'keywords');
  // OGP spec: first tag from top wins on conflict — .match() returns the first
  // occurrence, which satisfies that rule.
  const ogTitle = getMeta('property', 'og:title');
  const ogSiteName = getMeta('property', 'og:site_name');
  const ogDesc = getMeta('property', 'og:description');
  const ogImage = getMeta('property', 'og:image');
  const ogType = getMeta('property', 'og:type');
  const ogUrl = getMeta('property', 'og:url');
  const ogImageAlt = getMeta('property', 'og:image:alt');
  const ogImageWidth = getMeta('property', 'og:image:width');
  const ogImageHeight = getMeta('property', 'og:image:height');
  const articlePublishedTime = getMeta('property', 'article:published_time');
  const articleModifiedTime = getMeta('property', 'article:modified_time');
  const twitterCard = getMeta('name', 'twitter:card');
  const twitterTitle = getMeta('name', 'twitter:title');
  const twitterDescription = getMeta('name', 'twitter:description');

  const canonicalRe1 = /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i;
  const canonicalRe2 = /<link[^>]+href=["']([^"']+)["'][^>]+rel=["']canonical["']/i;
  const canonical = (html.match(canonicalRe1) || html.match(canonicalRe2) || [])[1] || '';

  const noScript = html.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '');
  const fullBody = noScript.replace(/<[^>]+>/g, ' ').replace(/\s{2,}/g, ' ').trim();
  const body = fullBody.substring(0, MAX_BODY_CAPTURE_CHARS);

  // Warn if content is truncated — indicates the site's depth wasn't fully captured
  if (fullBody.length > MAX_BODY_CAPTURE_CHARS) {
    const truncatedPercentage = Math.round((1 - body.length / fullBody.length) * 100);
    console.warn(
      `[scrapeHtml] Content truncated for ${baseUrl}: ` +
      `${body.length}/${fullBody.length} chars kept (${truncatedPercentage}% lost). ` +
      `Increase MAX_BODY_CAPTURE_CHARS if content depth analysis is inaccurate.`
    );
  }

  const extractHeadings = (tag: string) => {
    const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi');
    const results: string[] = [];
    let m: RegExpExecArray | null;
    while ((m = re.exec(headingHtml)) !== null) {
      const text = m[1].replace(/<[^>]+>/g, '').trim();
      if (text) results.push(text);
    }
    return results;
  };

  // Extract all headings in DOM order to validate hierarchy (H1 before H2 before H3)
  const extractHeadingsInOrder = () => {
    const allHeadingRe = /<(h[1-6])[^>]*>([\s\S]*?)<\/\1>/gi;
    const sequence: Array<{ level: 1 | 2 | 3 | 4 | 5 | 6; text: string }> = [];
    let m: RegExpExecArray | null;
    while ((m = allHeadingRe.exec(headingHtml)) !== null) {
      const level = parseInt(m[1].charAt(1)) as 1 | 2 | 3 | 4 | 5 | 6;
      const text = m[2].replace(/<[^>]+>/g, '').trim();
      if (text && sequence.length < 60) {  // Cap to prevent memory issues
        sequence.push({ level, text });
      }
    }
    return sequence;
  };

  const h1 = extractHeadings('h1').slice(0, 10);
  const h2 = extractHeadings('h2').slice(0, 20);
  const h3 = extractHeadings('h3').slice(0, 30);
  const headingSequence = extractHeadingsInOrder();

  const hostname = new URL(baseUrl).hostname;
  // Enhanced link extraction: collect anchor text and classify context
  const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let internal = 0;
  let external = 0;
  const internalAnchors: Array<{ href: string; text: string; context: 'nav' | 'content' | 'footer' | 'header' | 'sidebar' }> = [];
  let lm: RegExpExecArray | null;

  // About and legal links usually sit in the footer, past the first 50 links
  // (nike.com has 600+). Keep them separately for the entity profile.
  const identityAnchors: Array<{ href: string; text: string }> = [];
  const identityRe = /(about|company|who-we-are|our-story|privacy|terms|conditions|legal|imprint|impressum|policy|policies)/i;
  while ((lm = anchorRe.exec(html)) !== null) {
    const href = lm[1];
    const anchorText = lm[2].replace(/<[^>]+>/g, '').trim();
    if (href.startsWith('/') || href.includes(hostname)) {
      internal++;
      if (internalAnchors.length < 50) {
        internalAnchors.push({ href, text: anchorText.slice(0, 120), context: 'content' });
      }
    } else if (href.startsWith('http')) external++;
    if (identityAnchors.length < 40 && (identityRe.test(href) || identityRe.test(anchorText))) {
      identityAnchors.push({ href, text: anchorText.slice(0, 120) });
    }
  }

  // Descriptive anchor ratio: non-generic anchors / total internal
  const genericAnchors = /^(click here|here|read more|learn more|link|more|this|go|see more|view|details)$/i;
  const descriptiveCount = internalAnchors.filter((a) => a.text.length > 2 && !genericAnchors.test(a.text)).length;
  const descriptiveAnchorRatio = internalAnchors.length > 0 ? descriptiveCount / internalAnchors.length : 0;

  const images = (html.match(/<img[\s\S]*?>/gi) || []).length;
  const imagesWithAlt = (html.match(/<img[^>]+alt=["'][^"']+["'][^>]*>/gi) || []).length;
  const wordCount = body.split(/\s+/).filter((w) => w.length > 0).length;

  // Extract lang attribute from <html lang="...">
  const langMatch = html.match(/<html[^>]+lang=["']([^"']+)["']/i);
  const lang = langMatch ? langMatch[1].trim() : undefined;

  // Extract hreflang alternate links
  const hreflangRe = /<link[^>]+rel=["']alternate["'][^>]+hreflang=["']([^"']+)["'][^>]*>/gi;
  const hreflangs: string[] = [];
  let hlMatch: RegExpExecArray | null;
  while ((hlMatch = hreflangRe.exec(html)) !== null) {
    hreflangs.push(hlMatch[1]);
  }

  const jsonLdRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let jlMatch: RegExpExecArray | null;
  const rawJsonLdStrings: string[] = [];
  while ((jlMatch = jsonLdRe.exec(html)) !== null) {
    const txt = (jlMatch[1] || '').trim();
    if (txt) rawJsonLdStrings.push(txt);
  }

  const structured = parseJsonLdStrings(rawJsonLdStrings);
  const microdata = parseMicrodata(html);
  const rdfa = parseRdfa(html);
  const jldEntities = flattenJsonLdEntities(structured.raw);
  const mdEntities: NormalizedEntity[] = microdata.map(m => ({
    ...(m.id ? { id: m.id } : {}),
    type: m.type,
    ...(m.properties['name']?.[0] ? { name: m.properties['name'][0] } : {}),
    source: 'microdata' as const,
    properties: m.properties,
  }));
  const rdfaEntities: NormalizedEntity[] = rdfa
    .filter(t => /^(schema:)?name$/.test(t.property))
    .map(t => ({
      type: t.subject ?? 'RdfaNode',
      name: t.value,
      source: 'rdfa' as const,
      properties: { [t.property]: t.value },
    }));
  const allEntities: NormalizedEntity[] = [...jldEntities, ...mdEntities, ...rdfaEntities];

  const questionRe = /\?|^(who|what|when|where|why|how|is|are|does|do|can|should|which)\b/i;
  const questionH2s = h2.filter((t) => questionRe.test(t));

  function detectTldrFromBody(b: string) {
    if (!b || b.length < 30) return null;
    const markerRe = /\btl;?dr\b|\bsummary[:-]|\bin short\b|\bto summarize\b|\bkey takeaways\b/i;
    const markerMatch = b.match(markerRe);
    if (markerMatch) {
      const idx = markerMatch.index || 0;
      const slice = b.substring(idx, idx + 400);
      const end = slice.search(/\n\s*\n/);
      const txt = end >= 0 ? slice.substring(0, end) : slice.substring(0, 200);
      return txt.trim();
    }
    const firstPara = b.split(/\n\s*\n/)[0] || b.substring(0, 400);
    const words = firstPara.split(/\s+/).filter(Boolean);
    if (words.length > 5 && words.length <= 40) return firstPara.trim();
    return null;
  }

  const tldrText = detectTldrFromBody(body);
  const hasTldr = !!tldrText;
  const tldrPosition: 'top' | 'mid' | 'bottom' | 'none' = hasTldr ? 'top' : 'none';

  // Warn if HTML is truncated
  const htmlCaptured = html.substring(0, MAX_HTML_CAPTURE_CHARS);
  if (html.length > MAX_HTML_CAPTURE_CHARS) {
    const truncatedPercentage = Math.round((1 - htmlCaptured.length / html.length) * 100);
    console.warn(
      `[scrapeHtml] HTML truncated for ${baseUrl}: ` +
      `${htmlCaptured.length}/${html.length} chars kept (${truncatedPercentage}% lost).`
    );
  }

  return {
    title,
    body,
    html: htmlCaptured,
    structuredData: {
      ...structured,
      ...(microdata.length ? { microdata } : {}),
      ...(rdfa.length ? { rdfa } : {}),
      ...(allEntities.length ? { entities: allEntities } : {}),
    },
    questionH2Count: questionH2s.length,
    questionH2s,
    hasTldr,
    tldrText: tldrText || undefined,
    tldrPosition,
    meta: {
      description, keywords, ogTitle, ogSiteName, ogDescription: ogDesc, ogImage,
      ogType, ogUrl, ogImageAlt, ogImageWidth, ogImageHeight,
      articlePublishedTime, articleModifiedTime,
      twitterCard, twitterTitle, twitterDescription,
    },
    headings: { h1, h2, h3, sequence: headingSequence },
    canonical,
    links: { internal, external, internalAnchors, identityAnchors, descriptiveAnchorRatio },
    images,
    imagesWithAlt,
    wordCount,
    lang,
    hreflang: hreflangs.length > 0 ? hreflangs : undefined,
  };
}

function parseJsonLdStrings(raws: string[]): StructuredData {
  const rawParsed: any[] = [];
  let malformedJsonLdCount = 0;
  const typesCount: Record<string, number> = {};
  const seenIds = new Set<string>();

  function collectTypes(node: any, depth = 0, visited = new WeakSet<object>()) {
    if (!node || typeof node !== 'object') return;
    if (depth > 12 || visited.has(node)) return;
    visited.add(node);
    const t = node['@type'] || node['type'] || null;
    if (t) {
      if (Array.isArray(t)) {
        t.forEach((tt: string) => { typesCount[tt] = (typesCount[tt] || 0) + 1; });
      } else if (typeof t === 'string') {
        typesCount[t] = (typesCount[t] || 0) + 1;
      }
    }
    if (Array.isArray(node['@graph'])) node['@graph'].forEach((n: any) => collectTypes(n, depth + 1, visited));
    Object.values(node).forEach((v) => {
      if (Array.isArray(v)) v.forEach((n) => collectTypes(n, depth + 1, visited));
      else if (v && typeof v === 'object') collectTypes(v, depth + 1, visited);
    });
  }

  // Expand @graph containers into flat entity list; deduplicate by @id
  function ingestNode(node: any) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node['@graph'])) {
      node['@graph'].forEach((n: any) => ingestNode(n));
    } else {
      const id = typeof node['@id'] === 'string' ? node['@id'] : null;
      if (id && seenIds.has(id)) return;
      if (id) seenIds.add(id);
      rawParsed.push(node);
      collectTypes(node);
    }
  }

  function ingestValue(parsed: any) {
    if (Array.isArray(parsed)) {
      parsed.forEach(ingestValue);
    } else if (parsed && typeof parsed === 'object') {
      ingestNode(parsed);
    }
  }

  for (const s of raws) {
    let parsedOk = false;
    try {
      ingestValue(parseJSON(s, { maxSize: 256 * 1024, maxDepth: 1000 }));
      parsedOk = true;
    } catch {
      const objMatch = s.match(/(\{[\s\S]*\})/);
      if (objMatch) {
        try { ingestValue(parseJSON(objMatch[1], { maxSize: 256 * 1024, maxDepth: 1000 })); parsedOk = true; } catch (e: any) { /* JSON-LD object extraction partial failure — expected for malformed blocks */ }
      }
    }
    if (!parsedOk) malformedJsonLdCount += 1;
  }

  const uniqueTypes = Object.keys(typesCount);
  return {
    jsonLdCount: rawParsed.length,
    malformedJsonLdCount,
    types: typesCount,
    uniqueTypes,
    hasLocalBusiness: !!uniqueTypes.find((t) => /LocalBusiness/i.test(t)),
    hasFAQ: !!uniqueTypes.find((t) => /FAQPage|FAQ/i.test(t)),
    hasService: !!uniqueTypes.find((t) => /Service/i.test(t)),
    raw: rawParsed.map((r) => (r && typeof r === 'object' ? r : null)).filter(Boolean),
  };
}

// ── Microdata extraction ──────────────────────────────────────────────────────
// Parses itemscope/itemtype/itemprop attributes from raw HTML.
// Uses a sliding-window heuristic (2 KB look-ahead) to associate itemprop
// values with the nearest enclosing itemscope element.
function parseMicrodata(html: string): MicrodataItem[] {
  const items: MicrodataItem[] = [];
  const itemRe = /<[a-z][^>]*\bitemscope\b[^>]*/gi;
  let m: RegExpExecArray | null;
  while ((m = itemRe.exec(html)) !== null) {
    const tag = m[0];
    const typeMatch = tag.match(/\bitemtype=["']([^"']+)["']/i);
    const idMatch = tag.match(/\bitemid=["']([^"']+)["']/i);
    const typeUrl = typeMatch?.[1]?.trim() ?? '';
    const typeName = typeUrl.split('/').filter(Boolean).pop() ?? typeUrl;
    if (!typeName) continue;

    // Look-ahead: find itemprop attrs in the next 3 KB
    const lookahead = html.slice(m.index, m.index + 3000);
    const propRe = /\bitemprop=["']([^"']+)["'][^>]*(?:content=["']([^"']+)["']|>([^<]*))/gi;
    const props: Record<string, string[]> = {};
    let pm: RegExpExecArray | null;
    while ((pm = propRe.exec(lookahead)) !== null) {
      const name = pm[1].trim();
      const value = (pm[2] ?? pm[3] ?? '').replace(/<[^>]+>/g, '').trim();
      if (name && value) (props[name] ??= []).push(value.slice(0, 500));
    }
    items.push({
      type: typeName,
      ...(idMatch ? { id: idMatch[1] } : {}),
      properties: props,
    });
    if (items.length >= 50) break; // Safety cap
  }
  return items;
}

// ── RDFa Lite extraction ──────────────────────────────────────────────────────
// Extracts property/content pairs from RDFa Lite attributes.
// Handles schema: and vocab: CURIE prefixes as-is (no prefix resolution needed
// for downstream scoring — the raw property name is sufficient).
function parseRdfa(html: string): RdfaTriple[] {
  const triples: RdfaTriple[] = [];
  // Match tags that carry a property= attribute
  const tagRe = /<[a-z][^>]*\bproperty=["']([^"']+)["'][^>]*/gi;
  let tm: RegExpExecArray | null;
  while ((tm = tagRe.exec(html)) !== null) {
    const property = tm[1].trim();
    if (!property) continue;
    const tag = tm[0];
    // content= attribute takes priority (invisible to readers, machine-readable)
    const contentMatch = tag.match(/\bcontent=["']([^"']+)["']/i);
    // typeof= on same element gives us the subject type
    const typeofMatch = tag.match(/\btypeof=["']([^"']+)["']/i);
    // resource= or about= gives us the subject URI
    const subjectMatch = tag.match(/\b(?:resource|about)=["']([^"']+)["']/i);
    if (contentMatch) {
      triples.push({
        ...(subjectMatch ? { subject: subjectMatch[1] } : typeofMatch ? { subject: typeofMatch[1] } : {}),
        property,
        value: contentMatch[1].trim().slice(0, 500),
        ...(typeofMatch ? { objectType: typeofMatch[1] } : {}),
      });
    } else {
      // Fall back to inner text of element (grab next closing tag's text)
      const afterTag = html.slice((tm.index ?? 0) + tag.length, (tm.index ?? 0) + tag.length + 300);
      const text = afterTag.replace(/<[^>]+>/g, '').trim().split(/\n/)[0]?.trim() ?? '';
      if (text) {
        triples.push({
          ...(subjectMatch ? { subject: subjectMatch[1] } : {}),
          property,
          value: text.slice(0, 500),
        });
      }
    }
    if (triples.length >= 120) break; // Safety cap
  }
  return triples;
}

// ── JSON-LD entity flattening ─────────────────────────────────────────────────
// Normalises raw JSON-LD (including @graph containers) into a flat entity list
// that downstream consumers can query without traversing nested structures.
function flattenJsonLdEntities(raw: any[]): NormalizedEntity[] {
  const seen = new Set<string>();
  const entities: NormalizedEntity[] = [];

  function extract(node: any) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) return;
    if (Array.isArray(node['@graph'])) { node['@graph'].forEach(extract); return; }

    const rawType = node['@type'];
    if (!rawType) return;
    const typeStr = Array.isArray(rawType)
      ? String(rawType[0])
      : typeof rawType === 'string' ? rawType : String(rawType);
    const id = typeof node['@id'] === 'string' ? node['@id'] : undefined;
    const key = `${typeStr}:${id ?? node.name ?? JSON.stringify(node).slice(0, 40)}`;
    if (seen.has(key)) return;
    seen.add(key);

    // Strip JSON-LD control keys; keep everything else as properties
    const { '@type': _t, '@id': _i, '@context': _c, '@graph': _g, ...props } = node as Record<string, unknown>;
    entities.push({
      ...(id ? { id } : {}),
      type: typeStr.split('/').filter(Boolean).pop() ?? typeStr,
      ...(typeof node.name === 'string' ? { name: node.name } : {}),
      source: 'json-ld',
      properties: props,
    });

    // Recurse into nested typed objects
    for (const v of Object.values(props)) {
      if (v && typeof v === 'object') extract(v);
      if (Array.isArray(v)) v.forEach(extract);
    }
  }

  raw.forEach(extract);
  return entities;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function uniqueNonEmpty(items: Array<string | undefined | null>, limit = 5): string[] {
  return Array.from(
    new Set(items.map((item) => String(item || '').trim()).filter(Boolean)),
  ).slice(0, limit);
}

function detectFrameworkSignatures(html: string): string[] {
  const signatures: string[] = [];
  const raw = html || '';

  if (/(data-reactroot|_reactRootContainer|react-refresh|__REACT_DEVTOOLS_GLOBAL_HOOK__)/i.test(raw)) {
    signatures.push('react');
  }
  if (/(id=["']__next["']|__NEXT_DATA__)/i.test(raw)) {
    signatures.push('nextjs');
  }
  if (/(data-v-|__NUXT__|id=["']__nuxt["'])/i.test(raw)) {
    signatures.push('vue');
  }
  if (/(ng-version|<app-root|angular)/i.test(raw)) {
    signatures.push('angular');
  }
  if (/(vite\/client|_vite|vite)/i.test(raw)) {
    signatures.push('vite');
  }

  return signatures;
}

function buildJavaScriptDetection(params: {
  initialHtml?: string;
  initialData?: ScrapeResult['data'] | null;
  finalData: ScrapeResult['data'];
  crawlFallbackTriggered: boolean;
}): JavaScriptDetectionReport {
  const initialHtml = params.initialHtml || params.finalData.html || '';
  const initialData = params.initialData || params.finalData;
  const finalData = params.finalData;

  const initialWordCount = Number(initialData.wordCount || 0);
  const finalWordCount = Math.max(0, Number(finalData.wordCount || 0));
  const scriptCount = (initialHtml.match(/<script/gi) || []).length;
  const frameworkSignatures = detectFrameworkSignatures(initialHtml);
  const shellDomDetected =
    /(id=["']root["']|id=["']app["']|id=["']__next["']|id=["']__nuxt["'])/i.test(initialHtml) &&
    initialWordCount < 80;

  const baselineDensity = clamp01(initialWordCount / 350);
  const schemaLift = (initialData.structuredData?.jsonLdCount || 0) > 0 ? 0.08 : 0;
  const linkLift = (initialData.links?.internal || 0) > 5 ? 0.06 : 0;
  const scriptPenalty = Math.min(0.4, scriptCount * 0.04);
  const htmlContentRatio = clamp01(baselineDensity + schemaLift + linkLift - scriptPenalty);
  const hasPrimaryContentInHtml =
    initialWordCount >= 80 ||
    ((initialData.headings?.h1?.length || 0) > 0 && initialWordCount >= 30) ||
    ((initialData.structuredData?.jsonLdCount || 0) > 0 && initialWordCount >= 30);

  const serverRenderedEntities = uniqueNonEmpty([
    initialData.title,
    initialData.headings?.h1?.[0],
    initialData.headings?.h2?.[0],
    initialData.headings?.h2?.[1],
  ]);

  const jsDependencyScore = clamp01(
    (shellDomDetected ? 0.4 : 0) +
    Math.min(0.35, frameworkSignatures.length * 0.12) +
    (hasPrimaryContentInHtml ? 0 : 0.22) +
    (initialWordCount < 30 ? 0.18 : 0) +
    Math.min(0.2, scriptCount * 0.02),
  );

  const hydrationDelta = finalWordCount > 0
    ? clamp01((finalWordCount - initialWordCount) / Math.max(finalWordCount, 1))
    : 0;
  const criticalContentLoadedLate = hydrationDelta > 0.35 || (!hasPrimaryContentInHtml && finalWordCount >= 120);
  const blockedByExecutionTime =
    params.crawlFallbackTriggered ||
    (shellDomDetected && finalWordCount > Math.max(initialWordCount * 2, 120));

  const visibleAfter500ms = uniqueNonEmpty([
    initialData.title,
    initialData.headings?.h1?.[0],
    initialData.headings?.h2?.[0],
  ], 4);
  const visibleAfter1500ms = uniqueNonEmpty([
    finalData.title,
    finalData.headings?.h1?.[0],
    finalData.headings?.h2?.[0],
    finalData.headings?.h2?.[1],
  ], 6);
  const lostContentPercentage = Math.max(
    0,
    Math.min(
      100,
      Math.round(finalWordCount > 0 ? (1 - initialWordCount / Math.max(finalWordCount, 1)) * 100 : 0),
    ),
  );

  const estimatedFctDelay =
    typeof finalData.lcpMs === 'number'
      ? Math.round(finalData.lcpMs)
      : shellDomDetected
        ? Math.round(500 + hydrationDelta * 1000)
        : 0;
  const renderBlockingScore = clamp01(
    (shellDomDetected ? 0.35 : 0) +
    Math.min(0.25, scriptCount * 0.03) +
    (criticalContentLoadedLate ? 0.2 : 0) +
    (estimatedFctDelay > 1500 ? 0.15 : estimatedFctDelay > 500 ? 0.08 : 0),
  );
  const criticalPathJs = shellDomDetected || scriptCount >= 4 || (frameworkSignatures.length > 0 && !hasPrimaryContentInHtml);

  let classification: JavaScriptSiteClassification;
  if (htmlContentRatio > 0.7) classification = 'static_indexable';
  else if (hydrationDelta < 0.4) classification = 'hybrid_rendered';
  else if (jsDependencyScore > 0.7) classification = 'csr_dependent_spa';
  else classification = 'crawler_invisible_mode';

  if (!hasPrimaryContentInHtml && lostContentPercentage >= 85) {
    classification = 'crawler_invisible_mode';
  }

  const jsRiskScore = Math.round(
    (
      jsDependencyScore * 0.35 +
      hydrationDelta * 0.25 +
      (lostContentPercentage / 100) * 0.25 +
      renderBlockingScore * 0.15
    ) * 100,
  );

  return {
    html_presence_scan: {
      html_content_ratio: Number(htmlContentRatio.toFixed(3)),
      has_primary_content_in_html: hasPrimaryContentInHtml,
      server_rendered_entities: serverRenderedEntities,
    },
    js_dependency_detection: {
      js_dependency_score: Number(jsDependencyScore.toFixed(3)),
      framework_signatures: frameworkSignatures,
      shell_dom_detected: shellDomDetected,
    },
    hydration_completion_detection: {
      hydration_delta: Number(hydrationDelta.toFixed(3)),
      critical_content_loaded_late: criticalContentLoadedLate,
      blocked_by_execution_time: blockedByExecutionTime,
    },
    crawl_simulation_js: {
      visible_after_500ms: visibleAfter500ms,
      visible_after_1500ms: visibleAfter1500ms,
      lost_content_percentage: lostContentPercentage,
      crawl_fallback_triggered: params.crawlFallbackTriggered,
    },
    render_blocking_detection: {
      render_blocking_score: Number(renderBlockingScore.toFixed(3)),
      critical_path_js: criticalPathJs,
      first_contentful_text_delay_ms: estimatedFctDelay,
    },
    classification,
    js_risk_score: jsRiskScore,
  };
}

/**
 * fetchMs: time for the GET and its body only. The rest of this function
 * parses the page and fetches robots.txt, the sitemap, llms.txt and other
 * site files, which is not page load. seocontrol.app (17 Dec 2026) failed R01
 * "Page loads within 3 seconds" with 4,725 ms measured around all of it.
 */
async function fetchFallback(url: string, timeoutMs: number): Promise<ScrapeResult & { fetchMs?: number }> {
  console.log(`[Scraper] HTTP fetch fallback for ${url}`);
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const fetchStart = Date.now();
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': pickUA(),
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
        'Accept-Encoding': 'gzip, deflate, br',
        'Cache-Control': 'no-cache',
      },
    });

    const html = await res.text();
    const fetchMs = Date.now() - fetchStart;
    console.log(`[Scraper] Fetch got ${html.length} chars from ${url} in ${fetchMs} ms`);

    const data = parseHtml(html, url);

    // Same site-file logic as every other method (follows the page's own
    // cross-site redirect, e.g. peerpush.net -> peerpush.com).
    await refreshSiteFiles(new URL(url), data);

    return { url, data, fetchMs };
  } finally {
    clearTimeout(t);
  }
}

function normalizeComparableText(input?: string): string {
  return String(input || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function isScrapeResultUsable(result: ScrapeResult | null | undefined): boolean {
  if (!result?.data) return false;
  const wordCount = result.data.wordCount || 0;
  const hasTitle = Boolean(normalizeComparableText(result.data.title));
  const hasHeadings =
    (result.data.headings?.h1?.length || 0) > 0 ||
    (result.data.headings?.h2?.length || 0) > 0;
  const hasStructuredEvidence = (result.data.structuredData?.jsonLdCount || 0) > 0;
  // Signal tier requires stricter quality, but we need at least 2 methods to succeed
  // Lower threshold from 50 to 30 words to allow more methods to pass
  return wordCount >= 30 && (hasTitle || hasHeadings || hasStructuredEvidence);
}

/**
 * Why isScrapeResultUsable rejected a capture. The stage message always said
 * "Word count N below threshold", so a 2,363-word Geekflare capture with no
 * title or headings (aivis.biz, 15 Dec 2026) read as thin content.
 */
function unusableReason(result: ScrapeResult | null | undefined): string {
  const wordCount = result?.data?.wordCount || 0;
  if (wordCount < 30) return `Word count ${wordCount} below threshold (30)`;
  return `No title, headings or JSON-LD in capture (${wordCount} words)`;
}

/**
 * Geekflare's markdown output has no separate title field. Take the title and
 * headings from the markdown itself so the capture can pass the usability check.
 */
export function headingsFromMarkdown(markdown: string): { title: string; h1: string[]; h2: string[] } {
  const h1: string[] = [];
  const h2: string[] = [];
  for (const line of String(markdown || '').split('\n')) {
    const m = /^(#{1,2})\s+(.+?)\s*#*\s*$/.exec(line.trim());
    if (!m) continue;
    const text = m[2].replace(/[*_`[\]]/g, '').trim();
    if (!text) continue;
    (m[1] === '#' ? h1 : h2).push(text.slice(0, 300));
  }
  return { title: h1[0] || '', h1, h2 };
}

function getMethodTierBonus(method: ScrapeMethod, tier: ScrapeExecutionTier): number {
  switch (tier) {
    case 'observer':
      return method === 'playwright' ? 40 : method === 'http_fetch' ? 8 : 0;
    case 'starter':
      return method === 'playwright' ? 42 : method === 'http_fetch' ? 12 : 0;
    case 'alignment':
      return method === 'geekflare_scrape' ? 38 : method === 'playwright' ? 34 : 0;
    case 'signal':
    case 'agency':
      return method === 'browser_worker'
        ? 48
        : method === 'cf_browser_run'
          ? 46
          : method === 'geekflare_scrape'
            ? 32
            : method === 'playwright'
              ? 28
              : 10;
    case 'scorefix':
      return method === 'browser_worker'
        ? 56
        : method === 'cf_browser_run'
          ? 52
          : method === 'geekflare_scrape'
            ? 34
            : method === 'playwright'
              ? 30
              : -100;
    default:
      return 0;
  }
}

function scoreScrapeCandidate(
  method: ScrapeMethod,
  result: ScrapeResult,
  tier: ScrapeExecutionTier,
): number {
  const wordCount = Math.min(result.data.wordCount || 0, 1200);
  const jsonLdCount = Math.min(result.data.structuredData?.jsonLdCount || 0, 8);
  const uniqueTypes = Math.min(result.data.structuredData?.uniqueTypes?.length || 0, 6);
  const hasFaq =
    Boolean(result.data.structuredData?.hasFAQ) ||
    Boolean(result.data.questionH2Count && result.data.questionH2Count > 0);
  const hasCanonical = Boolean(normalizeComparableText(result.data.canonical));
  const hasTitle = Boolean(normalizeComparableText(result.data.title));
  const hasHeadings =
    (result.data.headings?.h1?.length || 0) > 0 ||
    (result.data.headings?.h2?.length || 0) > 0;
  const hasLlms = Boolean(result.data.llmsTxt?.present);
  const hasSitemap = Boolean(result.data.sitemap?.present);

  return (
    getMethodTierBonus(method, tier) +
    wordCount / 12 +
    jsonLdCount * 10 +
    uniqueTypes * 6 +
    (hasFaq ? 10 : 0) +
    (hasCanonical ? 8 : 0) +
    (hasTitle ? 6 : 0) +
    (hasHeadings ? 6 : 0) +
    (hasLlms ? 3 : 0) +
    (hasSitemap ? 3 : 0)
  );
}

function buildCrossReferenceNote(selected: ScrapeCandidate, others: ScrapeCandidate[]): string {
  if (others.length === 0) return 'selected_best';

  const selectedTitle = normalizeComparableText(selected.result.data.title);
  const selectedCanonical = normalizeComparableText(selected.result.data.canonical);
  const selectedH1 = normalizeComparableText(selected.result.data.headings?.h1?.[0]);
  const selectedFaq = Boolean(selected.result.data.structuredData?.hasFAQ || selected.result.data.questionH2Count);
  const selectedJsonLd = (selected.result.data.structuredData?.jsonLdCount || 0) > 0;

  let crossReferenced = 0;
  const matchedSignals = new Set<string>();

  for (const other of others) {
    const otherTitle = normalizeComparableText(other.result.data.title);
    const otherCanonical = normalizeComparableText(other.result.data.canonical);
    const otherH1 = normalizeComparableText(other.result.data.headings?.h1?.[0]);
    const otherFaq = Boolean(other.result.data.structuredData?.hasFAQ || other.result.data.questionH2Count);
    const otherJsonLd = (other.result.data.structuredData?.jsonLdCount || 0) > 0;

    const localMatches: string[] = [];
    if (selectedTitle && selectedTitle === otherTitle) localMatches.push('title');
    if (selectedCanonical && selectedCanonical === otherCanonical) localMatches.push('canonical');
    if (selectedH1 && selectedH1 === otherH1) localMatches.push('h1');
    if (selectedFaq && otherFaq) localMatches.push('faq');
    if (selectedJsonLd && otherJsonLd) localMatches.push('jsonld');

    if (localMatches.length > 0) {
      crossReferenced += 1;
      localMatches.forEach((signal) => matchedSignals.add(signal));
    }
  }

  const signals = Array.from(matchedSignals).sort().join(',') || 'none';
  return `selected_best;xref=${crossReferenced}/${others.length};signals=${signals}`;
}

function chooseBestScrapeCandidate(
  candidates: ScrapeCandidate[],
  tier: ScrapeExecutionTier,
): ScrapeCandidate | null {
  if (candidates.length === 0) return null;
  return [...candidates].sort((left, right) => {
    if (right.score !== left.score) return right.score - left.score;
    const rightMethodBonus = getMethodTierBonus(right.method, tier);
    const leftMethodBonus = getMethodTierBonus(left.method, tier);
    if (rightMethodBonus !== leftMethodBonus) return rightMethodBonus - leftMethodBonus;
    return (right.result.data.wordCount || 0) - (left.result.data.wordCount || 0);
  })[0];
}

export async function scrapeWebsite(inputUrl: string, opts?: ScrapeWebsiteOptions): Promise<ScrapeResult> {
  const startTime = new Date().getTime();
  const bragId = randomUUID();
  const pipelineSteps: BragPipelineStep[] = [];
  const tier = normalizeScrapeTier(opts?.tier);
  const profile = getScrapeTierProfile(tier);

  // ── Diagnostic stage tracking ──────────────────────────────────────────────
  const stages: StageResult[] = [];
  const addStage = (stage: ScrapeStage, status: "passed" | "failed" | "skipped", elapsedMs: number, details?: Record<string, unknown>, code?: string, message?: string, reason?: string) => {
    const stageResult = createStageResult(stage, status, elapsedMs, details, code, message, reason);
    stages.push(stageResult);
    logStageResult(stageResult, bragId);
  };

  /** Attach BRAG metadata to any result before returning */
  function attachBrag(result: ScrapeResult, method: ScrapeMethod): ScrapeResult {
    return {
      ...result,
      scrapeMethod: method,
      bragInfo: {
        method,
        brag_id: bragId,
        pipeline: pipelineSteps,
        total_ms: new Date().getTime() - startTime,
      },
    };
  }

  // Defense-in-depth: reject private/local targets even if the caller forgot.
  // Runs in every environment (staging and preview deploys reach internal
  // networks too) and resolves DNS, so a public-looking hostname that points at
  // a private address is refused. Dev-only escape hatch:
  // ALLOW_PRIVATE_ANALYZE_TARGETS=true (ignored in production).
  {
    const urlCheck = await normalizeAndResolvePublicHttpUrl(inputUrl);
    if (!urlCheck.ok) {
      addStage("url_validation", "failed", 0, { url: inputUrl, error: urlCheck.error }, "URL_BLOCKED", urlCheck.error);
      throw new Error(`[Scraper] Blocked URL: ${urlCheck.error}`);
    }
  }

  const parsedUrl = new URL(inputUrl);
  addStage("url_validation", "passed", 0, { url: parsedUrl.href, hostname: parsedUrl.hostname });

  const cachedExtraction = await getCachedOrFreshExtraction(parsedUrl.href, Boolean(opts?.ignoreCache));
  if (cachedExtraction) {
    const cachedMethod: ScrapeMethod = isScrapeMethod(cachedExtraction.scrapeMethod)
      ? cachedExtraction.scrapeMethod
      : 'http_fetch';
    pipelineSteps.push({
      method: cachedMethod,
      attempted: true,
      success: true,
      duration_ms: new Date().getTime() - startTime,
      word_count: Number(cachedExtraction.data?.wordCount || 0),
      note: `cache_hit_${EXTRACTION_CACHE_TTL_HOURS}h`,
    });
    addStage("cache_lookup", "passed", new Date().getTime() - startTime, {
      url: parsedUrl.href,
      method: cachedMethod,
      wordCount: Number(cachedExtraction.data?.wordCount || 0),
      ttlHours: EXTRACTION_CACHE_TTL_HOURS,
    });
    console.log(`[Scraper] Cache hit: ${parsedUrl.href} (ttl=${EXTRACTION_CACHE_TTL_HOURS}h); refreshing site files`);
    if (cachedExtraction.data) await refreshSiteFiles(parsedUrl, cachedExtraction.data);
    return attachBrag(
      {
        ...cachedExtraction,
        url: cachedExtraction.url || parsedUrl.href,
      },
      cachedMethod,
    );
  }
  addStage("cache_lookup", "skipped", new Date().getTime() - startTime, { url: parsedUrl.href }, undefined, undefined, "cache_miss");

  // Ethical compliance: respect robots.txt Crawl-delay before the main scrape.
  // We do a lightweight pre-fetch of robots.txt (shared with enrichParsedData later).
  // If Crawl-delay is declared and exceeds our default, we honour the larger value.
  let robotsCrawlDelayMs: number | undefined;
  // Crawl-delay belongs to the host that actually serves the page
  // (peerpush.net -> peerpush.com); resolve once and reuse for site files.
  const siteFilesUrl = await resolveFinalPageUrl(parsedUrl);
  try {
    const preRobots = await fetchRobotsForOrigin(siteFilesUrl.origin);
    if (preRobots.crawlDelayS !== undefined) {
      robotsCrawlDelayMs = Math.round(preRobots.crawlDelayS * 1000);
    }
    addStage("robots_pre_fetch", "passed", new Date().getTime() - startTime, {
      origin: siteFilesUrl.origin,
      ...(siteFilesUrl.origin !== parsedUrl.origin ? { redirectedFrom: parsedUrl.origin } : {}),
      crawlDelayS: preRobots.crawlDelayS,
      fetched: preRobots.fetched,
    });
  } catch (e: any) {
    addStage("robots_pre_fetch", "failed", new Date().getTime() - startTime, { origin: parsedUrl.origin }, "ROBOTS_FETCH_ERROR", e?.message || "Unknown error");
  }
  await enforceCrawlDelay(
    parsedUrl.hostname,
    robotsCrawlDelayMs !== undefined
      ? Math.max(robotsCrawlDelayMs, DEFAULT_CRAWL_DELAY_MS)
      : DEFAULT_CRAWL_DELAY_MS,
  );
  addStage("crawl_delay", "passed", new Date().getTime() - startTime, {
    hostname: parsedUrl.hostname,
    delayMs: robotsCrawlDelayMs !== undefined ? Math.max(robotsCrawlDelayMs, DEFAULT_CRAWL_DELAY_MS) : DEFAULT_CRAWL_DELAY_MS,
  });

  console.log(`[Scraper] Starting scrape: ${parsedUrl.href} (brag=${bragId.slice(0, 8)})`);

  // Budget tuned to keep /api/analyze under proxy limits (raised for 3-method pipeline).
  const SCRAPE_BUDGET_MS = Number(process.env.SCRAPE_BUDGET_MS || 28_000);
  const attemptedMethods = new Set<ScrapeMethod>();
  const candidates: ScrapeCandidate[] = [];
  let thinHttpResult: ScrapeResult | null = null;

  const appendStepNote = (method: ScrapeMethod, note: string) => {
    for (let i = pipelineSteps.length - 1; i >= 0; i -= 1) {
      if (pipelineSteps[i].method !== method) continue;
      const existing = pipelineSteps[i].note ? `${pipelineSteps[i].note}; ` : '';
      pipelineSteps[i] = { ...pipelineSteps[i], note: `${existing}${note}` };
      break;
    }
  };

  const pushCandidate = (method: ScrapeMethod, result: ScrapeResult) => {
    if (!isScrapeResultUsable(result)) return;
    candidates.push({
      method,
      result,
      score: scoreScrapeCandidate(method, result, tier),
    });
  };

  const enrichParsedData = (data: ScrapeResult['data']) => refreshSiteFiles(parsedUrl, data, siteFilesUrl);

  // page_load_ms must describe the target page, not this scraper. Before
  // 15 Dec 2026 it was the wall time of the whole multi-method pipeline
  // (aivis.biz: 4,808 ms while the page answered in ~0.15 s and the
  // http_fetch step took 273 ms), which failed R01 "Page loads within 3
  // seconds" for fast sites.
  let measuredHttpFetchMs: number | null = null;
  let measuredBrowserMs: number | null = null;
  const measuredPageLoad = (): { pageLoadMs: number | undefined; pageLoadSource: string } => {
    if (measuredHttpFetchMs !== null) return { pageLoadMs: measuredHttpFetchMs, pageLoadSource: 'http_fetch_response' };
    if (measuredBrowserMs !== null) return { pageLoadMs: measuredBrowserMs, pageLoadSource: 'cf_browser_run_render' };
    return { pageLoadMs: undefined, pageLoadSource: 'not_measured' };
  };

  const runHttpFetch = async (phase: 'confirm' | 'fallback'): Promise<void> => {
    attemptedMethods.add('http_fetch');
    const remaining = SCRAPE_BUDGET_MS - (new Date().getTime() - startTime);
    if (profile.httpTimeoutMs <= 0) {
      pipelineSteps.push({
        method: 'http_fetch', attempted: false, success: false, duration_ms: 0, word_count: 0,
        note: 'disabled_for_tier',
      });
      addStage("fetch", "skipped", 0, { method: 'http_fetch', phase }, undefined, undefined, 'disabled_for_tier');
      return;
    }
    if (remaining <= 1500) {
      pipelineSteps.push({
        method: 'http_fetch', attempted: false, success: false, duration_ms: 0, word_count: 0,
        note: 'budget_exhausted',
      });
      addStage("fetch", "skipped", 0, { method: 'http_fetch', phase, remaining }, undefined, undefined, 'budget_exhausted');
      return;
    }

    const stepStart = new Date().getTime();
    try {
      const timeoutMs = Math.min(profile.httpTimeoutMs, Math.max(1500, remaining - 250));
      const result = await fetchFallback(parsedUrl.href, timeoutMs);
      thinHttpResult = result;
      // Time for one plain GET of the page, the closest thing this pipeline has
      // to what an AI crawler experiences. Used as page_load_ms (see below).
      if (measuredHttpFetchMs === null) measuredHttpFetchMs = result.fetchMs ?? new Date().getTime() - stepStart;
      const wordCount = result.data.wordCount || 0;
      const usable = isScrapeResultUsable(result);
      pipelineSteps.push({
        method: 'http_fetch', attempted: true, success: usable,
        duration_ms: new Date().getTime() - stepStart, word_count: wordCount,
        note: phase === 'confirm' ? 'cross_ref_requested' : undefined,
      });
      addStage("fetch", usable ? "passed" : "failed", new Date().getTime() - stepStart, {
        method: 'http_fetch',
        phase,
        wordCount,
        usable,
        timeoutMs,
        url: parsedUrl.href,
      }, usable ? undefined : "THIN_CONTENT", usable ? undefined : unusableReason(result));

      if (usable) {
        console.log(`[Scraper] HTTP fetch ${phase} produced ${wordCount} words`);
        pushCandidate('http_fetch', result);
      } else {
        console.log(`[Scraper] HTTP fetch ${phase} stayed thin (${wordCount} words)`);
      }
    } catch (error: any) {
      pipelineSteps.push({
        method: 'http_fetch', attempted: true, success: false,
        duration_ms: new Date().getTime() - stepStart, word_count: 0,
        note: (error?.message || String(error)).slice(0, 120),
      });
      addStage("fetch", "failed", new Date().getTime() - stepStart, {
        method: 'http_fetch',
        phase,
        url: parsedUrl.href,
      }, "FETCH_ERROR", error?.message || String(error));
      console.log(`[Scraper] HTTP fetch ${phase} failed (${error?.message || error})`);
    }
  };

  const runPlaywrightScrape = async (): Promise<void> => {
    if (playwrightBinaryMissing) {
      pipelineSteps.push({
        method: 'playwright', attempted: false, success: false, duration_ms: 0, word_count: 0,
        note: 'binary_missing_cached',
      });
      addStage("fetch", "skipped", 0, { method: 'playwright' }, undefined, undefined, 'binary_missing_cached');
      return;
    }
    attemptedMethods.add('playwright');
    const remaining = SCRAPE_BUDGET_MS - (new Date().getTime() - startTime);
    if (remaining <= 4500) {
      pipelineSteps.push({
        method: 'playwright', attempted: false, success: false, duration_ms: 0, word_count: 0,
        note: 'budget_exhausted',
      });
      addStage("fetch", "skipped", 0, { method: 'playwright', remaining }, undefined, undefined, 'budget_exhausted');
      return;
    }

    const stepStart = new Date().getTime();
    const playwrightBudgetMs = Math.min(10_000, remaining - 500);
    let page: Page | null = null;
    let context: import('playwright').BrowserContext | null = null;
    await acquireBrowserContextSlot();

    try {
      const browser = await getBrowser();

      // Fresh isolated context per scrape: rotated UA + optional egress proxy
      context = await withTimeout(
        browser.newContext({
          userAgent: pickUA(),
          viewport: { width: 1920, height: 1080 },
          ...(SCRAPER_PROXY_URL ? { proxy: { server: SCRAPER_PROXY_URL } } : {}),
        }),
        1500,
        'Playwright newContext'
      );
      page = await withTimeout(context.newPage(), 1500, 'Playwright newPage');

      // Override navigator.webdriver to avoid bot detection
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
      });

      // LCP observer, injected before navigation so it captures the first paint
      await page.addInitScript(() => {
        try {
          (window as any).__aivis_lcp = 0;
          const po = new PerformanceObserver((list) => {
            try {
              for (const entry of list.getEntries()) {
                if (entry && (entry as any).entryType === 'largest-contentful-paint') {
                  const v = (entry as any).renderTime || (entry as any).startTime || 0;
                  (window as any).__aivis_lcp = Math.max((window as any).__aivis_lcp || 0, v);
                }
              }
            } catch { /* PerformanceObserver entry processing — expected in sandboxed contexts */ }
          });
          po.observe({ type: 'largest-contentful-paint', buffered: true } as any);
        } catch { /* PerformanceObserver not available in this page context */ }
      });

      page.setDefaultNavigationTimeout(playwrightBudgetMs);
      page.setDefaultTimeout(playwrightBudgetMs);

      // Block non-essential resources (images, fonts, media), speeds up scrape 40-60%
      // Keeps JS + stylesheets so SPA hydration and @font-face references are preserved
      await page.route('**/*', (route) => {
        const rt = route.request().resourceType();
        if (rt === 'image' || rt === 'font' || rt === 'media') {
          route.abort().catch(() => { });
        } else {
          route.continue().catch(() => { });
        }
      });

      // Start with domcontentloaded (non-flaky baseline); framework signals + polling finish the wait.
      // networkidle alone is flaky for sites with WebSockets, polling, or analytics beacons.
      await withTimeout(
        page.goto(parsedUrl.href, { waitUntil: 'domcontentloaded', timeout: playwrightBudgetMs }),
        playwrightBudgetMs + 250,
        'Playwright goto'
      );

      // Smart hydration wait: resolves as soon as readyState=complete + framework signal found + no spinners.
      // Falls through silently on timeout, word-count polling catches remaining content gaps.
      const hydrationBudgetMs = Math.min(3000, Math.max(500, playwrightBudgetMs - 1500));
      await page.waitForFunction(
        () => {
          if (document.readyState !== 'complete') return false;
          // Framework hydration signals (Next.js, Nuxt, custom)
          const w = window as any;
          if (w.__NEXT_DATA__ !== undefined) return true;
          if (w.__NUXT__ !== undefined) return true;
          if (w.__AIVIS_BOOTSTRAPPED === true) return true;
          // Generic: no active loading spinners or skeleton screens
          const spinner = document.querySelector(
            '.loading, .skeleton, .spinner, [data-loading="true"], [aria-busy="true"]'
          );
          if (spinner) return false;
          return true;
        },
        { timeout: hydrationBudgetMs, polling: 200 }
      ).catch(() => { }); // Non-fatal, word-count polling below acts as fallback

      const THIN_WORD_THRESHOLD = 30;
      const POLL_INTERVAL_MS = 300;
      const MAX_EXTRA_WAIT_MS = Math.min(4000, playwrightBudgetMs - 1500);
      if (MAX_EXTRA_WAIT_MS > 0) {
        let waited = 0;
        let stablePasses = 0;
        let lastSnapshot = '';

        while (waited < MAX_EXTRA_WAIT_MS) {
          const snapshot = await page.evaluate(() => {
            const clone = document.body?.cloneNode(true) as HTMLElement;
            if (!clone) {
              return { wordCount: 0, signature: '' };
            }

            clone.querySelectorAll('script, style, noscript').forEach((el) => el.remove());
            const text = ((clone as any).innerText || clone.textContent || '').trim();
            const normalized = text.replace(/\s+/g, ' ').trim();
            const words = normalized.length > 0 ? normalized.split(' ').filter(Boolean) : [];
            const signature = normalized.slice(0, 2000);

            return {
              wordCount: words.length,
              signature,
            };
          }).catch(() => ({ wordCount: 0, signature: '' }));

          const enoughContent = snapshot.wordCount >= THIN_WORD_THRESHOLD;
          if (enoughContent && snapshot.signature === lastSnapshot) {
            stablePasses += 1;
          } else {
            stablePasses = enoughContent ? 1 : 0;
          }

          lastSnapshot = snapshot.signature;

          if (enoughContent && stablePasses >= 2) {
            break;
          }

          await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
          waited += POLL_INTERVAL_MS;
        }
      }

      const data = (await withTimeout(
        page.evaluate(() => {
          const title = document.title || '';
          const description = document.querySelector('meta[name="description"]')?.getAttribute('content') || '';
          const keywords = document.querySelector('meta[name="keywords"]')?.getAttribute('content') || '';
          const ogTitle = document.querySelector('meta[property="og:title"]')?.getAttribute('content') || '';
          const ogDescription = document.querySelector('meta[property="og:description"]')?.getAttribute('content') || '';
          const ogImage = document.querySelector('meta[property="og:image"]')?.getAttribute('content') || '';
          // querySelector returns the first match, which satisfies the OGP
          // first-tag-wins conflict rule.
          const ogType = document.querySelector('meta[property="og:type"]')?.getAttribute('content') || '';
          const ogUrl = document.querySelector('meta[property="og:url"]')?.getAttribute('content') || '';
          const ogImageAlt = document.querySelector('meta[property="og:image:alt"]')?.getAttribute('content') || '';
          const ogImageWidth = document.querySelector('meta[property="og:image:width"]')?.getAttribute('content') || '';
          const ogImageHeight = document.querySelector('meta[property="og:image:height"]')?.getAttribute('content') || '';
          const articlePublishedTime = document.querySelector('meta[property="article:published_time"]')?.getAttribute('content') || '';
          const articleModifiedTime = document.querySelector('meta[property="article:modified_time"]')?.getAttribute('content') || '';
          const twitterCard = document.querySelector('meta[name="twitter:card"]')?.getAttribute('content') || '';
          const twitterTitle = document.querySelector('meta[name="twitter:title"]')?.getAttribute('content') || '';
          const twitterDescription = document.querySelector('meta[name="twitter:description"]')?.getAttribute('content') || '';
          const canonical = document.querySelector('link[rel="canonical"]')?.getAttribute('href') || '';

          const bodyClone = document.body.cloneNode(true) as HTMLElement;
          bodyClone.querySelectorAll('script, style, noscript').forEach((el) => el.remove());
          const body = (bodyClone.innerText || bodyClone.textContent || '').substring(0, 15000);

          const h1 = Array.from(document.querySelectorAll('h1')).map((el) => el.textContent?.trim() || '').slice(0, 10);
          const h2 = Array.from(document.querySelectorAll('h2')).map((el) => el.textContent?.trim() || '').slice(0, 20);
          const h3 = Array.from(document.querySelectorAll('h3')).map((el) => el.textContent?.trim() || '').slice(0, 30);
          // All headings in DOM order, for hierarchy validation (H1 first, no level skips)
          const headingSequence = Array.from(document.querySelectorAll('h1, h2, h3, h4, h5, h6'))
            .map((el) => ({
              level: parseInt(el.tagName.charAt(1), 10) as 1 | 2 | 3 | 4 | 5 | 6,
              text: (el.textContent || '').trim(),
            }))
            .filter((h) => h.text.length > 0)
            .slice(0, 60);

          const allLinks = Array.from(document.querySelectorAll('a[href]'));
          const currentHost = window.location.hostname;
          let internal = 0;
          let external = 0;
          const internalAnchors: Array<{ href: string; text: string; context: 'nav' | 'content' | 'footer' | 'header' | 'sidebar' }> = [];
          const genericAnchors = /^(click here|here|read more|learn more|link|more|this|go|see more|view|details)$/i;

          allLinks.forEach((link) => {
            const href = link.getAttribute('href') || '';
            const anchorText = (link.textContent || '').trim();
            if (href.startsWith('/') || href.includes(currentHost)) {
              internal++;
              if (internalAnchors.length < 50) {
                let context: 'nav' | 'content' | 'footer' | 'header' | 'sidebar' = 'content';
                const closest = link.closest('nav, footer, header, aside, [role="navigation"], [role="banner"], [role="contentinfo"], [role="complementary"]');
                if (closest) {
                  const tag = closest.tagName.toLowerCase();
                  const role = closest.getAttribute('role') || '';
                  if (tag === 'nav' || role === 'navigation') context = 'nav';
                  else if (tag === 'footer' || role === 'contentinfo') context = 'footer';
                  else if (tag === 'header' || role === 'banner') context = 'header';
                  else if (tag === 'aside' || role === 'complementary') context = 'sidebar';
                }
                internalAnchors.push({ href, text: anchorText.slice(0, 120), context });
              }
            } else if (href.startsWith('http')) {
              external++;
            }
          });

          const descriptiveCount = internalAnchors.filter((anchor) => anchor.text.length > 2 && !genericAnchors.test(anchor.text)).length;
          const descriptiveAnchorRatio = internalAnchors.length > 0 ? descriptiveCount / internalAnchors.length : 0;

          const allImages = Array.from(document.querySelectorAll('img'));
          const images = allImages.length;
          const imagesWithAlt = allImages.filter((img) => {
            const alt = img.getAttribute('alt');
            return alt !== null && alt.trim().length > 0;
          }).length;
          const imageDetails = allImages
            .map((img) => ({
              src: img.getAttribute('src') || img.getAttribute('data-src') || '',
              alt: (img.getAttribute('alt') || '').trim(),
            }))
            .filter((img) => img.src.length > 0)
            .slice(0, 15);
          const wordCount = body.split(/\s+/).filter((w) => w.length > 0).length;
          const html = document.documentElement.outerHTML.substring(0, 100000);
          const ld = Array.from(document.querySelectorAll('script[type="application/ld+json"]'))
            .map((s) => (s.textContent || '').substring(0, 80_000))
            .filter(Boolean)
            .slice(0, 15);
          const lang = document.documentElement.getAttribute('lang') || undefined;
          const hreflangEls = Array.from(document.querySelectorAll('link[rel="alternate"][hreflang]'));
          const hreflang = hreflangEls.map((el) => el.getAttribute('hreflang') || '').filter(Boolean);

          return {
            title,
            body,
            html,
            ldJson: ld,
            meta: {
              description, keywords, ogTitle, ogDescription, ogImage,
              ogType, ogUrl, ogImageAlt, ogImageWidth, ogImageHeight,
              articlePublishedTime, articleModifiedTime,
              twitterCard, twitterTitle, twitterDescription,
            },
            headings: { h1, h2, h3, sequence: headingSequence },
            canonical,
            links: { internal, external, internalAnchors, descriptiveAnchorRatio },
            images,
            imagesWithAlt,
            imageDetails,
            wordCount,
            lang,
            hreflang: hreflang.length > 0 ? hreflang : undefined,
            robots: { fetched: false },
            structuredData: {
              jsonLdCount: 0,
              malformedJsonLdCount: 0,
              types: {},
              uniqueTypes: [],
              hasLocalBusiness: false,
              hasFAQ: false,
              hasService: false,
              raw: [],
            },
            questionH2Count: 0,
            questionH2s: [],
            hasTldr: false,
            tldrText: undefined,
            tldrPosition: 'none' as const,
          };
        }),
        playwrightBudgetMs,
        'Playwright evaluate'
      )) as unknown as EvalData;

      try {
        const lcpMs = await withTimeout(page.evaluate(() => (window as any).__aivis_lcp || 0), 800, 'LCP eval');
        data.lcpMs = typeof lcpMs === 'number' ? Math.round(lcpMs) : 0;
      } catch (e: any) {
        console.warn('[Scraper] LCP measurement failed (non-fatal):', e?.message);
      }

      try {
        if (Array.isArray(data.ldJson) && data.ldJson.length > 0) {
          data.structuredData = parseJsonLdStrings(data.ldJson);
        }
      } catch (error: any) {
        console.warn('[Scraper] JSON-LD parse error', error?.message || error);
      }

      try {
        const h2s: string[] = data.headings?.h2 || [];
        const questionRe = /\?|^(who|what|when|where|why|how|is|are|does|do|can|should|which)\b/i;
        const questionH2s = h2s.filter((text) => questionRe.test(text));
        data.questionH2Count = questionH2s.length;
        data.questionH2s = questionH2s;

        const body = data.body as string;
        const markerRe = /\btl;dr\b|\bsummary[:-]|\bin short\b|\bto summarize\b|\bkey takeaways\b/i;
        const markerMatch = body?.match(markerRe);
        if (body && markerMatch) {
          const idx = markerMatch.index || 0;
          const slice = body.substring(idx, idx + 400);
          const end = slice.search(/\n\s*\n/);
          const tldrText = (end >= 0 ? slice.substring(0, end) : slice.substring(0, 200)).trim();
          data.hasTldr = Boolean(tldrText);
          data.tldrText = tldrText || undefined;
          data.tldrPosition = tldrText ? 'top' : 'none';
        }
      } catch (e: any) {
        console.warn('[Scraper] TLDR extraction failed (non-fatal):', e?.message);
      }

      await enrichParsedData(data as unknown as ScrapeResult['data']);

      let ocrData: import('./ocrService.js').OcrPageResult | undefined;
      if (data.imageDetails && data.imageDetails.length > 0) {
        try {
          const { ocrPageImages } = await import('./ocrService.js');
          ocrData = await ocrPageImages(data.imageDetails, parsedUrl.href);
          if (ocrData.images.length > 0) {
            console.log(`[Scraper]  OCR: ${ocrData.images.length}/${data.imageDetails.length} images yielded text (${ocrData.totalOcrWords} words, ${ocrData.processingTimeMs}ms)`);
          }
        } catch (ocrErr: any) {
          console.warn('[Scraper] OCR failed (non-fatal):', ocrErr?.message);
        }
      }

      const { ldJson: _ldJson, ...rest } = data;
      const result: ScrapeResult = {
        url: parsedUrl.href,
        data: {
          ...(rest as unknown as ScrapeResult['data']),
          ...(ocrData ? { ocrData } : {}),
        },
      };
      const wordCount = result.data.wordCount || 0;
      const usable = isScrapeResultUsable(result);
      pipelineSteps.push({
        method: 'playwright', attempted: true, success: usable,
        duration_ms: new Date().getTime() - stepStart, word_count: wordCount,
        note: 'render_html_schema_parse',
      });
      addStage("fetch", usable ? "passed" : "failed", new Date().getTime() - stepStart, {
        method: 'playwright',
        wordCount,
        usable,
        title: result.data.title?.substring(0, 100),
        h1Count: result.data.headings?.h1?.length || 0,
        jsonLdCount: result.data.structuredData?.jsonLdCount || 0,
        url: parsedUrl.href,
      }, usable ? undefined : "THIN_CONTENT", usable ? undefined : unusableReason(result));
      if (usable) {
        console.log(`[Scraper] Playwright scraped ${wordCount} words`);
        pushCandidate('playwright', result);
      }
    } catch (error: any) {
      if (isPlaywrightBinaryMissingError(error)) {
        playwrightBinaryMissing = true;
        console.error('[Scraper][CRITICAL] Playwright unavailable: missing browser binary. Run "npx playwright install --with-deps chromium" (or install at image build time).');
      }
      console.error('[Scraper] Playwright error:', error?.message || error);
      pipelineSteps.push({
        method: 'playwright', attempted: true, success: false,
        duration_ms: new Date().getTime() - stepStart, word_count: 0,
        note: (error?.message || String(error)).slice(0, 120),
      });
    } finally {
      releaseBrowserContextSlot();
      if (page) {
        try {
          await withTimeout(page.close(), 800, 'Playwright close page');
        } catch (e: any) { console.warn('[Scraper] Page close failed (possible leak):', e?.message); }
      }
      if (context) {
        try {
          await withTimeout(context.close(), 800, 'Playwright close context');
        } catch (e: any) { console.warn('[Scraper] Context close failed (possible leak):', e?.message); }
      }
    }
  };

  const runGeekflareScrape = async (): Promise<void> => {
    attemptedMethods.add('geekflare_scrape');
    const remaining = SCRAPE_BUDGET_MS - (new Date().getTime() - startTime);
    if (remaining <= 3000 || !isGeekflareAvailable()) {
      pipelineSteps.push({
        method: 'geekflare_scrape', attempted: false, success: false, duration_ms: 0, word_count: 0,
        note: remaining <= 3000 ? 'budget_exhausted' : 'not_configured',
      });
      return;
    }

    const stepStart = new Date().getTime();
    try {
      const gfResult = await scrapeGeekflare(parsedUrl.href, 'markdown-llm', { throwOnError: true });
      const body = (gfResult?.content || '').substring(0, MAX_BODY_CAPTURE_CHARS);
      const wordCount = body.split(/\s+/).filter((word: string) => word.length > 0).length;
      const mdHeadings = headingsFromMarkdown(body);
      const result: ScrapeResult = {
        url: parsedUrl.href,
        data: {
          title: gfResult?.title || mdHeadings.title,
          body,
          html: '',
          wordCount,
          ...(mdHeadings.h1.length || mdHeadings.h2.length
            ? { headings: { h1: mdHeadings.h1, h2: mdHeadings.h2, h3: [] } }
            : {}),
          ...(gfResult?.description ? { meta: { description: gfResult.description } } : {}),
        } as ScrapeResult['data'],
      };
      const usable = isScrapeResultUsable(result);
      pipelineSteps.push({
        method: 'geekflare_scrape', attempted: true, success: usable,
        duration_ms: new Date().getTime() - stepStart, word_count: wordCount,
        // null = Geekflare call failed or returned no text (reason is logged
        // under [geekflare]); not a page with zero words.
        note: gfResult ? 'markdown_llm' : 'markdown_llm_no_content',
      });
      addStage("fetch", usable ? "passed" : "failed", new Date().getTime() - stepStart, {
        method: 'geekflare_scrape',
        wordCount,
        usable,
        url: parsedUrl.href,
      }, usable ? undefined : "THIN_CONTENT", usable ? undefined : unusableReason(result));
      if (usable) {
        console.log(`[Scraper] Geekflare produced ${wordCount} words`);
        pushCandidate('geekflare_scrape', result);
      }
    } catch (error: any) {
      pipelineSteps.push({
        method: 'geekflare_scrape', attempted: true, success: false,
        duration_ms: new Date().getTime() - stepStart, word_count: 0,
        note: (error?.message || String(error)).slice(0, 120),
      });
      addStage("fetch", "failed", new Date().getTime() - stepStart, {
        method: 'geekflare_scrape',
        url: parsedUrl.href,
      }, "GEEKFLARE_ERROR", error?.message || String(error));
      console.log(`[Scraper] Geekflare failed (${error?.message || error})`);
    }
  };

  const runFirecrawlScrape = async (): Promise<void> => {
    attemptedMethods.add('firecrawl');
    const remaining = SCRAPE_BUDGET_MS - (new Date().getTime() - startTime);
    if (remaining <= 3000 || !isFirecrawlAvailable()) {
      pipelineSteps.push({
        method: 'firecrawl', attempted: false, success: false, duration_ms: 0, word_count: 0,
        note: remaining <= 3000 ? 'budget_exhausted' : 'not_configured',
      });
      return;
    }

    const stepStart = new Date().getTime();
    try {
      const enrichment = await extractPage(parsedUrl.href);
      const body = enrichment.markdown.substring(0, MAX_BODY_CAPTURE_CHARS);
      const wordCount = body.split(/\s+/).filter((word: string) => word.length > 0).length;
      const result: ScrapeResult = {
        url: parsedUrl.href,
        data: {
          title: enrichment.title || '',
          body,
          html: enrichment.html?.substring(0, MAX_HTML_CAPTURE_CHARS) || '',
          wordCount,
          ...(enrichment.description ? { meta: { description: enrichment.description } } : {}),
        } as ScrapeResult['data'],
      };
      const usable = isScrapeResultUsable(result);
      pipelineSteps.push({
        method: 'firecrawl', attempted: true, success: usable,
        duration_ms: new Date().getTime() - stepStart, word_count: wordCount,
        note: 'markdown_html_extraction',
      });
      addStage("fetch", usable ? "passed" : "failed", new Date().getTime() - stepStart, {
        method: 'firecrawl',
        wordCount,
        usable,
        url: parsedUrl.href,
      }, usable ? undefined : "THIN_CONTENT", usable ? undefined : unusableReason(result));
      if (usable) {
        console.log(`[Scraper] Firecrawl produced ${wordCount} words`);
        pushCandidate('firecrawl', result);
      }
    } catch (error: any) {
      pipelineSteps.push({
        method: 'firecrawl', attempted: true, success: false,
        duration_ms: new Date().getTime() - stepStart, word_count: 0,
        note: (error?.message || String(error)).slice(0, 120),
      });
      addStage("fetch", "failed", new Date().getTime() - stepStart, {
        method: 'firecrawl',
        url: parsedUrl.href,
      }, "FIRECRAWL_ERROR", error?.message || String(error));
      console.log(`[Scraper] Firecrawl failed (${error?.message || error})`);
    }
  };

  const runCfBrowserRun = async (): Promise<void> => {
    attemptedMethods.add('cf_browser_run');
    const remaining = SCRAPE_BUDGET_MS - (new Date().getTime() - startTime);
    if (remaining <= 3000 || !isCfBrowserRunAvailable()) {
      pipelineSteps.push({
        method: 'cf_browser_run', attempted: false, success: false, duration_ms: 0, word_count: 0,
        note: remaining <= 3000 ? 'budget_exhausted' : 'not_configured',
      });
      return;
    }

    const stepStart = new Date().getTime();
    try {
      // 10s aborted nike.com's rendered capture (15 Dec), so the score fell back
      // to raw HTML and moved 7 points between identical runs.
      const cfTimeout = Math.min(CF_BROWSER_RUN_TIMEOUT_MS, remaining - 500);
      const { html: cfHtml, browserMs } = await cfFetchContent(parsedUrl.href, cfTimeout);
      if (typeof browserMs === 'number' && Number.isFinite(browserMs) && measuredBrowserMs === null) {
        measuredBrowserMs = browserMs;
      }
      const parsed = parseHtml(cfHtml, parsedUrl.href, { rendered: true });
      parsed.html = cfHtml.substring(0, MAX_HTML_CAPTURE_CHARS);
      await enrichParsedData(parsed);
      const result: ScrapeResult = {
        url: parsedUrl.href,
        data: parsed,
      };
      const wordCount = result.data.wordCount || 0;
      const usable = isScrapeResultUsable(result);
      pipelineSteps.push({
        method: 'cf_browser_run', attempted: true, success: usable,
        duration_ms: new Date().getTime() - stepStart, word_count: wordCount,
        note: `browserMs=${browserMs};render_html_schema_parse`,
      });
      addStage("fetch", usable ? "passed" : "failed", new Date().getTime() - stepStart, {
        method: 'cf_browser_run',
        wordCount,
        usable,
        browserMs,
        url: parsedUrl.href,
      }, usable ? undefined : "THIN_CONTENT", usable ? undefined : unusableReason(result));
      if (usable) {
        console.log(`[Scraper] CF Browser Run produced ${wordCount} words`);
        pushCandidate('cf_browser_run', result);
      }
    } catch (error: any) {
      pipelineSteps.push({
        method: 'cf_browser_run', attempted: true, success: false,
        duration_ms: new Date().getTime() - stepStart, word_count: 0,
        note: (error?.message || String(error)).slice(0, 120),
      });
      addStage("fetch", "failed", new Date().getTime() - stepStart, {
        method: 'cf_browser_run',
        url: parsedUrl.href,
      }, "CF_BROWSER_RUN_ERROR", error?.message || String(error));
      console.log(`[Scraper] CF Browser Run failed (${error?.message || error})`);
    }
  };

  const runBrowserWorkerScrape = async (): Promise<void> => {
    attemptedMethods.add('browser_worker');
    const remaining = SCRAPE_BUDGET_MS - (new Date().getTime() - startTime);
    if (remaining <= 3000) {
      pipelineSteps.push({
        method: 'browser_worker', attempted: false, success: false, duration_ms: 0, word_count: 0,
        note: 'budget_exhausted',
      });
      return;
    }
    if (!isBrowserWorkerScrapeEnabled()) {
      pipelineSteps.push({
        method: 'browser_worker', attempted: false, success: false, duration_ms: 0, word_count: 0,
        note: 'not_configured_or_disabled',
      });
      return;
    }

    const stepStart = new Date().getTime();
    try {
      const workerPayload = await fetchBrowserWorkerCitableSignals({
        url: parsedUrl.href,
        brandName: deriveBrandFromUrl(parsedUrl.href),
        maxQueries: 12,
        maxBlocks: 14,
      });

      if (!workerPayload) {
        pipelineSteps.push({
          method: 'browser_worker', attempted: true, success: false,
          duration_ms: new Date().getTime() - stepStart, word_count: 0,
          note: 'no_payload',
        });
        return;
      }

      const body = Array.isArray(workerPayload.citable_blocks)
        ? workerPayload.citable_blocks
          .map((block) => String(block?.text || '').trim())
          .filter(Boolean)
          .join('\n\n')
        : '';
      const title = String(workerPayload.page_signals?.title || '').trim();
      const description = String(workerPayload.page_signals?.meta_description || '').trim();
      const wordCount = body.split(/\s+/).filter(Boolean).length;

      const result: ScrapeResult = {
        url: parsedUrl.href,
        data: {
          title,
          body: body.substring(0, MAX_BODY_CAPTURE_CHARS),
          html: synthesizeHtmlFromCitableContent(title, description, body).substring(0, MAX_HTML_CAPTURE_CHARS),
          wordCount,
          ...(description ? { meta: { description } } : {}),
        } as ScrapeResult['data'],
      };

      const usable = isScrapeResultUsable(result);
      pipelineSteps.push({
        method: 'browser_worker', attempted: true, success: usable,
        duration_ms: new Date().getTime() - stepStart, word_count: wordCount,
        note: 'edge_citable_extract',
      });
      addStage("fetch", usable ? "passed" : "failed", new Date().getTime() - stepStart, {
        method: 'browser_worker',
        wordCount,
        usable,
        url: parsedUrl.href,
      }, usable ? undefined : "THIN_CONTENT", usable ? undefined : unusableReason(result));
      if (usable) {
        console.log(`[Scraper] Browser Worker produced ${wordCount} words`);
        pushCandidate('browser_worker', result);
      }
    } catch (error: any) {
      pipelineSteps.push({
        method: 'browser_worker', attempted: true, success: false,
        duration_ms: new Date().getTime() - stepStart, word_count: 0,
        note: (error?.message || String(error)).slice(0, 120),
      });
      addStage("fetch", "failed", new Date().getTime() - stepStart, {
        method: 'browser_worker',
        url: parsedUrl.href,
      }, "BROWSER_WORKER_ERROR", error?.message || String(error));
      console.log(`[Scraper] Browser Worker failed (${error?.message || error})`);
    }
  };

  const attemptMethod = async (method: ScrapeMethod, phase: 'primary' | 'confirm' | 'fallback') => {
    if (attemptedMethods.has(method)) return;
    if (method === 'playwright') {
      await runPlaywrightScrape();
      return;
    }
    if (method === 'geekflare_scrape') {
      await runGeekflareScrape();
      return;
    }
    if (method === 'firecrawl') {
      await runFirecrawlScrape();
      return;
    }
    if (method === 'cf_browser_run') {
      await runCfBrowserRun();
      return;
    }
    if (method === 'browser_worker') {
      await runBrowserWorkerScrape();
      return;
    }
    if (method === 'http_fetch') {
      await runHttpFetch(phase === 'confirm' ? 'confirm' : 'fallback');
    }
  };

  // Run primary methods in parallel so we can cross-reference multiple independent
  // extractions from the same audit window.
  await Promise.allSettled(profile.primaryMethods.map((method) => attemptMethod(method, 'primary')));

  if (candidates.length > 0 && profile.confirmMethods.length > 0) {
    for (const method of profile.confirmMethods) {
      await attemptMethod(method, 'confirm');
    }
  }

  if (candidates.length === 0) {
    for (const method of profile.fallbackMethods) {
      await attemptMethod(method, 'fallback');
    }
  }

  const bestCandidate = chooseBestScrapeCandidate(candidates, tier);
  if (bestCandidate) {
    const corroborating = candidates.filter((candidate) => candidate !== bestCandidate);
    if (corroborating.length > 0) {
      appendStepNote(bestCandidate.method, buildCrossReferenceNote(bestCandidate, corroborating));
    } else {
      appendStepNote(bestCandidate.method, 'selected_best');
    }

    addStage("candidate_selection", "passed", new Date().getTime() - startTime, {
      selectedMethod: bestCandidate.method,
      selectedScore: bestCandidate.score,
      candidateCount: candidates.length,
      corroboratingCount: corroborating.length,
      wordCount: bestCandidate.result.data.wordCount || 0,
    });

    const scrapePipelineMs = new Date().getTime() - startTime;
    const { pageLoadMs, pageLoadSource } = measuredPageLoad();
    const baselineResult = candidates.find((candidate) => candidate.method === 'http_fetch')?.result || null;
    const javascriptDetection = buildJavaScriptDetection({
      initialHtml: baselineResult?.data.html || bestCandidate.result.data.html || '',
      initialData: baselineResult?.data || null,
      finalData: {
        ...bestCandidate.result.data,
        pageLoadMs,
      },
      crawlFallbackTriggered: false,
    });
    // H1 is scored from the raw HTML (most AI crawlers do not run JavaScript),
    // and flagged when the rendered page differs (nike.com: a script-injected
    // "NikeAI" H1). Recording both keeps the score the same whichever capture
    // wins selection.
    const rawCapture = candidates.find((c) => c.method === 'http_fetch')?.result.data.headings?.h1;
    const renderedCapture = candidates.find((c) => c.method === 'cf_browser_run' || c.method === 'playwright' || c.method === 'browser_worker')?.result.data.headings?.h1;
    const selectedHeadings = bestCandidate.result.data.headings;
    const finalized = attachBrag({
      ...bestCandidate.result,
      data: {
        ...bestCandidate.result.data,
        ...(selectedHeadings
          ? {
            headings: {
              ...selectedHeadings,
              ...(rawCapture ? { h1Raw: rawCapture } : {}),
              ...(renderedCapture ? { h1Rendered: renderedCapture } : {}),
            },
          }
          : {}),
        pageLoadMs,
        pageLoadSource,
        scrapePipelineMs,
        javascriptDetection,
      },
    }, bestCandidate.method);

    await upsertExtractionCache(parsedUrl.href, {
      url: finalized.url,
      scrapeMethod: finalized.scrapeMethod,
      data: finalized.data,
    });

    return finalized;
  }

  if (profile.allowThinHttpFallback && thinHttpResult) {
    const scrapePipelineMs = new Date().getTime() - startTime;
    const { pageLoadMs, pageLoadSource } = measuredPageLoad();
    const thinResult = thinHttpResult as ScrapeResult;
    console.warn(`[Scraper][FALLBACK_MODE] Falling back to thin HTTP evidence for ${tier}. Playwright/crawl render was unavailable or insufficient.`);
    appendStepNote('http_fetch', 'thin_http_fallback');
    addStage("thin_http_fallback", "passed", new Date().getTime() - startTime, {
      tier,
      wordCount: thinResult.data.wordCount || 0,
      url: parsedUrl.href,
    });
    const javascriptDetection = buildJavaScriptDetection({
      initialHtml: thinResult.data.html || '',
      initialData: thinResult.data,
      finalData: {
        ...thinResult.data,
        pageLoadMs,
      },
      crawlFallbackTriggered: true,
    });
    const finalized = attachBrag({
      url: thinResult.url,
      data: {
        ...thinResult.data,
        pageLoadMs,
        pageLoadSource,
        scrapePipelineMs,
        javascriptDetection,
      },
    }, 'http_fetch');

    await upsertExtractionCache(parsedUrl.href, {
      url: finalized.url,
      scrapeMethod: finalized.scrapeMethod,
      data: finalized.data,
    });

    return finalized;
  }

  // ── Diagnostic: structured failure result ──────────────────────────────────
  // Instead of throwing a generic error, return a structured diagnostic result
  // that includes all stage results, attempted methods, and failure details.
  const totalElapsedMs = new Date().getTime() - startTime;
  const attemptedMethodsArray = Array.from(attemptedMethods);
  const diagnosticResult = buildTierSignalScrapeResult(
    "inconclusive",
    null,
    pipelineSteps.map((step) => ({
      status: step.success ? "passed" as const : "failed" as const,
      stage: step.method as ScrapeStage,
      elapsedMs: step.duration_ms,
      code: step.success ? "SUCCESS" : "METHOD_FAILED",
      message: step.note || "No usable result",
      details: {
        method: step.method,
        wordCount: step.word_count,
        attempted: step.attempted,
        success: step.success,
      },
    })),
    bragId,
    tier,
    attemptedMethodsArray,
    candidates.length,
    Boolean(thinHttpResult),
    totalElapsedMs,
  );

  // Log structured diagnostic for debugging
  console.error(`[Scraper][DIAGNOSTIC] Scrape failed for tier ${tier}:`, {
    correlationId: bragId,
    url: parsedUrl.href,
    attemptedMethods: attemptedMethodsArray,
    candidateCount: candidates.length,
    thinHttpAvailable: Boolean(thinHttpResult),
    totalElapsedMs,
    stages: diagnosticResult.stages.map(s => ({
      stage: s.stage,
      status: s.status,
      elapsedMs: s.status === "skipped" ? 0 : s.elapsedMs,
      ...(s.status === "failed" ? { code: s.code, message: s.message } : {}),
      ...(s.status === "skipped" ? { reason: s.reason } : {}),
    })),
  });

  // Return structured diagnostic result instead of throwing
  // This allows callers to inspect which methods failed and why
  console.warn(`[Scraper] Returning diagnostic result for tier ${tier} (no usable candidates)`);
  return {
    url: parsedUrl.href,
    data: {
      title: '',
      body: '',
      html: '',
      wordCount: 0,
      structuredData: {
        jsonLdCount: 0,
        malformedJsonLdCount: 0,
        types: {},
        uniqueTypes: [],
        hasLocalBusiness: false,
        hasFAQ: false,
        hasService: false,
        raw: [],
      },
      robots: { fetched: false },
      llmsTxt: { fetched: false, present: false },
      sitemap: { fetched: false, present: false },
      aiTxt: { fetched: false, present: false },
      contentSignals: { fetched: false, present: false },
      cfMarkdownAgents: { supported: false },
      questionH2Count: 0,
      questionH2s: [],
      hasTldr: false,
      tldrPosition: 'none' as const,
      meta: {
        description: '',
        keywords: '',
        ogTitle: '',
        ogDescription: '',
        ogImage: '',
        ogType: '',
        ogUrl: '',
        ogImageAlt: '',
        ogImageWidth: '',
        ogImageHeight: '',
        articlePublishedTime: '',
        articleModifiedTime: '',
        twitterCard: '',
        twitterTitle: '',
        twitterDescription: '',
      },
      headings: { h1: [], h2: [], h3: [] },
      canonical: '',
      links: { internal: 0, external: 0 },
      images: 0,
      imagesWithAlt: 0,
      imageDetails: [],
      lang: undefined,
      hreflang: undefined,
    },
    // Attach diagnostic info for debugging
    _diagnostic: diagnosticResult,
  } as ScrapeResult;
}

process.on('SIGTERM', closeBrowser);
process.on('SIGINT', closeBrowser);
