import { isSafeExternalUrl } from "../../middleware/securityMiddleware.js";
import type { PageHealthSnapshot } from '@aivis/shared-types';

const CRAWLER_UA = "AiVIS Cite Ledger-SiteCrawler/1.0 (+https://aivis.biz/bot)";
const FETCH_TIMEOUT_MS = 12_000;
const MAX_OUTLINKS = 500;

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractMeta(html: string, name: string): string | null {
  const nameEsc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const r1 = new RegExp(`<meta[^>]+name=["']${nameEsc}["'][^>]+content=["']([^"']*?)["']`, "i");
  const r2 = new RegExp(`<meta[^>]+content=["']([^"']*?)["'][^>]+name=["']${nameEsc}["']`, "i");
  return html.match(r1)?.[1]?.trim() ?? html.match(r2)?.[1]?.trim() ?? null;
}

function extractLinkRel(html: string, rel: string): string | null {
  const relEsc = rel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const r1 = new RegExp(`<link[^>]+rel=["']${relEsc}["'][^>]+href=["']([^"']*?)["']`, "i");
  const r2 = new RegExp(`<link[^>]+href=["']([^"']*?)["'][^>]+rel=["']${relEsc}["']`, "i");
  return html.match(r1)?.[1]?.trim() ?? html.match(r2)?.[1]?.trim() ?? null;
}

function extractH1(html: string): string | null {
  const raw = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] ?? null;
  if (!raw) return null;
  const text = raw.replace(/<[^>]+>/g, "").trim();
  return text || null;
}

export async function extractPageHealth(url: string, rootUrl: string): Promise<PageHealthSnapshot> {
  if (!isSafeExternalUrl(url)) {
    return emptySnapshot(0);
  }

  const origin = (() => {
    try {
      return new URL(rootUrl).origin;
    } catch {
      return "";
    }
  })();

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  const start = Date.now();

  let html = "";
  let statusCode = 0;
  let redirectTarget: string | null = null;

  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": CRAWLER_UA },
      redirect: "follow",
    });

    statusCode = res.status;

    // Detect redirect: response URL differs from requested URL
    if (res.url && res.url !== url) {
      redirectTarget = res.url;
    }

    const ct = res.headers.get("content-type") ?? "";
    if (ct.includes("text/html") && res.status < 400) {
      // cap read at 2MB to avoid memory blowout on huge pages
      const buf = await res.arrayBuffer();
      html = new TextDecoder("utf-8", { fatal: false }).decode(buf.slice(0, 2_097_152));
    }
  } catch {
    // network/timeout → statusCode stays 0
  } finally {
    clearTimeout(timer);
  }

  const responseTimeMs = Date.now() - start;

  if (!html) {
    return {
      ...emptySnapshot(statusCode),
      response_time_ms: responseTimeMs,
      redirect_target: redirectTarget,
    };
  }

  const title = html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() ?? null;
  const metaDescription = extractMeta(html, "description");
  const metaRobots = extractMeta(html, "robots");
  const h1 = extractH1(html);
  const h2Count = (html.match(/<h2[^>]*>/gi) ?? []).length;
  const canonical = extractLinkRel(html, "canonical");

  const wordCount = Math.min(stripHtml(html).split(/\s+/).length, 32_767);
  const noindex = /noindex/i.test(metaRobots ?? "");
  const isIndexable = statusCode === 200 && !noindex;

  // Harvest internal outlinks
  const outlinks: string[] = [];
  if (origin) {
    for (const m of html.matchAll(/href=["']([^"'#]+)["']/gi)) {
      if (outlinks.length >= MAX_OUTLINKS) break;
      try {
        const resolved = new URL(m[1], url);
        if (resolved.origin !== origin) continue;
        if (/\.(css|js|png|jpe?g|gif|svg|webp|ico|woff2?|ttf|eot|pdf|zip|gz)(\?|$)/i.test(resolved.pathname)) continue;
        resolved.hash = "";
        resolved.search = "";
        outlinks.push(resolved.href);
      } catch {
        // ignore malformed hrefs
      }
    }
  }

  return {
    http_status_code: statusCode,
    response_time_ms: responseTimeMs,
    redirect_target: redirectTarget,
    page_title: title,
    meta_description: metaDescription,
    meta_robots: metaRobots,
    h1,
    h2_count: h2Count,
    word_count: wordCount,
    canonical_url: canonical,
    is_indexable: isIndexable,
    outlinks: [...new Set(outlinks)],
  };
}

function emptySnapshot(statusCode: number): PageHealthSnapshot {
  return {
    http_status_code: statusCode,
    response_time_ms: 0,
    redirect_target: null,
    page_title: null,
    meta_description: null,
    meta_robots: null,
    h1: null,
    h2_count: 0,
    word_count: 0,
    canonical_url: null,
    is_indexable: false,
    outlinks: [],
  };
}
