import { isSafeExternalUrl } from "../../middleware/securityMiddleware.js";
import {
  DISCOVERY_CONFIG,
  type CrawlJobOptions,
  type DiscoveredUrl,
} from '@shared/types.js';

interface RobotsRules {
  disallowed: RegExp[];
  crawlDelay: number;
}

const robotsCache = new Map<string, RobotsRules>();

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  let currentUrl = url;
  const maxRedirects = 5;

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    if (!isSafeExternalUrl(currentUrl)) throw new Error(`Blocked SSRF target: ${currentUrl}`);

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);

    try {
      const res = await fetch(currentUrl, {
        signal: ctrl.signal,
        headers: { "User-Agent": DISCOVERY_CONFIG.userAgent },
        redirect: "manual",
      });

      const location = res.headers.get("location");
      if (!location || (res.status < 300 || res.status > 399)) return res;

      const next = normalizeUrl(location, currentUrl);
      if (!next) throw new Error(`Invalid redirect target: ${location}`);
      currentUrl = next;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error(`Redirect limit exceeded for ${url}`);
}

async function fetchRobots(origin: string): Promise<RobotsRules> {
  if (robotsCache.has(origin)) return robotsCache.get(origin)!;

  const rules: RobotsRules = { disallowed: [], crawlDelay: 0 };
  try {
    const res = await fetchWithTimeout(`${origin}/robots.txt`, 5_000);
    if (!res.ok) {
      robotsCache.set(origin, rules);
      return rules;
    }

    const text = await res.text();
    let inBlock = false;
    for (const raw of text.split("\n")) {
      const line = raw.trim();
      if (/^user-agent:\s*\*/i.test(line) || /^user-agent:\s*AiVIS Cite Ledger/i.test(line)) inBlock = true;
      else if (/^user-agent:/i.test(line)) inBlock = false;
      if (!inBlock) continue;

      const disallow = line.match(/^disallow:\s*(.+)/i)?.[1]?.trim();
      if (disallow && disallow !== "/") {
        rules.disallowed.push(new RegExp("^" + disallow
          .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
          .replace(/\\\*/g, ".*")));
      }

      const delay = line.match(/^crawl-delay:\s*(\d+)/i)?.[1];
      if (delay) rules.crawlDelay = Math.min(Number.parseInt(delay, 10) * 1000, 10_000);
    }
  } catch {
    // non-fatal
  }

  robotsCache.set(origin, rules);
  return rules;
}

function isAllowedByRobots(url: string, rules: RobotsRules): boolean {
  try {
    const path = new URL(url).pathname;
    return !rules.disallowed.some((rule) => rule.test(path));
  } catch {
    return false;
  }
}

export function normalizeUrl(raw: string, base?: string): string | null {
  try {
    const u = new URL(raw, base);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    u.hash = "";
    return u.href;
  } catch {
    return null;
  }
}

function passPatterns(url: string, options: CrawlJobOptions): boolean {
  const path = (() => {
    try {
      return new URL(url).pathname;
    } catch {
      return url;
    }
  })();

  for (const pat of options.excludePatterns) {
    if (new RegExp(pat, "i").test(path)) return false;
  }

  if (options.includePatterns.length > 0) {
    return options.includePatterns.some((pat) => new RegExp(pat, "i").test(path));
  }

  return true;
}

export function isSameDomain(url: string, rootUrl: string): boolean {
  try {
    return new URL(url).hostname === new URL(rootUrl).hostname;
  } catch {
    return false;
  }
}

async function parseSitemapXml(
  sitemapUrl: string,
  rootUrl: string,
  depth: number,
  visited: Set<string>,
  options: CrawlJobOptions,
  onUrl: (u: DiscoveredUrl) => void,
): Promise<void> {
  if (depth > DISCOVERY_CONFIG.maxSitemapDepth) return;
  if (visited.has(sitemapUrl)) return;
  visited.add(sitemapUrl);

  let text = "";
  try {
    const res = await fetchWithTimeout(sitemapUrl, DISCOVERY_CONFIG.requestTimeoutMs);
    if (!res.ok) return;
    text = await res.text();
  } catch {
    return;
  }

  for (const m of text.matchAll(/<sitemap>\s*<loc>([^<]+)<\/loc>/gi)) {
    const child = normalizeUrl(m[1].trim());
    if (child && isSameDomain(child, rootUrl)) {
      await parseSitemapXml(child, rootUrl, depth + 1, visited, options, onUrl);
    }
  }

  for (const m of text.matchAll(/<loc>([^<]+)<\/loc>/gi)) {
    const url = normalizeUrl(m[1].trim());
    if (!url) continue;
    if (!options.followExternalLinks && !isSameDomain(url, rootUrl)) continue;
    if (!passPatterns(url, options)) continue;
    onUrl({ url, depth: 0, source: "sitemap", discovered_from: sitemapUrl });
  }
}

async function crawlLinksFromPage(
  pageUrl: string,
  rootUrl: string,
  depth: number,
  options: CrawlJobOptions,
): Promise<string[]> {
  if (depth > options.maxDepth) return [];

  try {
    const res = await fetchWithTimeout(pageUrl, DISCOVERY_CONFIG.requestTimeoutMs);
    if (!res.ok) return [];
    const contentType = res.headers.get("content-type") || "";
    if (!contentType.includes("text/html")) return [];
    const html = await res.text();
    const links: string[] = [];

    for (const m of html.matchAll(/href=["']([^"']+)["']/gi)) {
      const candidate = normalizeUrl(m[1], pageUrl);
      if (!candidate) continue;
      if (!isSameDomain(candidate, rootUrl)) continue;
      if (!passPatterns(candidate, options)) continue;
      if (/\.(css|js|png|jpg|jpeg|gif|svg|webp|ico|woff|woff2|ttf|pdf|zip|gz)(\?|$)/i.test(candidate)) continue;
      links.push(candidate);
    }

    return [...new Set(links)];
  } catch {
    return [];
  }
}

