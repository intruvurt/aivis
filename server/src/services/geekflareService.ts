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
import { fetchBacklinkSignal, type BacklinkSignal } from './backlinkSignal.js';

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
    if (!res.ok) throw new GeekflareHttpError(path, res.status, res.headers.get('retry-after'));
    return res.json() as Promise<T>;
  } finally {
    clearTimeout(timer);
  }
}

export class GeekflareHttpError extends Error {
  constructor(
    readonly path: string,
    readonly status: number,
    readonly retryAfter: string | null,
  ) {
    super(`Geekflare ${path} → HTTP ${status}${status === 429 ? ' (rate limited)' : ''}`);
  }
}

/** Wait from a Retry-After header (seconds), capped so an audit never stalls. */
export function retryAfterMs(header: string | null, capMs = 3000, fallbackMs = 1500): number {
  if (header === null || header.trim() === '') return fallbackMs;
  const secs = Number(header);
  if (!Number.isFinite(secs) || secs < 0) return fallbackMs;
  return Math.min(capMs, secs * 1000);
}

/**
 * gfRawPost with one retry on HTTP 429. An audit fires several Geekflare
 * calls at once (scrape, meta signals, cross-ref HTML, screenshot); the
 * scrape got HTTP 429 on peerpush.net (15 Dec 2026) and was recorded as a
 * 0-word "thin content" capture.
 */
async function gfPostRetry429<T>(path: string, body: Record<string, unknown>): Promise<T> {
  try {
    return await gfRawPost<T>(path, body);
  } catch (err) {
    if (!(err instanceof GeekflareHttpError) || err.status !== 429) throw err;
    await new Promise((r) => setTimeout(r, retryAfterMs(err.retryAfter)));
    return gfRawPost<T>(path, body);
  }
}

// ── Helper: extract string content from webScrape/metaScrape response ─────────

function extractResponseString(data: string | Record<string, unknown> | undefined | null, format?: string): string {
  if (typeof data === 'string') return data;
  if (!data || typeof data !== 'object') return '';
  // SDK may wrap content in data.html / data.content / data.markdown, or key it
  // by the requested format (e.g. data['markdown-llm']). Only the generic keys
  // were read before, so an object keyed by format came back as 0 words.
  const keys = [
    ...(format ? [format, format.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase())] : []),
    'html', 'content', 'markdown', 'text',
  ];
  for (const key of keys) {
    if (typeof (data as Record<string, unknown>)[key] === 'string') {
      return (data as Record<string, unknown>)[key] as string;
    }
  }
  return '';
}

// ── 1. Web Scrape (HTML cross-reference) ─────────────────────────────────────
// Endpoint: POST /webscraping
// format is an array; fileOutput:false returns inline content in data.

interface WebScrapeAPIResponse {
  apiStatus: string;
  data?: string | Record<string, unknown>;
}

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
    const res = await gfRawPost<WebScrapeAPIResponse>('/webscraping', {
      url,
      device: 'desktop',
      renderJS: true,
      stealth: true,
      waitTime: 2,
      blockAds: true,
      format: ['html-llm'],
      fileOutput: false,
    });
    if (res.apiStatus !== 'success') return null;
    const html = extractResponseString(res.data as string | Record<string, unknown>);
    if (!html || html.length < 200) return null;
    await cacheSet('crossref', ck, html, CACHE_TTL.crossref);
    return html;
  } catch { return null; }
}

// ── 2. Meta Scrape (structured meta signal extraction) ────────────────────────
// Endpoint: POST /metascraping
// With format:'json' + fileOutput:false, data is an inline object (not a URL).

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

interface MetaScrapeAPIResponse {
  apiStatus: string;
  data?: string | Record<string, unknown>;
}

