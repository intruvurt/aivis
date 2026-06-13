/**
 * geekflareService.ts — Geekflare API client using the official @geekflare/api-node SDK.
 *
 * Used for:
 *   1. webScrape     → cross-reference HTML for evidence merger (false-positive reduction)
 *   2. metaScrape    → structured meta/OG/title extraction without HTML parsing
 *   3. loadTime      → TTFB/DNS/connection timing → crawlability latency signal
 *   4. tlsScan       → cert validity/expiry → trust gate
 *   5. brokenLink    → broken link ratio → content integrity signal
 *   6. lighthouse    → performance/SEO/accessibility (via raw API — SDK returns report URL only)
 *   7. search        → web search for RAG citation pipeline
 *
 * All calls degrade gracefully on timeout or error — never fail the audit.
 * Requires: GEEKFLARE_API_KEY environment variable.
 */

import { GeekflareClient } from '@geekflare/api-node';
import { getRedis } from '../infra/redis.js';

const BASE_URL = 'https://api.geekflare.com';
const TIMEOUT_MS = 15_000;

const CACHE_TTL = {
  scrape: 60 * 60,       // 1h — HTML content
  meta: 60 * 60,         // 1h — meta tags
  lighthouse: 60 * 60 * 4, // 4h — Lighthouse (slow + costly)
  loadtime: 60 * 30,     // 30m
  tls: 60 * 60 * 6,      // 6h — certificates don't change often
  brokenlink: 60 * 60,   // 1h
  search: 60 * 30,       // 30m
  crossref: 60 * 60,     // 1h — cross-ref HTML
};

// ── Singleton SDK client ──────────────────────────────────────────────────────

let _client: GeekflareClient | null = null;

function getClient(): GeekflareClient {
  if (!_client) {
    const key = getKey();
    if (!key) throw new Error('GEEKFLARE_API_KEY not set');
    _client = new GeekflareClient({ apiKey: key });
  }
  return _client;
}

export function isGeekflareAvailable(): boolean {
  return !!getKey();
}

function getKey(): string {
  return process.env.GEEKFLARE_API_KEY?.trim() || process.env.GF_API_KEY?.trim() || '';
}

// ── Cache helpers ─────────────────────────────────────────────────────────────

function cacheKey(kind: string, key: string): string {
  return `geekflare:${kind}:${key}`;
}

async function cacheGet<T>(kind: string, key: string): Promise<T | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    const raw = await redis.get(cacheKey(kind, key));
    return raw ? (JSON.parse(raw) as T) : null;
  } catch { return null; }
}

async function cacheSet<T>(kind: string, key: string, value: T, ttl: number): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.setex(cacheKey(kind, key), ttl, JSON.stringify(value));
  } catch { /* no-op */ }
}

// ── Raw fetch (kept for Lighthouse — SDK returns report URL, not inline JSON) ─

async function gfRawPost<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const key = getKey();
  if (!key) throw new Error('GEEKFLARE_API_KEY not set');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-api-key': key },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`Geekflare ${path} → HTTP ${res.status}`);
    return res.json() as Promise<T>;
  } finally {
    clearTimeout(timer);
  }
}

// ── Helper: extract string content from webScrape/metaScrape response ─────────

function extractResponseString(data: string | Record<string, unknown>): string {
  if (typeof data === 'string') return data;
  // SDK may wrap content in data.html / data.content / data.markdown
  for (const key of ['html', 'content', 'markdown', 'text']) {
    if (typeof (data as Record<string, unknown>)[key] === 'string') {
      return (data as Record<string, unknown>)[key] as string;
    }
  }
  return '';
}

// ── 1. Web Scrape (HTML cross-reference) ─────────────────────────────────────

/**
 * Fetch JS-rendered HTML for cross-reference evidence merging in evidenceMerger.ts.
 * Uses stealth mode + 2s wait to catch lazy-loaded content that Playwright may miss.
 */
export async function fetchGeekflareHTMLForCrossRef(url: string): Promise<string | null> {
  if (!isGeekflareAvailable()) return null;
  const ck = url.trim().toLowerCase();
  const cached = await cacheGet<string | null>('crossref', ck);
  if (cached) return cached;
  try {
    const res = await getClient().webScrape({
      url,
      renderJS: true,
      stealth: true,
      waitTime: 2,
      format: ['html-llm'],
      blockAds: true,
    });
    if (res.apiStatus !== 'success') return null;
    const html = extractResponseString(res.data);
    if (!html || html.length < 200) return null;
    await cacheSet('crossref', ck, html, CACHE_TTL.crossref);
    return html;
  } catch { return null; }
}

// ── 2. Meta Scrape (structured meta signal extraction) ────────────────────────

