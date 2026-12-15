// server/src/services/webSearch.ts
// Web search via You.com API (primary) and Geekflare (secondary). Bing HTML scrape retained as
// a last-resort fallback for non-presence checks only.

import { reasoningControlFor } from '../lib/reasoningBudget.js';
import { hasOpenRouterKey, openRouterChat, OPENROUTER_EQUIVALENTS } from '../lib/openRouterChat.js';
import { randomInt } from 'node:crypto';
import httpFetch from '../lib/httpClient.js';

import type { WebSearchPresenceResult, WebSearchResultEntry } from '@aivis/shared-types';
import type { SearchLocaleProfile } from './searchLocale.js';
import { inferSearchLocaleProfile } from './searchLocale.js';
import { textMentionsBrand, resultMatchesCompetitor } from './searchDisambiguation.js';
import { searchGeekflare, isGeekflareAvailable } from './geekflareService.js';
import { searchSerpApiRaw, isSERPAvailable } from './serpService.js';
import { searchExaRaw, isExaConfigured } from './exaService.js';

const BROWSER_USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
];

function pickUserAgent(): string {
  return BROWSER_USER_AGENTS[randomInt(0, BROWSER_USER_AGENTS.length)];
}

function extractHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ');
}

function stripHtml(input: string): string {
  return decodeHtmlEntities(input.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
}

/**
 * Web search presence check. Uses You.com API (SEARCH_API_KEY) as primary,
 * Geekflare search as secondary. Returns empty result if neither is available.
 */
export async function checkWebSearchPresence(
  query: string,
  brandName: string,
  targetUrl: string,
  competitorUrls: string[] = [],
  _localeProfile: SearchLocaleProfile = inferSearchLocaleProfile(targetUrl)
): Promise<WebSearchPresenceResult> {
  try {
    let parsed: Array<{ title: string; snippet: string; href: string }> = [];

    parsed = await searchYouComApi(query, 20);

    if (parsed.length === 0 && isGeekflareAvailable()) {
      const gfResults = await searchGeekflare(query, 20, { source: 'web' });
      parsed = gfResults.map((r) => ({ title: r.title, snippet: r.description, href: r.url }));
    }

    if (parsed.length === 0) {
      parsed = await searchOpenRouterWebRaw(query, 10);
    }

    const targetHostname = extractHost(targetUrl);

    const topResults: WebSearchResultEntry[] = parsed.slice(0, 20).map((r, i) => ({
      title: r.title,
      url: r.href,
      description: r.snippet,
      position: i + 1,
    }));

    // Find brand/target matches
    const matchingResults: WebSearchResultEntry[] = [];
    for (const result of topResults) {
      const resultHost = extractHost(result.url);

      if (
        resultHost === targetHostname ||
        textMentionsBrand(result.title, brandName) ||
        textMentionsBrand(result.description, brandName) ||
        result.url.toLowerCase().includes(targetHostname)
      ) {
        matchingResults.push(result);
      }
    }

    // Find competitor matches
    const competitorUrlsFound: string[] = [];
    for (const compUrl of competitorUrls) {
      const compHost = extractHost(compUrl);
      const found = topResults.some(r => {
        const h = extractHost(r.url);
        return resultMatchesCompetitor(h, r.title, r.description, compHost);
      });
      if (found) competitorUrlsFound.push(compUrl);
    }

    console.log(
      `[WebSearch] query="${query.slice(0, 60)}", results=${topResults.length}, found=${matchingResults.length > 0}, pos=${matchingResults[0]?.position || 0}`
    );

    return {
      found: matchingResults.length > 0,
      position: matchingResults[0]?.position || 0,
      results_checked: topResults.length,
      matching_results: matchingResults,
      competitor_urls_found: competitorUrlsFound,
      top_results: topResults.slice(0, 10),
      source: 'web_search',
    };
  } catch (err: any) {
    const reason = err?.name === 'AbortError' ? 'timeout' : (err?.message || 'unknown');
    console.warn(`[WebSearch] search failed: ${reason} for query="${query.slice(0, 60)}"`);
    return emptySearchResult();
  }
}

function emptySearchResult(): WebSearchPresenceResult {
  return {
    found: false,
    position: 0,
    results_checked: 0,
    matching_results: [],
    competitor_urls_found: [],
    top_results: [],
    source: 'web_search',
  };
}

// ── Bing Web Search (HTML scrape) ────────────────────────────────────────────

function parseBingHtmlResults(html: string): Array<{ title: string; snippet: string; href: string }> {
  // Bing organic results live inside <li class="b_algo"> blocks
  const algoBlockRegex = /<li[^>]*class="b_algo"[^>]*>([\s\S]*?)<\/li>/gi;
  const anchorRegex = /<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i;
  const snippetRegex = /<p[^>]*>([\s\S]*?)<\/p>/i;

  const results: Array<{ title: string; snippet: string; href: string }> = [];
  let block: RegExpExecArray | null;

  while ((block = algoBlockRegex.exec(html)) !== null) {
    const inner = block[1];
    const aMatch = anchorRegex.exec(inner);
    if (!aMatch) continue;

    const href = decodeHtmlEntities(aMatch[1]);
    if (!/^https?:\/\//i.test(href)) continue;
    if (href.includes('bing.com') || href.includes('microsoft.com/bing')) continue;

    const title = stripHtml(aMatch[2]);
    const sMatch = snippetRegex.exec(inner);
    const snippet = sMatch ? stripHtml(sMatch[1]) : '';

    if (!title) continue;
    results.push({ title, snippet, href });
    if (results.length >= 20) break;
  }

  // Fallback: broader <cite> + next-sibling anchor pattern
  if (results.length === 0) {
    const citeRegex = /<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let cMatch: RegExpExecArray | null;
    while ((cMatch = citeRegex.exec(html)) !== null) {
      const href = decodeHtmlEntities(cMatch[1]);
      if (!/^https?:\/\//i.test(href)) continue;
      if (href.includes('bing.com')) continue;
      const title = stripHtml(cMatch[2]);
      if (!title) continue;
      results.push({ title, snippet: '', href });
      if (results.length >= 20) break;
    }
  }

  return results;
}

/**
 * Query Bing web search and check if a brand/URL appears in results.
 * Completely free - no API key, scrapes bing.com/search HTML.
 */
export async function checkBingSearchPresence(
  query: string,
  brandName: string,
  targetUrl: string,
  competitorUrls: string[] = [],
  localeProfile: SearchLocaleProfile = inferSearchLocaleProfile(targetUrl)
): Promise<WebSearchPresenceResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    const searchUrl = `https://www.bing.com/search?q=${encodeURIComponent(query)}&count=20&cc=${encodeURIComponent(localeProfile.region.toUpperCase())}&setlang=${encodeURIComponent(localeProfile.bingLanguage)}&mkt=${encodeURIComponent(localeProfile.bingMarket)}`;

    const res = await httpFetch(searchUrl, {
      method: 'GET',
      headers: {
        'User-Agent': pickUserAgent(),
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': `${localeProfile.bingLanguage},en;q=0.8`,
        'Accept-Encoding': 'gzip, deflate',
        'DNT': '1',
        'Connection': 'keep-alive',
        'Upgrade-Insecure-Requests': '1',
      },
      timeoutMs: 15000,
      attempts: 2,
    } as any);

    if (!res.ok) {
      console.warn(`[WebSearch] Bing returned ${res.status} for query="${query.slice(0, 60)}"`);
      return emptyBingResult();
    }

    const html = await res.text();
    const parsed = parseBingHtmlResults(html);

    if (parsed.length === 0 && html.length > 0) {
      console.warn(`[WebSearch] Bing returned HTML (${html.length} chars) but parser found 0 results for query="${query.slice(0, 60)}"`);
    }

    const targetHostname = extractHost(targetUrl);

    const topResults: WebSearchResultEntry[] = parsed.slice(0, 20).map((r, i) => ({
      title: r.title,
      url: r.href,
      description: r.snippet,
      position: i + 1,
    }));

    const matchingResults: WebSearchResultEntry[] = [];
    for (const result of topResults) {
      const resultHost = extractHost(result.url);

      if (
        resultHost === targetHostname ||
        textMentionsBrand(result.title, brandName) ||
        textMentionsBrand(result.description, brandName) ||
        result.url.toLowerCase().includes(targetHostname)
      ) {
        matchingResults.push(result);
      }
    }

    const competitorUrlsFound: string[] = [];
    for (const compUrl of competitorUrls) {
      const compHost = extractHost(compUrl);
      const found = topResults.some(r => {
        const h = extractHost(r.url);
        return resultMatchesCompetitor(h, r.title, r.description, compHost);
      });
      if (found) competitorUrlsFound.push(compUrl);
    }

    console.log(
      `[WebSearch] Bing query="${query.slice(0, 60)}", results=${topResults.length}, found=${matchingResults.length > 0}, pos=${matchingResults[0]?.position || 0}`
    );

    return {
      found: matchingResults.length > 0,
      position: matchingResults[0]?.position || 0,
      results_checked: topResults.length,
      matching_results: matchingResults,
      competitor_urls_found: competitorUrlsFound,
      top_results: topResults.slice(0, 10),
      source: 'bing_web',
    };
  } catch (err: any) {
    const reason = err?.name === 'AbortError' ? 'timeout' : (err?.message || 'unknown');
    console.warn(`[WebSearch] Bing fetch failed: ${reason} for query="${query.slice(0, 60)}"`);
    return emptyBingResult();
  } finally {
    clearTimeout(timeout);
  }
}

function emptyBingResult(): WebSearchPresenceResult {
  return {
    found: false,
    position: 0,
    results_checked: 0,
    matching_results: [],
    competitor_urls_found: [],
    top_results: [],
    source: 'bing_web',
  };
}

/**
 * Raw Bing HTML scrape — returns parsed {title, snippet, href}[] without brand-matching logic.
 */
export async function scrapeBingRaw(
  query: string,
  maxResults = 10
): Promise<Array<{ title: string; snippet: string; href: string }>> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const searchUrl = `https://www.bing.com/search?q=${encodeURIComponent(query)}&count=20&setlang=en`;
    const res = await httpFetch(searchUrl, {
      method: 'GET',
      headers: {
        'User-Agent': pickUserAgent(),
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept-Encoding': 'gzip, deflate',
        'DNT': '1',
        'Connection': 'keep-alive',
        'Upgrade-Insecure-Requests': '1',
      },
      timeoutMs: 12000,
      attempts: 2,
    } as any);
    if (!res.ok) return [];
    const html = await res.text();
    return parseBingHtmlResults(html).slice(0, maxResults);
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

/**
 * Unified raw search — cascades through:
 * You.com API → Exa (neural) → Geekflare → SerpAPI (Google) → DataForSEO (Google) → Bing HTML.
 * Returns {title, snippet, href}[] without brand-matching.
 */
export async function scrapeSearchRaw(
  query: string,
  maxResults = 20
): Promise<Array<{ title: string; snippet: string; href: string }>> {
  const youResults = await searchYouComApi(query, maxResults);
  if (youResults.length > 0) return youResults;

  // Exa: neural semantic search — best for brand/entity mention discovery
  if (isExaConfigured()) {
    const exaResults = await searchExaRaw(query, { numResults: maxResults });
    if (exaResults.length > 0) return exaResults.map((r) => ({ title: r.title, snippet: r.snippet, href: r.href }));
  }

  if (isGeekflareAvailable()) {
    const gfResults = await searchGeekflare(query, maxResults, { source: 'web' });
    if (gfResults.length > 0) {
      return gfResults.map((r) => ({ title: r.title, snippet: r.description, href: r.url }));
    }
  }

  if (isSERPAvailable()) {
    const serpResults = await searchSerpApiRaw(query, maxResults);
    if (serpResults.length > 0) return serpResults;
  }

  // DataForSEO: real Google organic results — no bot detection, structured data
  if (isDataForSEOConfigured()) {
    const dfsResults = await searchDataForSEORaw(query, maxResults);
    if (dfsResults.length > 0) return dfsResults;
  }

  const orResults = await searchOpenRouterWebRaw(query, maxResults);
  if (orResults.length > 0) return orResults;

  return scrapeBingRaw(query, maxResults);
}

// ── DataForSEO Organic SERP ───────────────────────────────────────────────────

function isDataForSEOConfigured(): boolean {
  return !!(process.env.DATAFORSEO_LOGIN?.trim() && process.env.DATAFORSEO_PASSWORD?.trim());
}

async function searchDataForSEORaw(
  query: string,
  maxResults = 20,
): Promise<Array<{ title: string; snippet: string; href: string }>> {
  const login = process.env.DATAFORSEO_LOGIN?.trim();
  const password = process.env.DATAFORSEO_PASSWORD?.trim();
  if (!login || !password) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20_000);
  try {
    const res = await httpFetch('https://api.dataforseo.com/v3/serp/google/organic/live/advanced', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${Buffer.from(`${login}:${password}`).toString('base64')}`,
      },
      body: JSON.stringify([{
        keyword: query,
        language_code: 'en',
        location_code: 2840,
        depth: Math.min(maxResults, 100),
        se_domain: 'google.com',
      }]),
      timeoutMs: 20000,
      attempts: 3,
    } as any);
    clearTimeout(timer);
    if (!res.ok) return [];
    const json = await res.json() as {
      tasks?: Array<{ status_code: number; result?: Array<{ items?: Array<{ type: string; title?: string; description?: string; url?: string }> }> }>;
    };
    const items = json.tasks?.[0]?.result?.[0]?.items ?? [];
    return items
      .filter((it) => it.type === 'organic' && it.url && it.title)
      .slice(0, maxResults)
      .map((it) => ({
        title: String(it.title || ''),
        snippet: String(it.description || ''),
        href: String(it.url || ''),
      }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

/** @deprecated Use scrapeSearchRaw instead */
export const scrapeDDGRaw = scrapeSearchRaw;

// ── Brave Web Search (HTML scrape) ──────────────────────────────────────────

function parseBraveHtmlResults(html: string): Array<{ title: string; snippet: string; href: string }> {
  // Brave organic results live inside <div class="snippet" data-type="web"> blocks
  // Each has an <a class="result-header"> and <p class="snippet-description">
  const snippetBlockRegex = /<div[^>]*class="[^"]*snippet[^"]*"[^>]*data-type="web"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/gi;
  const headerAnchorRegex = /<a[^>]*class="[^"]*(?:result-header|heading)[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i;
  const descRegex = /<p[^>]*class="[^"]*(?:snippet-description|snippet-content)[^"]*"[^>]*>([\s\S]*?)<\/p>/i;

  const results: Array<{ title: string; snippet: string; href: string }> = [];
  let block: RegExpExecArray | null;

  while ((block = snippetBlockRegex.exec(html)) !== null) {
    const inner = block[1];
    const aMatch = headerAnchorRegex.exec(inner);
    if (!aMatch) continue;

    const href = decodeHtmlEntities(aMatch[1]);
    if (!/^https?:\/\//i.test(href)) continue;
    if (href.includes('brave.com/search') || href.includes('search.brave.com')) continue;

    const title = stripHtml(aMatch[2]);
    const dMatch = descRegex.exec(inner);
    const snippet = dMatch ? stripHtml(dMatch[1]) : '';

    if (!title) continue;
    results.push({ title, snippet, href });
    if (results.length >= 20) break;
  }

  // Fallback: broader <a> with href + <span class="url"> pattern
  if (results.length === 0) {
    const altRegex = /<a[^>]*href="(https?:\/\/[^"]+)"[^>]*>\s*<span[^>]*class="[^"]*url[^"]*"[^>]*>[\s\S]*?<\/span>\s*<\/a>\s*<a[^>]*>([\s\S]*?)<\/a>/gi;
    let aMatch: RegExpExecArray | null;
    while ((aMatch = altRegex.exec(html)) !== null) {
      const href = decodeHtmlEntities(aMatch[1]);
      if (href.includes('brave.com')) continue;
      const title = stripHtml(aMatch[2]);
      if (!title) continue;
      results.push({ title, snippet: '', href });
      if (results.length >= 20) break;
    }
  }

  return results;
}

/**
 * Query Brave Search and check if a brand/URL appears in results.
 * Completely free - no API key, scrapes search.brave.com HTML.
 */
export async function checkBraveSearchPresence(
  query: string,
  brandName: string,
  targetUrl: string,
  competitorUrls: string[] = [],
  localeProfile: SearchLocaleProfile = inferSearchLocaleProfile(targetUrl)
): Promise<WebSearchPresenceResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    const searchUrl = `https://search.brave.com/search?q=${encodeURIComponent(query)}&source=web&country=${encodeURIComponent(localeProfile.braveCountry)}`;

    const res = await fetch(searchUrl, {
      method: 'GET',
      headers: {
        'User-Agent': pickUserAgent(),
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': `${localeProfile.bingLanguage},en;q=0.8`,
        'Accept-Encoding': 'gzip, deflate',
        'DNT': '1',
        'Connection': 'keep-alive',
        'Upgrade-Insecure-Requests': '1',
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      console.warn(`[WebSearch] Brave returned ${res.status} for query="${query.slice(0, 60)}"`);
      return emptyBraveResult();
    }

    const html = await res.text();
    const parsed = parseBraveHtmlResults(html);

    if (parsed.length === 0 && html.length > 0) {
      console.warn(`[WebSearch] Brave returned HTML (${html.length} chars) but parser found 0 results for query="${query.slice(0, 60)}"`);
    }

    const targetHostname = extractHost(targetUrl);

    const topResults: WebSearchResultEntry[] = parsed.slice(0, 20).map((r, i) => ({
      title: r.title,
      url: r.href,
      description: r.snippet,
      position: i + 1,
    }));

    const matchingResults: WebSearchResultEntry[] = [];
    for (const result of topResults) {
      const resultHost = extractHost(result.url);

      if (
        resultHost === targetHostname ||
        textMentionsBrand(result.title, brandName) ||
        textMentionsBrand(result.description, brandName) ||
        result.url.toLowerCase().includes(targetHostname)
      ) {
        matchingResults.push(result);
      }
    }

    const competitorUrlsFound: string[] = [];
    for (const compUrl of competitorUrls) {
      const compHost = extractHost(compUrl);
      const found = topResults.some(r => {
        const h = extractHost(r.url);
        return resultMatchesCompetitor(h, r.title, r.description, compHost);
      });
      if (found) competitorUrlsFound.push(compUrl);
    }

    console.log(
      `[WebSearch] Brave query="${query.slice(0, 60)}", results=${topResults.length}, found=${matchingResults.length > 0}, pos=${matchingResults[0]?.position || 0}`
    );

    return {
      found: matchingResults.length > 0,
      position: matchingResults[0]?.position || 0,
      results_checked: topResults.length,
      matching_results: matchingResults,
      competitor_urls_found: competitorUrlsFound,
      top_results: topResults.slice(0, 10),
      source: 'brave_web',
    };
  } catch (err: any) {
    const reason = err?.name === 'AbortError' ? 'timeout' : (err?.message || 'unknown');
    console.warn(`[WebSearch] Brave fetch failed: ${reason} for query="${query.slice(0, 60)}"`);
    return emptyBraveResult();
  } finally {
    clearTimeout(timeout);
  }
}

function emptyBraveResult(): WebSearchPresenceResult {
  return {
    found: false,
    position: 0,
    results_checked: 0,
    matching_results: [],
    competitor_urls_found: [],
    top_results: [],
    source: 'brave_web',
  };
}

function parseYahooHtmlResults(html: string): Array<{ title: string; snippet: string; href: string }> {
  const resultBlockRegex = /<div[^>]*class="[^"]*(?:algo|dd\s+algo)[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<\/div>/gi;
  const headingRegex = /<h3[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i;
  const snippetRegex = /<p[^>]*class="[^"]*(?:compText|lh-16)[^"]*"[^>]*>([\s\S]*?)<\/p>/i;
  const results: Array<{ title: string; snippet: string; href: string }> = [];
  let block: RegExpExecArray | null;

  while ((block = resultBlockRegex.exec(html)) !== null) {
    const inner = block[1];
    const heading = headingRegex.exec(inner);
    if (!heading) continue;
    const href = decodeHtmlEntities(heading[1]);
    if (!/^https?:\/\//i.test(href) || href.includes('search.yahoo.com')) continue;
    const title = stripHtml(heading[2]);
    if (!title) continue;
    const snippet = stripHtml(snippetRegex.exec(inner)?.[1] || '');
    results.push({ title, snippet, href });
    if (results.length >= 20) break;
  }

  if (results.length === 0) {
    const genericRegex = /<h3[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let match: RegExpExecArray | null;
    while ((match = genericRegex.exec(html)) !== null) {
      const href = decodeHtmlEntities(match[1]);
      if (!/^https?:\/\//i.test(href) || href.includes('search.yahoo.com')) continue;
      const title = stripHtml(match[2]);
      if (!title) continue;
      results.push({ title, snippet: '', href });
      if (results.length >= 20) break;
    }
  }

  return results;
}

export async function checkYahooSearchPresence(
  query: string,
  brandName: string,
  targetUrl: string,
  competitorUrls: string[] = [],
  localeProfile: SearchLocaleProfile = inferSearchLocaleProfile(targetUrl)
): Promise<WebSearchPresenceResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);

  try {
    const searchUrl = `https://search.yahoo.com/search?p=${encodeURIComponent(query)}&vl=${encodeURIComponent(localeProfile.language)}`;

    const res = await fetch(searchUrl, {
      method: 'GET',
      headers: {
        'User-Agent': pickUserAgent(),
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': `${localeProfile.bingLanguage},en;q=0.8`,
        'Accept-Encoding': 'gzip, deflate',
        'DNT': '1',
        'Connection': 'keep-alive',
        'Upgrade-Insecure-Requests': '1',
      },
      signal: controller.signal,
    });

    if (!res.ok) {
      return emptyYahooResult();
    }

    const html = await res.text();
    const parsed = parseYahooHtmlResults(html);
    const targetHostname = extractHost(targetUrl);

    const topResults: WebSearchResultEntry[] = parsed.slice(0, 20).map((result, index) => ({
      title: result.title,
      url: result.href,
      description: result.snippet,
      position: index + 1,
    }));

    const matchingResults = topResults.filter((result) => {
      const resultHost = extractHost(result.url);

      return (
        resultHost === targetHostname ||
        textMentionsBrand(result.title, brandName) ||
        textMentionsBrand(result.description, brandName) ||
        result.url.toLowerCase().includes(targetHostname)
      );
    });

    const competitorUrlsFound = competitorUrls.filter((compUrl) => {
      const compHost = extractHost(compUrl);
      return topResults.some((result) => {
        const resultHost = extractHost(result.url);
        return resultMatchesCompetitor(resultHost, result.title, result.description, compHost);
      });
    });

    return {
      found: matchingResults.length > 0,
      position: matchingResults[0]?.position || 0,
      results_checked: topResults.length,
      matching_results: matchingResults,
      competitor_urls_found: competitorUrlsFound,
      top_results: topResults.slice(0, 10),
      source: 'yahoo_web',
    };
  } catch {
    return emptyYahooResult();
  } finally {
    clearTimeout(timeout);
  }
}

function emptyYahooResult(): WebSearchPresenceResult {
  return {
    found: false,
    position: 0,
    results_checked: 0,
    matching_results: [],
    competitor_urls_found: [],
    top_results: [],
    source: 'yahoo_web',
  };
}

// ── OpenRouter web search (openrouter:web_search server tool) ─────────────────
// Uses the OpenRouter `openrouter:web_search` server tool (the current,
// non-deprecated mechanism — the `plugins: [{ id: 'web' }]` approach is
// deprecated). The model decides whether to search and returns grounded,
// cited output with `url_citation` annotations. We extract those citations to
// build a WebSearchPresenceResult. Requires OPENROUTER_API_KEY.

const OPENROUTER_WEB_SEARCH_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const OPENROUTER_WEB_SEARCH_MODEL =
  process.env.OPENROUTER_WEB_SEARCH_MODEL || 'openai/gpt-5-mini';
const OPENROUTER_WEB_SEARCH_MAX_RESULTS = Math.min(
  25,
  Math.max(1, Number(process.env.OPENROUTER_WEB_SEARCH_MAX_RESULTS || 10))
);

function getOpenRouterApiKey(): string {
  return (
    process.env.OPENROUTER_API_KEY ||
    process.env.OPEN_ROUTER_API_KEY ||
    ''
  ).trim();
}

function isOpenRouterWebSearchAvailable(): boolean {
  return Boolean(getOpenRouterApiKey());
}

function emptyOpenRouterResult(): WebSearchPresenceResult {
  return {
    found: false,
    position: 0,
    results_checked: 0,
    matching_results: [],
    competitor_urls_found: [],
    top_results: [],
    source: 'openrouter_web',
  };
}

interface OpenRouterCitation {
  url?: string;
  content?: string;
  start_index?: number;
  end_index?: number;
}

/**
 * Query OpenRouter's `openrouter:web_search` server tool and check whether a
 * brand/URL appears in the grounded, cited results. Returns an empty result
 * when the API key is missing or the request fails (never throws).
 */
export async function checkOpenRouterSearchPresence(
  query: string,
  brandName: string,
  targetUrl: string,
  competitorUrls: string[] = []
): Promise<WebSearchPresenceResult> {
  if (!isOpenRouterWebSearchAvailable()) {
    return emptyOpenRouterResult();
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);

  try {
    const res = await fetch(OPENROUTER_WEB_SEARCH_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${getOpenRouterApiKey()}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': 'https://aivis.biz',
        'X-Title': 'AiVIS Cite Ledger',
      },
      body: JSON.stringify({
        model: OPENROUTER_WEB_SEARCH_MODEL,
        messages: [
          {
            role: 'user',
            content: query,
          },
        ],
        tools: [
          {
            type: 'openrouter:web_search',
            parameters: {
              engine: 'auto',
              max_results: OPENROUTER_WEB_SEARCH_MAX_RESULTS,
              max_total_results: OPENROUTER_WEB_SEARCH_MAX_RESULTS,
            },
          },
        ],
        max_tool_calls: 1,
        max_tokens: 900,
        temperature: 0.2,
        stream: false,
        ...(reasoningControlFor(OPENROUTER_WEB_SEARCH_MODEL) ? { reasoning: reasoningControlFor(OPENROUTER_WEB_SEARCH_MODEL) } : {}),
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      console.warn(
        `[WebSearch] OpenRouter web search returned ${res.status} for query="${query.slice(0, 60)}"`
      );
      return emptyOpenRouterResult();
    }

    const data = (await res.json()) as {
      choices?: Array<{
        message?: {
          content?: string;
          annotations?: OpenRouterCitation[];
        };
      }>;
    };

    // Collect url_citation annotations from the assistant message. OpenRouter
    // surfaces web search results to API callers via these annotations.
    const citations: OpenRouterCitation[] = [];
    for (const choice of data?.choices ?? []) {
      const annotations = choice?.message?.annotations;
      if (Array.isArray(annotations)) {
        for (const ann of annotations) {
          if (ann && typeof ann.url === 'string' && ann.url.trim()) {
            citations.push(ann);
          }
        }
      }
    }

    // Deduplicate by URL, preserving order.
    const seen = new Set<string>();
    const uniqueCitations = citations.filter((c) => {
      const url = c.url || '';
      if (seen.has(url)) return false;
      seen.add(url);
      return true;
    });

    const targetHostname = extractHost(targetUrl);

    const topResults: WebSearchResultEntry[] = uniqueCitations.map((c, i) => ({
      title: extractHost(c.url || ''),
      url: c.url || '',
      description: c.content || '',
      position: i + 1,
    }));

    const matchingResults = topResults.filter((result) => {
      const resultHost = extractHost(result.url);
      return (
        resultHost === targetHostname ||
        textMentionsBrand(result.title, brandName) ||
        textMentionsBrand(result.description, brandName) ||
        result.url.toLowerCase().includes(targetHostname)
      );
    });

    const competitorUrlsFound = competitorUrls.filter((compUrl) => {
      const compHost = extractHost(compUrl);
      return topResults.some((result) => {
        const resultHost = extractHost(result.url);
        return resultMatchesCompetitor(resultHost, result.title, result.description, compHost);
      });
    });

    console.log(
      `[WebSearch] OpenRouter query="${query.slice(0, 60)}", results=${topResults.length}, found=${matchingResults.length > 0}, pos=${matchingResults[0]?.position || 0}`
    );

    return {
      found: matchingResults.length > 0,
      position: matchingResults[0]?.position || 0,
      results_checked: topResults.length,
      matching_results: matchingResults,
      competitor_urls_found: competitorUrlsFound,
      top_results: topResults.slice(0, 10),
      source: 'openrouter_web',
    };
  } catch (err: any) {
    const reason = err?.name === 'AbortError' ? 'timeout' : (err?.message || 'unknown');
    console.warn(
      `[WebSearch] OpenRouter web search failed: ${reason} for query="${query.slice(0, 60)}"`
    );
    return emptyOpenRouterResult();
  } finally {
    clearTimeout(timeout);
  }
}

/** You.com key: YDC_API_KEY (You.com's documented name) or the older SEARCH_API_KEY. */
export function getYouComApiKey(): string {
  return (process.env.YDC_API_KEY || process.env.SEARCH_API_KEY || '').trim();
}

/** Both auth styles You.com documents; whichever the key's platform expects is honoured. */
function youComAuthHeaders(apiKey: string): Record<string, string> {
  return { 'X-API-Key': apiKey, Authorization: `Bearer ${apiKey}` };
}

const YOUCOM_AUTH_COOLDOWN_MS = 10 * 60_000;
let youComDisabledUntil = 0;

/**
 * Web results via OpenRouter's web plugin (real url_citation sources). Used
 * when the dedicated search APIs return nothing. Returns [] without a key or
 * on failure; never fabricates results.
 */
export async function searchOpenRouterWebRaw(
  query: string,
  maxResults = 10,
): Promise<Array<{ title: string; snippet: string; href: string }>> {
  if (!hasOpenRouterKey()) return [];
  try {
    const r = await openRouterChat({
      model: process.env.OPENROUTER_SEARCH_MODEL || OPENROUTER_EQUIVALENTS.openai,
      prompt: `Search the web for: ${query}\nList the most relevant pages you found, one line each.`,
      maxTokens: 400,
      temperature: 0,
      timeoutMs: 20_000,
      webSearch: true,
      maxWebResults: Math.min(Math.max(maxResults, 1), 10),
      title: 'AiVIS Web Evidence',
    });
    const fromSources = r.sources.map((s) => ({ title: s.title || extractHost(s.url), snippet: s.snippet, href: s.url }));
    const known = new Set(fromSources.map((s) => s.href));
    const extra = r.citedUrls.filter((u) => !known.has(u)).map((u) => ({ title: extractHost(u), snippet: '', href: u }));
    return [...fromSources, ...extra].slice(0, maxResults);
  } catch (err) {
    console.warn(`[OpenRouterWeb] search failed: ${(err as Error)?.message || err}`);
    return [];
  }
}

/**
 * You.com Search API with livecrawl — returns structured results with full page markdown.
 * Requires SEARCH_API_KEY env var. Returns [] if key missing or request fails.
 */
export async function searchYouComApi(
  query: string,
  maxResults = 20
): Promise<Array<{ title: string; snippet: string; href: string; markdown?: string }>> {
  const apiKey = getYouComApiKey();
  if (!apiKey) return [];
  if (Date.now() < youComDisabledUntil) return [];

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    // Current documented API: POST https://ydc-index.io/v1/search with a JSON
    // body. This replaces the legacy GET api.ydc-index.io/search, which returned
    // 403 in production. YOUCOM_SEARCH_URL overrides the endpoint.
    const endpoint = process.env.YOUCOM_SEARCH_URL || 'https://ydc-index.io/v1/search';
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        ...youComAuthHeaders(apiKey),
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify({
        query,
        count: Math.min(maxResults, 20),
        extraction: {
          extraction_mode: 'full_page',
          extraction_source: 'blend',
          full_page: { extraction_formats: ['markdown'] },
        },
      }),
      signal: controller.signal,
    });

    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        // Bad or unentitled key: stop paying a round trip per query.
        youComDisabledUntil = Date.now() + YOUCOM_AUTH_COOLDOWN_MS;
        console.warn(`[YouCom] HTTP ${res.status}; skipping You.com for ${YOUCOM_AUTH_COOLDOWN_MS / 60000} min`);
      } else {
        console.warn('[YouCom] search failed', { status: res.status, query });
      }
      return [];
    }

    const data = await res.json() as {
      results?: {
        web?: Array<{
          url?: string;
          title?: string;
          description?: string;
          snippets?: string[];
          contents?: { markdown?: string; highlights?: string[] };
        }>;
      };
    };

    const results = (data?.results?.web ?? [])
      .filter((r) => r.url && r.title)
      .map((r) => ({
        title: r.title ?? '',
        snippet: r.contents?.highlights?.[0] ?? r.snippets?.[0] ?? r.description ?? '',
        href: r.url ?? '',
        markdown: r.contents?.markdown,
      }))
      .slice(0, maxResults);
    // Success line so production checks can confirm You.com is live, not just silent.
    console.info('[YouCom] search ok', { status: res.status, results: results.length, query: query.slice(0, 60) });
    return results;
  } catch (err: any) {
    const reason = err?.name === 'AbortError' ? 'timeout' : (err?.message ?? 'unknown');
    console.warn('[YouCom] search error', { reason, query: query.slice(0, 60) });
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

// ── You.com Research API ──────────────────────────────────────────────────────
// Performs agentic web research: reads multiple sources, synthesizes a cited
// markdown answer. Used for citation probing with natural-language human queries.
// Same SEARCH_API_KEY as the Search API.

export type YouResearchEffort = 'lite' | 'standard' | 'deep' | 'exhaustive';

export interface YouResearchSource {
  url: string;
  title: string;
  snippets: string[];
}

export interface YouResearchResult {
  content: string;
  content_type: 'text' | 'object';
  sources: YouResearchSource[];
}

/**
 * Calls the You.com Research API with a natural-language question.
 * Returns the synthesized answer (markdown) and cited sources.
 * Returns null if the API key is missing or the call fails.
 */
export async function researchYouCom(
  query: string,
  effort: YouResearchEffort = 'lite',
  options: { includeDomains?: string[]; excludeDomains?: string[] } = {}
): Promise<YouResearchResult | null> {
  const apiKey = getYouComApiKey();
  if (!apiKey) return null;

  const timeoutMs = effort === 'lite' ? 15_000 : effort === 'standard' ? 25_000 : effort === 'deep' ? 45_000 : 70_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const body: Record<string, unknown> = { input: query, research_effort: effort };
    if (options.includeDomains?.length) body.source_control = { include_domains: options.includeDomains };
    else if (options.excludeDomains?.length) body.source_control = { exclude_domains: options.excludeDomains };

    const res = await fetch('https://api.you.com/v1/research', {
      method: 'POST',
      headers: { ...youComAuthHeaders(apiKey), 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!res.ok) {
      console.warn('[YouResearch] failed', { status: res.status, query: query.slice(0, 60) });
      return null;
    }

    const data = await res.json() as {
      output?: {
        content?: string;
        content_type?: string;
        sources?: Array<{ url?: string; title?: string; snippets?: string[] }>;
      };
    };

    const output = data?.output;
    if (!output) {
      console.warn('[YouResearch] empty output', { status: res.status, query: query.slice(0, 60) });
      return null;
    }

    const result: YouResearchResult = {
      content: output.content ?? '',
      content_type: (output.content_type ?? 'text') as 'text' | 'object',
      sources: (output.sources ?? [])
        .map((s) => ({ url: s.url ?? '', title: s.title ?? '', snippets: s.snippets ?? [] }))
        .filter((s) => s.url),
    };
    console.info('[YouResearch] ok', { status: res.status, sources: result.sources.length, effort, query: query.slice(0, 60) });
    return result;
  } catch (err: any) {
    const reason = err?.name === 'AbortError' ? 'timeout' : (err?.message ?? 'unknown');
    console.warn('[YouResearch] error', { reason, query: query.slice(0, 60) });
    return null;
  } finally {
    clearTimeout(timer);
  }
}