export async function fetchGeekflareMetaSignals(url: string): Promise<GFMetaSignals | null> {
  if (!isGeekflareAvailable()) return null;
  const ck = url.trim().toLowerCase();
  const cached = await cacheGet<GFMetaSignals | null>('meta', ck);
  if (cached) return cached;
  try {
    const res = await gfRawPost<MetaScrapeAPIResponse>('/metascraping', {
      url,
      device: 'desktop',
      renderJS: true,
      blockAds: true,
      format: 'json',
      fileOutput: false,
    });
    if (res.apiStatus !== 'success') return null;

    // data is inline object when format:'json' + fileOutput:false
    const raw: Record<string, unknown> =
      typeof res.data === 'object' && res.data !== null
        ? (res.data as Record<string, unknown>)
        : {};

    if (Object.keys(raw).length === 0) return null;

    const pick = (...keys: string[]): string | null => {
      for (const k of keys) {
        const v = raw[k];
        if (typeof v === 'string' && v.trim()) return v.trim();
      }
      return null;
    };

    const value: GFMetaSignals = {
      title:       pick('title', 'og:title'),
      description: pick('description', 'meta:description', 'og:description'),
      ogTitle:     pick('og:title', 'ogTitle'),
      ogDescription: pick('og:description', 'ogDescription'),
      ogImage:     pick('og:image', 'ogImage'),
      twitterCard: pick('twitter:card', 'twitterCard'),
      canonical:   pick('canonical', 'link:canonical'),
      lang:        pick('lang', 'language'),
      robots:      pick('robots', 'meta:robots'),
      h1:          pick('h1'),
      charset:     pick('charset'),
      viewport:    pick('viewport'),
      raw,
    };
    await cacheSet('meta', ck, value, CACHE_TTL.meta);
    return value;
  } catch { return null; }
}

// ── 3. Load Time ──────────────────────────────────────────────────────────────
// POST /loadtime — data.timings has full breakdown; top-level data has dns/connect/tls/total/statusCode.

interface LoadTimeAPIResponse {
  apiStatus: string;
  data?: {
    dns?: number;
    connect?: number;
    tls?: number;
    send?: number;
    wait?: number;
    total?: number;
    statusCode?: number;
    timings?: {
      dns?: number;
      connect?: number;
      tls?: number;
      send?: number;
      wait?: number;
      ttfb?: number;
      download?: number;
      total?: number;
    };
  };
}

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
  const ck = url.trim().toLowerCase();
  const cached = await cacheGet<GeekflareLoadtimeResult | null>('loadtime', ck);
  if (cached) return cached;
  try {
    const res = await gfRawPost<LoadTimeAPIResponse>('/loadtime', {
      url,
      followRedirect: true,
    });
    if (res.apiStatus !== 'success' || !res.data) return null;
    const d = res.data;
    const t = d.timings ?? {};
    const value: GeekflareLoadtimeResult = {
      total_ms:    Math.round(t.total ?? d.total ?? 0),
      ttfb_ms:     Math.round(t.ttfb ?? (d.dns ?? 0) + (d.connect ?? 0) + (d.tls ?? 0) + (d.send ?? 0) + (d.wait ?? 0)),
      dns_ms:      Math.round(t.dns ?? d.dns ?? 0),
      connect_ms:  Math.round(t.connect ?? d.connect ?? 0),
      download_ms: Math.round(t.download ?? 0),
      http_status: d.statusCode ?? 200,
    };
    await cacheSet('loadtime', ck, value, CACHE_TTL.loadtime);
    return value;
  } catch { return null; }
}

// ── 4. TLS Scan ───────────────────────────────────────────────────────────────
// POST /tlsscan — data.protocols (tls10/tls11/tls12/tls13 booleans) + data.certificate.

interface TLSScanAPIResponse {
  apiStatus: string;
  data?: {
    protocols?: {
      tls10?: boolean;
      tls11?: boolean;
      tls12?: boolean;
      tls13?: boolean;
    };
    certificate?: {
      commonName?: string;
      subjectAltName?: string;
      expiry?: string;
      issuer?: {
        country?: string;
        organization?: string;
        commonName?: string;
      };
    };
  };
}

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
    const res = await gfRawPost<TLSScanAPIResponse>('/tlsscan', { url });
    if (res.apiStatus !== 'success' || !res.data) return null;
    const cert = res.data.certificate;
    const protos = res.data.protocols;
    const expiryDate = cert?.expiry ? new Date(cert.expiry) : null;
    const daysRemaining = expiryDate && !isNaN(expiryDate.getTime())
      ? Math.floor((expiryDate.getTime() - Date.now()) / 86_400_000)
      : 0;
    const value: GeekflareTLSResult = {
      valid: daysRemaining > 0,
      issuer: cert?.issuer?.organization ?? cert?.issuer?.commonName ?? '',
      subject: cert?.commonName ?? '',
      expires_at: cert?.expiry ?? '',
      days_remaining: daysRemaining,
      protocol: protos?.tls13 ? 'TLS 1.3' : protos?.tls12 ? 'TLS 1.2' : protos?.tls11 ? 'TLS 1.1' : 'unknown',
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
  redirect_count: number;
  server_error_count: number;
  broken_urls: Array<{ link: string; status: number | null }>;
}