export interface GFMetaSignals {
  title: string | null;
  description: string | null;
  ogTitle: string | null;
  ogDescription: string | null;
  ogImage: string | null;
  twitterCard: string | null;
  canonical: string | null;
  lang: string | null;
  robots: string | null;
  h1: string | null;
  charset: string | null;
  viewport: string | null;
  raw: Record<string, unknown>;
}

/**
 * Fetch structured meta/OG tags via GeekFlare's dedicated metaScrape endpoint.
 * Returns pre-parsed signals — no HTML parsing needed. Useful as a fast
 * cross-reference for interpretation_stability and external_corroboration signals.
 */
export async function fetchGeekflareMetaSignals(url: string): Promise<GFMetaSignals | null> {
  if (!isGeekflareAvailable()) return null;
  const ck = url.trim().toLowerCase();
  const cached = await cacheGet<GFMetaSignals | null>('meta', ck);
  if (cached) return cached;
  try {
    const res = await getClient().metaScrape({
      url,
      renderJS: true,
      format: 'json',
      blockAds: true,
    });
    if (res.apiStatus !== 'success') return null;

    const raw: Record<string, unknown> =
      typeof res.data === 'object' && res.data !== null
        ? (res.data as Record<string, unknown>)
        : {};

    const pick = (...keys: string[]): string | null => {
      for (const k of keys) {
        const v = raw[k];
        if (typeof v === 'string' && v.trim()) return v.trim();
      }
      return null;
    };

    const value: GFMetaSignals = {
      title: pick('title', 'og:title'),
      description: pick('description', 'meta:description', 'og:description'),
      ogTitle: pick('og:title', 'ogTitle'),
      ogDescription: pick('og:description', 'ogDescription'),
      ogImage: pick('og:image', 'ogImage'),
      twitterCard: pick('twitter:card', 'twitterCard'),
      canonical: pick('canonical', 'link:canonical'),
      lang: pick('lang', 'language'),
      robots: pick('robots', 'meta:robots'),
      h1: pick('h1'),
      charset: pick('charset'),
      viewport: pick('viewport'),
      raw,
    };
    await cacheSet('meta', ck, value, CACHE_TTL.meta);
    return value;
  } catch { return null; }
}

// ── 3. Load Time ──────────────────────────────────────────────────────────────

export interface GeekflareLoadtimeResult {
  total_ms: number;
  ttfb_ms: number;
  dns_ms: number;
  connect_ms: number;
  download_ms: number;
  http_status: number;
}

export async function fetchLoadtime(url: string): Promise<GeekflareLoadtimeResult | null> {
  if (!isGeekflareAvailable()) return null;
  try {
    const res = await getClient().loadTime({ url });
    if (res.apiStatus !== 'success') return null;
    const d = res.data;
    const timings = (d as any).timings ?? {};
    return {
      total_ms: Math.round(d.total ?? 0),
      ttfb_ms: Math.round(timings.ttfb ?? d.total ?? 0),
      dns_ms: Math.round(timings.dns ?? d.dns ?? 0),
      connect_ms: Math.round(timings.connect ?? d.connect ?? 0),
      download_ms: Math.round((d as any).download ?? 0),
      http_status: d.statusCode ?? 200,
    };
  } catch { return null; }
}

// ── 4. TLS Scan ───────────────────────────────────────────────────────────────

export interface GeekflareTLSResult {
  valid: boolean;
  issuer: string;
  subject: string;
  expires_at: string;
  days_remaining: number;
  protocol: string;
  cipher: string;
}

export async function fetchTLSScan(url: string): Promise<GeekflareTLSResult | null> {
  if (!isGeekflareAvailable()) return null;
  const ck = url.trim().toLowerCase();
  const cached = await cacheGet<GeekflareTLSResult | null>('tls', ck);
  if (cached) return cached;
  try {
    const res = await getClient().tlsScan({ url });
    if (res.apiStatus !== 'success') return null;
    const d = res.data;
    const cert = d.certificate;
    const protos = d.protocols;
    const expiryDate = cert?.expiry ? new Date(cert.expiry) : null;
    const daysRemaining = expiryDate
      ? Math.floor((expiryDate.getTime() - Date.now()) / 86_400_000)
      : 0;
    const value: GeekflareTLSResult = {
      valid: daysRemaining > 0,
      issuer: cert?.issuer?.organization ?? cert?.issuer?.commonName ?? '',
      subject: cert?.commonName ?? '',
      expires_at: cert?.expiry ?? '',
      days_remaining: daysRemaining,
      protocol: protos?.tls13 ? 'TLS 1.3' : protos?.tls12 ? 'TLS 1.2' : 'unknown',
      cipher: '',
    };
    await cacheSet('tls', ck, value, CACHE_TTL.tls);
    return value;
  } catch { return null; }
}