export function parseUrlsFromCsv(content: string): string[] {
  const urls: string[] = [];
  for (const line of content.split("\n")) {
    for (const cell of line.split(",")) {
      const clean = cell.replace(/["'\r]/g, "").trim();
      const url = normalizeUrl(clean);
      if (url) urls.push(url);
    }
  }
  return [...new Set(urls)];
}

export function parseUrlsFromJson(content: string): string[] {
  const urls: string[] = [];
  try {
    const parsed = JSON.parse(content) as unknown;
    const values = Array.isArray(parsed) ? parsed : Object.values(parsed as Record<string, unknown>).flat();
    for (const item of values) {
      if (typeof item === "string") {
        const url = normalizeUrl(item.trim());
        if (url) urls.push(url);
      } else if (item && typeof item === "object") {
        const obj = item as Record<string, unknown>;
        const candidate = obj.url || obj.loc || obj.href;
        if (typeof candidate === "string") {
          const url = normalizeUrl(candidate.trim());
          if (url) urls.push(url);
        }
      }
    }
  } catch {
    for (const line of content.split("\n")) {
      try {
        const obj = JSON.parse(line.trim()) as Record<string, unknown>;
        const candidate = typeof obj.url === "string" ? obj.url : typeof obj.loc === "string" ? obj.loc : typeof obj.href === "string" ? obj.href : "";
        const url = normalizeUrl(candidate.trim());
        if (url) urls.push(url);
      } catch {
        // ignore malformed lines
      }
    }
  }
  return [...new Set(urls)];
}

export function parseUrlsFromTxt(content: string): string[] {
  const urls: string[] = [];
  for (const line of content.split("\n")) {
    const url = normalizeUrl(line.replace(/[\r\t]/g, "").trim());
    if (url) urls.push(url);
  }
  return [...new Set(urls)];
}

export interface DiscoveryResult {
  urls: DiscoveredUrl[];
  robotsDelay: number;
  sitemapFound: boolean;
  deepCrawlUsed: boolean;
  errors: string[];
}

export async function discoverUrls(
  rootUrl: string,
  options: CrawlJobOptions,
  pageCap: number,
  onProgress?: (found: number) => void,
): Promise<DiscoveryResult> {
  const discovered = new Map<string, DiscoveredUrl>();
  const visitedSitemaps = new Set<string>();
  const errors: string[] = [];
  let sitemapFound = false;
  let robotsDelay = 0;

  let robots: RobotsRules = { disallowed: [], crawlDelay: 0 };
  if (options.respectRobotsTxt) {
    try {
      robots = await fetchRobots(new URL(rootUrl).origin);
      robotsDelay = robots.crawlDelay;
    } catch (err: any) {
      errors.push(`robots.txt fetch failed: ${err?.message || "unknown"}`);
    }
  }

  function addUrl(item: DiscoveredUrl): boolean {
    if (discovered.size >= pageCap) return false;
    if (discovered.has(item.url)) return false;
    if (options.respectRobotsTxt && !isAllowedByRobots(item.url, robots)) return false;
    if (options.deduplicateQueryStrings) {
      const stem = item.url.split("?")[0];
      for (const existing of discovered.values()) {
        if (existing.url.split("?")[0] === stem) return false;
      }
    }
    discovered.set(item.url, item);
    onProgress?.(discovered.size);
    return true;
  }

  for (const path of DISCOVERY_CONFIG.sitemapPaths) {
    if (discovered.size >= pageCap) break;
    const sitemapUrl = new URL(rootUrl).origin + path;
    const before = discovered.size;
    await parseSitemapXml(sitemapUrl, rootUrl, 0, visitedSitemaps, options, (u) => {
      addUrl(u);
    });
    if (discovered.size > before) sitemapFound = true;
  }

  let deepCrawlUsed = false;
  if (discovered.size < pageCap) {
    deepCrawlUsed = true;
    const queue: Array<{ url: string; depth: number }> = [{ url: rootUrl, depth: 0 }];
    const crawled = new Set<string>();
    addUrl({ url: rootUrl, depth: 0, source: "link", discovered_from: null });

    while (queue.length > 0 && discovered.size < pageCap) {
      const current = queue.shift()!;
      if (crawled.has(current.url)) continue;
      crawled.add(current.url);

      if (current.depth >= options.maxDepth) continue;

      const links = await crawlLinksFromPage(current.url, rootUrl, current.depth, options);
      for (const link of links) {
        if (discovered.size >= pageCap) break;
        const added = addUrl({
          url: link,
          depth: current.depth + 1,
          source: "link",
          discovered_from: current.url,
        });
        if (added && current.depth + 1 < options.maxDepth) {
          queue.push({ url: link, depth: current.depth + 1 });
        }
      }

      await sleep(robotsDelay > 0 ? robotsDelay : 200);
    }
  }

  return {
    urls: [...discovered.values()],
    robotsDelay,
    sitemapFound,
    deepCrawlUsed,
    errors,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