interface BrokenLinkAPIResponse {
  apiStatus: string;
  summary?: {
    total?: number;
    successful?: number;
    redirects?: number;
    broken?: number;
    serverError?: number;
  };
  data?: Array<{ link?: string; status?: number } | string>;
}

export async function fetchBrokenLinks(url: string): Promise<GeekflareBrokenLinkResult | null> {
  if (!isGeekflareAvailable()) return null;
  const ck = url.trim().toLowerCase();
  const cached = await cacheGet<GeekflareBrokenLinkResult | null>('brokenlink', ck);
  if (cached) return cached;
  try {
    const res = await gfRawPost<BrokenLinkAPIResponse>('/brokenlink', {
      url,
      followRedirect: true,
    });
    if (res.apiStatus !== 'success') return null;

    const items = Array.isArray(res.data) ? res.data : [];
    const broken_urls = items
      .map((item) =>
        typeof item === 'string'
          ? { link: item, status: null }
          : { link: item.link ?? '', status: item.status ?? null }
      )
      .filter((item) => item.link && (item.status === null || item.status >= 400))
      .slice(0, 20);

    const value: GeekflareBrokenLinkResult = {
      broken_count: res.summary?.broken ?? broken_urls.length,
      total_checked: res.summary?.total ?? items.length,
      redirect_count: res.summary?.redirects ?? 0,
      server_error_count: res.summary?.serverError ?? 0,
      broken_urls,
    };
    await cacheSet('brokenlink', ck, value, CACHE_TTL.brokenlink);
    return value;
  } catch { return null; }
}

// ── 6. Mixed Content ──────────────────────────────────────────────────────────
// POST /mixedcontent — detects HTTP resources served on HTTPS pages (SEO/security signal).

export interface GeekflareMixedContentResult {
  has_mixed_content: boolean;
  insecure_count: number;
  secure_count: number;
  insecure_urls: string[];
}

interface MixedContentAPIResponse {
  apiStatus: string;
  message?: string;
  data?: string[] | { insecure?: string[]; secure?: string[] };
}

export async function fetchMixedContent(url: string): Promise<GeekflareMixedContentResult | null> {
  if (!isGeekflareAvailable()) return null;
  const ck = url.trim().toLowerCase();
  const cached = await cacheGet<GeekflareMixedContentResult | null>('mixedcontent', ck);
  if (cached !== null) return cached;
  try {
    const res = await gfRawPost<MixedContentAPIResponse>('/mixedcontent', {
      url,
      followRedirect: true,
    });
    if (res.apiStatus !== 'success') return null;

    let insecure_urls: string[] = [];
    let secure_count = 0;
    if (Array.isArray(res.data)) {
      // No mixed content — all resources returned as flat array
      secure_count = res.data.length;
    } else if (res.data && typeof res.data === 'object') {
      insecure_urls = res.data.insecure ?? [];
      secure_count = res.data.secure?.length ?? 0;
    }

    const value: GeekflareMixedContentResult = {
      has_mixed_content: insecure_urls.length > 0,
      insecure_count: insecure_urls.length,
      secure_count,
      insecure_urls: insecure_urls.slice(0, 20),
    };
    await cacheSet('mixedcontent', ck, value, 60 * 60 * 2); // 2h TTL
    return value;
  } catch { return null; }
}

// ── 7. Lighthouse ─────────────────────────────────────────────────────────────
// The API returns data: string (report HTML URL). We fetch that HTML and
// extract the embedded Lighthouse JSON (window.__LIGHTHOUSE_JSON__ or lhr blob).

export interface GeekflareLighthouseResult {
  performance: number;
  accessibility: number;
  best_practices: number;
  seo: number;
  first_contentful_paint_ms: number;
  largest_contentful_paint_ms: number;
  total_blocking_time_ms: number;
  cumulative_layout_shift: number;
  report_url: string;
  device: 'mobile' | 'desktop';
}

interface LighthouseAPIResponse {
  apiStatus: string;
  data?: string; // URL to the HTML report
}