// ── 5. Broken Links ───────────────────────────────────────────────────────────

export interface GeekflareBrokenLinkResult {
  broken_count: number;
  total_checked: number;
  broken_urls: string[];
}

export async function fetchBrokenLinks(url: string): Promise<GeekflareBrokenLinkResult | null> {
  if (!isGeekflareAvailable()) return null;
  try {
    const res = await getClient().brokenLink({ url });
    if (res.apiStatus !== 'success') return null;
    const broken_count = res.summary?.broken ?? 0;
    const total_checked = res.summary?.total ?? 0;
    // data is Array<string> of all link URLs; filter broken ones from summary
    const broken_urls = Array.isArray(res.data)
      ? res.data.slice(0, 10)
      : [];
    return { broken_count, total_checked, broken_urls };
  } catch { return null; }
}

// ── 6. Lighthouse (raw API — SDK returns report URL, not inline scores) ───────

export interface GeekflareLighthouseResult {
  performance: number;
  accessibility: number;
  best_practices: number;
  seo: number;
  first_contentful_paint_ms: number;
  largest_contentful_paint_ms: number;
  total_blocking_time_ms: number;
  cumulative_layout_shift: number;
}

interface LighthouseAPIResponse {
  data?: {
    categories?: {
      performance?: { score: number };
      accessibility?: { score: number };
      'best-practices'?: { score: number };
      seo?: { score: number };
    };
    audits?: {
      'first-contentful-paint'?: { numericValue: number };
      'largest-contentful-paint'?: { numericValue: number };
      'total-blocking-time'?: { numericValue: number };
      'cumulative-layout-shift'?: { numericValue: number };
    };
  };
}

export async function fetchLighthouseScores(url: string): Promise<GeekflareLighthouseResult | null> {
  if (!isGeekflareAvailable()) return null;
  const ck = url.trim().toLowerCase();
  const cached = await cacheGet<GeekflareLighthouseResult | null>('lighthouse', ck);
  if (cached) return cached;
  try {
    // SDK returns a report URL, not inline scores — use raw POST to get inline JSON
    const raw = await gfRawPost<LighthouseAPIResponse>('/lighthouse', {
      url,
      strategy: 'mobile, desktop',
      categories: ['performance', 'accessibility', 'best-practices', 'seo'],
    });
    const cats = raw?.data?.categories;
    const audits = raw?.data?.audits;
    if (!cats) return null;
    const value: GeekflareLighthouseResult = {
      performance: Math.round((cats.performance?.score ?? 0) * 100),
      accessibility: Math.round((cats.accessibility?.score ?? 0) * 100),
      best_practices: Math.round((cats['best-practices']?.score ?? 0) * 100),
      seo: Math.round((cats.seo?.score ?? 0) * 100),
      first_contentful_paint_ms: Math.round(audits?.['first-contentful-paint']?.numericValue ?? 0),
      largest_contentful_paint_ms: Math.round(audits?.['largest-contentful-paint']?.numericValue ?? 0),
      total_blocking_time_ms: Math.round(audits?.['total-blocking-time']?.numericValue ?? 0),
      cumulative_layout_shift: audits?.['cumulative-layout-shift']?.numericValue ?? 0,
    };
    await cacheSet('lighthouse', ck, value, CACHE_TTL.lighthouse);
    return value;
  } catch { return null; }
}

// ── 7. Search ─────────────────────────────────────────────────────────────────

export interface GeekflareSearchItem {
  url: string;
  title: string;
  description: string;
  rank: number;
  published_ms?: number;
}

export async function searchGeekflare(query: string, limit = 20): Promise<GeekflareSearchItem[]> {
  if (!isGeekflareAvailable()) return [];
  const ck = `${query.trim().toLowerCase()}::${limit}`;
  const cached = await cacheGet<GeekflareSearchItem[]>('search', ck);
  if (cached && cached.length > 0) return cached;
  try {
    const res = await getClient().search({ query, limit });
    if ((res as any).apiStatus !== 'success') return [];

    // Normalize across SearchResponseDto / ImageSearchResponseDto / SearchMarkdownResponseDto
    const raw = res as any;
    const rows: any[] = Array.isArray(raw?.data?.results) ? raw.data.results
      : Array.isArray(raw?.data?.items) ? raw.data.items
      : Array.isArray(raw?.data) ? raw.data
      : [];

    const value = rows.slice(0, limit).map((row: any, i: number): GeekflareSearchItem => ({
      url: String(row.url || row.link || row.href || ''),
      title: String(row.title || row.name || ''),
      description: String(row.snippet || row.description || row.summary || ''),
      rank: (row.position ?? i) + 1,
      published_ms: row.date ? Date.parse(row.date) : undefined,
    })).filter((r) => !!r.url);

    await cacheSet('search', ck, value, CACHE_TTL.search);
    return value;
  } catch { return []; }
}

