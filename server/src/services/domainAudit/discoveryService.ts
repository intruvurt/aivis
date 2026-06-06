/**
 * Domain Discovery , finds the indexable pages of a site.
 *
 * Deterministic discovery: scrape the homepage once (gives sitemap URLs +
 * internal anchors + robots state), then build a same-host, deduped, filtered
 * page set up to the tier cap. Reuses the existing single-page scraper, so we
 * never re-implement crawling or robots handling.
 */

import { scrapeWebsite, type ScrapeResult } from '../scraper.js';

export interface DiscoveredPage {
  url: string;
  depth: number;
  isHomepage: boolean;
}

export interface DiscoveryResult {
  rootUrl: string;
  rootHost: string;
  homepageScrape: ScrapeResult | null;
  pages: DiscoveredPage[];
  /** True when robots.txt blocks AI crawlers at the root (surfaced, not enforced as a hard stop). */
  robotsBlocksAi: boolean;
}

// Paths that are never useful for an AI-citation audit (auth/app/asset surfaces).
const EXCLUDED_PREFIXES = [
  '/api/', '/app/', '/admin', '/auth', '/login', '/signup', '/logout',
  '/billing', '/settings', '/profile', '/account', '/cart', '/checkout',
  '/wp-admin', '/wp-login',
];
const EXCLUDED_EXTENSIONS = /\.(png|jpe?g|gif|svg|webp|ico|css|js|mjs|json|xml|txt|pdf|zip|gz|mp4|mp3|woff2?|ttf|eot)(\?|$)/i;

function safeUrl(raw: string, base?: string): URL | null {
  try {
    return new URL(raw, base);
  } catch {
    return null;
  }
}

function normalizeForDedupe(u: URL): string {
  // Drop hash + trailing slash; keep query (can be a distinct page). Lowercase host.
  u.hash = '';
  const path = u.pathname.replace(/\/+$/, '') || '/';
  return `${u.protocol}//${u.host.toLowerCase()}${path}${u.search}`;
}

function isCandidatePath(u: URL): boolean {
  const p = u.pathname.toLowerCase();
  if (EXCLUDED_PREFIXES.some((pre) => p === pre || p.startsWith(pre))) return false;
  if (EXCLUDED_EXTENSIONS.test(u.pathname)) return false;
  return true;
}

export async function discoverDomainPages(
  rootUrl: string,
  opts: { maxPages: number; maxDepth: number },
): Promise<DiscoveryResult> {
  const maxPages = Math.max(1, Math.min(opts.maxPages || 5, 200));
  const root = safeUrl(rootUrl);
  if (!root) {
    return { rootUrl, rootHost: '', homepageScrape: null, pages: [], robotsBlocksAi: false };
  }
  root.hash = '';
  const rootHost = root.host.toLowerCase();
  const homepageUrl = `${root.protocol}//${rootHost}/`;

  // 1. Scrape the homepage (gives sitemap + internal anchors + robots/aiCrawlerAccess).
  let homepageScrape: ScrapeResult | null = null;
  try {
    homepageScrape = await scrapeWebsite(homepageUrl);
  } catch {
    homepageScrape = null;
  }

  const robotsBlocksAi = (() => {
    const access = homepageScrape?.data?.aiCrawlerAccess;
    if (!access || Object.keys(access).length === 0) return false;
    return Object.values(access).some((allowed) => allowed === false);
  })();

  // 2. Build candidate set: homepage first, then sitemap URLs, then internal anchors.
  const seen = new Set<string>();
  const pages: DiscoveredPage[] = [];

  const homepageKey = normalizeForDedupe(new URL(homepageUrl));
  seen.add(homepageKey);
  pages.push({ url: homepageUrl, depth: 0, isHomepage: true });

  const addCandidate = (rawUrl: string, depth: number): void => {
    if (pages.length >= maxPages) return;
    const u = safeUrl(rawUrl, homepageUrl);
    if (!u) return;
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
    if (u.host.toLowerCase() !== rootHost) return; // same-host only
    if (!isCandidatePath(u)) return;
    const key = normalizeForDedupe(u);
    if (seen.has(key)) return;
    seen.add(key);
    pages.push({ url: `${u.protocol}//${u.host.toLowerCase()}${u.pathname}${u.search}`, depth, isHomepage: false });
  };

  // Sitemap URLs (depth 1) , the most authoritative page list.
  const sitemapUrls = homepageScrape?.data?.sitemap?.sitemapUrls ?? [];
  for (const su of sitemapUrls) {
    if (pages.length >= maxPages) break;
    addCandidate(su, 1);
  }

  // Internal nav/content anchors (depth 1) , fills in when sitemap is thin.
  if (opts.maxDepth >= 1) {
    const anchors = homepageScrape?.data?.links?.internalAnchors ?? [];
    // Prioritize nav/header/footer links (structural) before in-content links.
    const ordered = [...anchors].sort((a, b) => {
      const rank = (c?: string) => (c === 'nav' || c === 'header' ? 0 : c === 'footer' ? 1 : 2);
      return rank(a.context) - rank(b.context);
    });
    for (const a of ordered) {
      if (pages.length >= maxPages) break;
      addCandidate(a.href, 1);
    }
  }

  return { rootUrl: homepageUrl, rootHost, homepageScrape, pages: pages.slice(0, maxPages), robotsBlocksAi };
}