interface LighthouseReportJSON {
  categories?: {
    performance?: { score: number | null };
    accessibility?: { score: number | null };
    'best-practices'?: { score: number | null };
    seo?: { score: number | null };
  };
  audits?: {
    'first-contentful-paint'?: { numericValue?: number };
    'largest-contentful-paint'?: { numericValue?: number };
    'total-blocking-time'?: { numericValue?: number };
    'cumulative-layout-shift'?: { numericValue?: number };
  };
}

function extractLighthouseJson(html: string): LighthouseReportJSON | null {
  // Lighthouse HTML reports embed the full LHR as a JS variable.
  // Try patterns in order of specificity.
  const patterns = [
    /window\.__LIGHTHOUSE_JSON__\s*=\s*(\{[\s\S]*?\});\s*<\/script>/,
    /window\.__LIGHTHOUSE_JSON__\s*=\s*(\{[\s\S]*?\});/,
    /var\s+lhr\s*=\s*(\{[\s\S]*?"lighthouseVersion"[\s\S]*?\});\s*<\/script>/,
    /const\s+lhr\s*=\s*(\{[\s\S]*?"lighthouseVersion"[\s\S]*?\});\s*<\/script>/,
    /"lighthouseVersion"[\s\S]{0,50}"categories"\s*:\s*(\{[\s\S]*?\})\s*,\s*"audits"/,
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) {
      try {
        return JSON.parse(match[1]) as LighthouseReportJSON;
      } catch { continue; }
    }
  }
  // Last resort: find the largest JSON blob containing "lighthouseVersion"
  const jsonBlobs = html.matchAll(/\{[^{}]*"lighthouseVersion"[^{}]*\}/g);
  for (const blob of jsonBlobs) {
    try { return JSON.parse(blob[0]) as LighthouseReportJSON; } catch { continue; }
  }
  return null;
}

async function fetchLighthouseReport(reportUrl: string): Promise<LighthouseReportJSON | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const res = await fetch(reportUrl, { signal: ctrl.signal });
    if (!res.ok) return null;
    const html = await res.text();
    return extractLighthouseJson(html);
  } catch { return null; }
  finally { clearTimeout(timer); }
}

export async function fetchLighthouseScores(
  url: string,
  device: 'mobile' | 'desktop' = 'mobile',
): Promise<GeekflareLighthouseResult | null> {
  if (!isGeekflareAvailable()) return null;
  const ck = `${url.trim().toLowerCase()}::${device}`;
  const cached = await cacheGet<GeekflareLighthouseResult | null>('lighthouse', ck);
  if (cached) return cached;
  try {
    const raw = await gfRawPost<LighthouseAPIResponse>('/lighthouse', {
      url,
      device,
      followRedirect: true,
    });
    if (raw.apiStatus !== 'success' || typeof raw.data !== 'string' || !raw.data.startsWith('http')) {
      return null;
    }
    const report_url = raw.data;
    const lhr = await fetchLighthouseReport(report_url);
    if (!lhr?.categories) return null;

    const score = (s: number | null | undefined) => Math.round((s ?? 0) * 100);
    const value: GeekflareLighthouseResult = {
      performance:    score(lhr.categories.performance?.score),
      accessibility:  score(lhr.categories.accessibility?.score),
      best_practices: score(lhr.categories['best-practices']?.score),
      seo:            score(lhr.categories.seo?.score),
      first_contentful_paint_ms:  Math.round(lhr.audits?.['first-contentful-paint']?.numericValue ?? 0),
      largest_contentful_paint_ms: Math.round(lhr.audits?.['largest-contentful-paint']?.numericValue ?? 0),
      total_blocking_time_ms:     Math.round(lhr.audits?.['total-blocking-time']?.numericValue ?? 0),
      cumulative_layout_shift:    lhr.audits?.['cumulative-layout-shift']?.numericValue ?? 0,
      report_url,
      device,
    };
    await cacheSet('lighthouse', ck, value, CACHE_TTL.lighthouse);
    return value;
  } catch { return null; }
}

// ── 7. Search ─────────────────────────────────────────────────────────────────
// POST /search — aggregates multiple providers, returns clean structured data.
// format:'json' → data is SearchResultItemDto[]: { title, url, snippet, date, position, content }

export interface GeekflareSearchItem {
  url: string;
  title: string;
  description: string;
  rank: number;
  published_ms?: number;
  content?: string;
}