// ── 8. Screenshot ─────────────────────────────────────────────────────────────

export interface GeekflareScreenshotPayload {
  url: string;
  screenshot_url: string;
}

export async function fetchScreenshot(url: string): Promise<GeekflareScreenshotPayload | null> {
  if (!isGeekflareAvailable()) return null;
  try {
    const res = await getClient().screenshot({ url, fullPage: true });
    if (res.apiStatus !== 'success') return null;
    return res.data ? { url, screenshot_url: res.data } : null;
  } catch { return null; }
}

// ── 9. Composite enrichment (Lighthouse + LoadTime + TLS + BrokenLinks) ───────

export interface GeekflareEnrichment {
  lighthouse?: GeekflareLighthouseResult;
  loadtime?: GeekflareLoadtimeResult;
  tls?: GeekflareTLSResult;
  broken_links?: GeekflareBrokenLinkResult;
}

export async function fetchGeekflareEnrichment(url: string): Promise<GeekflareEnrichment> {
  const [lh, lt, tls, bl] = await Promise.allSettled([
    fetchLighthouseScores(url),
    fetchLoadtime(url),
    fetchTLSScan(url),
    fetchBrokenLinks(url),
  ]);
  return {
    lighthouse: lh.status === 'fulfilled' ? (lh.value ?? undefined) : undefined,
    loadtime:   lt.status === 'fulfilled' ? (lt.value ?? undefined) : undefined,
    tls:        tls.status === 'fulfilled' ? (tls.value ?? undefined) : undefined,
    broken_links: bl.status === 'fulfilled' ? (bl.value ?? undefined) : undefined,
  };
}

// ── 10. Legacy scrapeGeekflare (scraper.ts fallback pipeline) ─────────────────

export type GeekflareScrapeFormat = 'markdown-llm' | 'text-llm' | 'html-llm' | 'json-llm';

export interface GeekflareScrapePayload {
  url: string;
  format: GeekflareScrapeFormat;
  content: string;
  title?: string;
  description?: string;
}

export async function scrapeGeekflare(
  url: string,
  format: GeekflareScrapeFormat,
): Promise<GeekflareScrapePayload | null> {
  if (!isGeekflareAvailable()) return null;
  const ck = `${url.trim().toLowerCase()}::${format}`;
  const cached = await cacheGet<GeekflareScrapePayload | null>('scrape', ck);
  if (cached?.content) return cached;
  try {
    // Map legacy format string to SDK format array
    const sdkFormat = format.replace('-llm', '') as 'html' | 'markdown' | 'text' | 'json';
    const res = await getClient().webScrape({
      url,
      renderJS: true,
      stealth: true,
      format: [sdkFormat],
    });
    if (res.apiStatus !== 'success') return null;
    const content = extractResponseString(res.data);
    if (!content) return null;
    const value: GeekflareScrapePayload = { url, format, content };
    await cacheSet('scrape', ck, value, CACHE_TTL.scrape);
    return value;
  } catch { return null; }
}

// ── 11. Lighthouse quality gate ───────────────────────────────────────────────

export interface LighthouseQualityGate {
  source_quality_score: number;
  structure_stability: number;
  scrape_reliability: number;
  seo_integrity: number;
  eligible: boolean;
}

export async function assessLighthouseQuality(url: string): Promise<LighthouseQualityGate> {
  const lh = await fetchLighthouseScores(url);
  if (!lh) {
    return { source_quality_score: 0.45, structure_stability: 0.45, scrape_reliability: 0.45, seo_integrity: 0.45, eligible: true };
  }
  const seo_integrity = lh.seo / 100;
  const structure_stability = Math.max(0, Math.min(1, (lh.accessibility * 0.5 + lh.best_practices * 0.5) / 100));
  const perfPenalty = lh.total_blocking_time_ms > 600 ? 0.15 : 0;
  const scrape_reliability = Math.max(0, Math.min(1,
    ((lh.performance / 100) * 0.7 + (lh.cumulative_layout_shift < 0.15 ? 0.3 : 0.15)) - perfPenalty,
  ));
  const source_quality_score = Math.max(0, Math.min(1,
    seo_integrity * 0.40 + structure_stability * 0.35 + scrape_reliability * 0.25,
  ));
  return { source_quality_score, structure_stability, scrape_reliability, seo_integrity, eligible: source_quality_score >= 0.42 };
}