interface SearchAPIResponse {
  apiStatus: string;
  data?: Array<{
    title?: string;
    url?: string;
    snippet?: string;
    date?: string;
    position?: number;
    content?: string;
  }>;
}

export async function searchGeekflare(
  query: string,
  limit = 20,
  options: {
    source?: 'web' | 'news' | 'images';
    category?: 'general' | 'code' | 'pdf' | 'research' | 'linkedin' | 'wiki';
    time?: string;
    scrape?: boolean;
  } = {},
): Promise<GeekflareSearchItem[]> {
  if (!isGeekflareAvailable()) return [];
  const ck = `${query.trim().toLowerCase()}::${limit}::${options.source ?? 'web'}`;
  const cached = await cacheGet<GeekflareSearchItem[]>('search', ck);
  if (cached && cached.length > 0) return cached;
  try {
    const res = await gfRawPost<SearchAPIResponse>('/search', {
      query,
      limit: Math.min(limit, 100),
      source: options.source ?? 'web',
      format: 'json',
      category: options.category ?? 'general',
      ...(options.time ? { time: options.time } : {}),
      ...(options.scrape ? { scrape: true, scrapeLimit: 3 } : {}),
    });
    if (res.apiStatus !== 'success' || !Array.isArray(res.data)) return [];

    const value: GeekflareSearchItem[] = res.data
      .filter((r) => r.url && r.title)
      .map((r, i) => ({
        url: r.url!,
        title: r.title!,
        description: r.snippet ?? '',
        rank: r.position ?? i + 1,
        published_ms: r.date ? Date.parse(r.date) : undefined,
        content: r.content,
      }));

    await cacheSet('search', ck, value, CACHE_TTL.search);
    return value;
  } catch { return []; }
}

// ── 8. Screenshot ─────────────────────────────────────────────────────────────
// POST /screenshot — data is a string URL to the screenshot image.

interface ScreenshotAPIResponse {
  apiStatus: string;
  data?: string; // URL to the screenshot image
}

export interface GeekflareScreenshotPayload {
  url: string;
  screenshot_url: string;
}

export async function fetchScreenshot(url: string): Promise<GeekflareScreenshotPayload | null> {
  if (!isGeekflareAvailable()) return null;
  try {
    const res = await gfRawPost<ScreenshotAPIResponse>('/screenshot', {
      url,
      fullPage: false,   // viewport-only: ~60% smaller than full-page
      device: 'desktop',
      blockAds: true,
      hideCookie: true,
      skipCaptcha: true,
      type: 'jpeg',      // JPEG at default quality vs PNG: ~70% smaller
    });
    if (res.apiStatus !== 'success' || typeof res.data !== 'string' || !res.data.startsWith('http')) return null;
    return { url, screenshot_url: res.data };
  } catch { return null; }
}

// ── 9. Composite enrichment (Lighthouse + LoadTime + TLS + BrokenLinks) ───────

export type { BacklinkSignal } from './backlinkSignal.js';

export interface GeekflareEnrichment {
  lighthouse?: GeekflareLighthouseResult;
  loadtime?: GeekflareLoadtimeResult;
  tls?: GeekflareTLSResult;
  broken_links?: GeekflareBrokenLinkResult;
  mixed_content?: GeekflareMixedContentResult;
  backlinks?: BacklinkSignal;
}

export async function fetchGeekflareEnrichment(
  url: string,
  opts?: { paidBacklinks?: boolean },
): Promise<GeekflareEnrichment> {
  const [lh, lt, tls, bl, mc, bk] = await Promise.allSettled([
    fetchLighthouseScores(url),
    fetchLoadtime(url),
    fetchTLSScan(url),
    fetchBrokenLinks(url),
    fetchMixedContent(url),
    fetchBacklinkSignal(url, { includePaidApi: opts?.paidBacklinks ?? false }),
  ]);
  return {
    lighthouse:    lh.status  === 'fulfilled' ? (lh.value  ?? undefined) : undefined,
    loadtime:      lt.status  === 'fulfilled' ? (lt.value  ?? undefined) : undefined,
    tls:           tls.status === 'fulfilled' ? (tls.value ?? undefined) : undefined,
    broken_links:  bl.status  === 'fulfilled' ? (bl.value  ?? undefined) : undefined,
    mixed_content: mc.status  === 'fulfilled' ? (mc.value  ?? undefined) : undefined,
    backlinks:     bk.status  === 'fulfilled' ? (bk.value  ?? undefined) : undefined,
  };
}

// ── 10. Legacy scrapeGeekflare (scraper.ts fallback pipeline) ─────────────────
// Valid format values per spec: html | markdown | json | markdown-llm | html-llm | text | text-llm

export type GeekflareScrapeFormat = 'markdown-llm' | 'text-llm' | 'html-llm' | 'html' | 'markdown' | 'text';

export interface GeekflareScrapePayload {
  url: string;
  format: GeekflareScrapeFormat;
  content: string;
  title?: string;
  description?: string;
}

export async function scrapeGeekflare(
  url: string,
  format: GeekflareScrapeFormat = 'markdown-llm',
  opts?: { throwOnError?: boolean },
): Promise<GeekflareScrapePayload | null> {
  if (!isGeekflareAvailable()) return null;
  const ck = `${url.trim().toLowerCase()}::${format}`;
  const cached = await cacheGet<GeekflareScrapePayload | null>('scrape', ck);
  if (cached?.content) return cached;
  try {
    const res = await gfPostRetry429<WebScrapeAPIResponse>('/webscraping', {
      url,
      device: 'desktop',
      renderJS: true,
      stealth: true,
      blockAds: true,
      format: [format],
      fileOutput: false,
      waitTime: 0,
    });
    if (res.apiStatus !== 'success') {
      console.warn(`[geekflare] webscraping ${format} apiStatus=${res.apiStatus} url=${url}`);
      return null;
    }
    const content = extractResponseString(res.data as string | Record<string, unknown>, format);
    if (!content) {
      const shape = res.data && typeof res.data === 'object'
        ? `object keys=${Object.keys(res.data).slice(0, 8).join(',')}`
        : typeof res.data;
      console.warn(`[geekflare] webscraping ${format} returned no text url=${url} data=${shape}`);
      return null;
    }
    const value: GeekflareScrapePayload = { url, format, content };
    await cacheSet('scrape', ck, value, CACHE_TTL.scrape);
    return value;
  } catch (err) {
    console.warn(`[geekflare] webscraping ${format} failed url=${url}: ${err instanceof Error ? err.message : String(err)}`);
    // The audit scraper records the real reason (e.g. HTTP 429) instead of
    // reporting a 0-word capture as thin content.
    if (opts?.throwOnError) throw err;
    return null;
  }
}

// ── 11. Lighthouse quality gate ───────────────────────────────────────────────

export interface LighthouseQualityGate {
  source_quality_score: number;
  structure_stability: number;
  scrape_reliability: number;
  seo_integrity: number;
  eligible: boolean;
  /** false when Lighthouse data was unavailable — scores are neutral estimates, not measured values */
  lighthouseAvailable: boolean;
}

/** Neutral scores returned when Lighthouse is unreachable. Treated as eligible with unknown quality. */
const LIGHTHOUSE_UNAVAILABLE_GATE: LighthouseQualityGate = {
  source_quality_score: 0.50,
  structure_stability: 0.50,
  scrape_reliability: 0.50,
  seo_integrity: 0.50,
  eligible: true,
  lighthouseAvailable: false,
};

export async function assessLighthouseQuality(url: string): Promise<LighthouseQualityGate> {
  const lh = await fetchLighthouseScores(url);
  if (!lh) return LIGHTHOUSE_UNAVAILABLE_GATE;

  const seo_integrity = lh.seo / 100;
  const structure_stability = Math.max(0, Math.min(1, (lh.accessibility * 0.5 + lh.best_practices * 0.5) / 100));
  const perfPenalty = lh.total_blocking_time_ms > 600 ? 0.15 : 0;
  const scrape_reliability = Math.max(0, Math.min(1,
    ((lh.performance / 100) * 0.7 + (lh.cumulative_layout_shift < 0.15 ? 0.3 : 0.15)) - perfPenalty,
  ));
  const source_quality_score = Math.max(0, Math.min(1,
    seo_integrity * 0.40 + structure_stability * 0.35 + scrape_reliability * 0.25,
  ));
  return { source_quality_score, structure_stability, scrape_reliability, seo_integrity, eligible: source_quality_score >= 0.42, lighthouseAvailable: true };
}
