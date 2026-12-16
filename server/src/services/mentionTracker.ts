// server/src/services/mentionTracker.ts
// Brand mention tracker - scans public sources for brand/domain mentions.

import { getPool } from './postgresql.js';
import { textMentionsBrand } from './searchDisambiguation.js';
import { buildBrandMentionOperatorQueries } from './searchOperatorIntelligence.js';
import { scrapeSearchRaw } from './webSearch.js';

export interface MentionRow {
  source: string;
  search_identifier?: string;
  url: string;
  title: string;
  snippet: string;
  detected_at: string;
  sentiment?: 'positive' | 'negative' | 'neutral';
  authority_weight?: number;
  relevance_score?: number;
  relevance_reasons?: string[];
}

/** A source that could not be searched during a scan, with wording safe to show users. */
export interface MentionSourceFailure {
  source: string;
  message: string;
}

export interface MentionScanResult {
  brand: string;
  domain: string;
  sources_checked: string[];
  /** Sources that could not be searched. Their absence from results means "not searched", not "no mentions". */
  sources_failed: MentionSourceFailure[];
  mentions: MentionRow[];
  entity_aliases: string[];
  scanned_at: string;
}

/**
 * Source isolation and corpus segmentation controls for dork-based mention scans.
 * Maps to Google/Bing/DDG advanced search operator syntax:
 * - includeOnlySite  → site:domain.com   (restrict corpus to one domain)
 * - excludeSites     → -site:domain.com  (competitor suppression / self-exclusion override)
 * - exactPhrase      → "exact phrase"    (citation discovery, overrides brand name match)
 * - additionalTerms  → OR-joined aliases  (alias expansion / corpus segmentation)
 */
export interface MentionOperatorConfig {
  /** Restrict dork queries to this domain only (site: operator). */
  includeOnlySite?: string;
  /** Exclude these domains from dork results (-site: operator). Applied in addition to own domain. */
  excludeSites?: string[];
  /** Override the exact-match phrase used in dork queries. Defaults to the brand name. */
  exactPhrase?: string;
  /** Additional OR-joined terms appended to the dork query for alias expansion. */
  additionalTerms?: string[];
  /** Add disambiguation terms that must be near the brand. */
  requiredIndustryTerms?: string[];
  /** Exclude noisy contexts when the brand collides with common words. */
  disambiguationExcludeTerms?: string[];
  /** Optional recency filter for engines that support after:YYYY-MM-DD. */
  afterDate?: string;
}

import httpFetch from '../lib/httpClient.js';
import { RedditSearchError, searchRedditPosts } from './redditSearchClient.js';

const SOURCE_AUTHORITY_WEIGHT: Record<string, number> = {
  wikipedia: 1.0,
  reddit: 0.85,
  hackernews: 0.8,
  stackoverflow: 0.8,
  github: 0.75,
  github_discussions: 0.72,
  google_news: 0.7,
  producthunt: 0.65,
  quora: 0.6,
  devto: 0.55,
  medium: 0.5,
  youtube: 0.5,
  lobsters: 0.45,
  bluesky: 0.35,
  twitter: 0.3,
  mastodon: 0.25,
  lemmy: 0.2,
  web_dork: 0.12,
  bing_dork: 0.12,
  // Expanded 2026 authority surfaces
  alternativeto: 0.75,
  saashub: 0.70,
  peerpush: 0.65,
  stackshare: 0.70,
  g2: 0.85,
  capterra: 0.75,
  trustradius: 0.75,
  getapp: 0.70,
  sourceforge: 0.60,
  linkedin_company: 0.80,
  crunchbase: 0.85,
  wellfound: 0.65,
  yc_directory: 0.90,
  dealroom: 0.80,
  pitchbook: 0.80,
  coderlegion: 0.45,
  hashnode: 0.55,
  npm: 0.80,
  pypi: 0.80,
  dockerhub: 0.75,
  huggingface: 0.85,
  kaggle: 0.70,
  indiehackers: 0.50,
  builderbook: 0.40,
  devhunt: 0.45,
  betalist: 0.50,
  launchingnext: 0.45,
};

const DEFAULT_SOURCE_AUTHORITY_WEIGHT = 0.2;

const SOURCE_SEARCH_IDENTIFIER: Record<string, string> = {
  reddit: 'reddit_api',
  hackernews: 'hn_api',
  mastodon: 'mastodon_api',
  web_dork: 'web_search',
  bing_dork: 'bing_web',
  google_news: 'google_news_rss',
  github: 'github_search',
  quora: 'bing_web',
  producthunt: 'producthunt_web',
  stackoverflow: 'bing_web',
  wikipedia: 'wikipedia_api',
  devto: 'devto_api',
  medium: 'bing_web',
  youtube: 'bing_web',
  lobsters: 'lobsters_web',
  bluesky: 'bluesky_api',
  twitter: 'bing_web',
  lemmy: 'lemmy_api',
  github_discussions: 'github_search',
  // identifiers for expanded sources
  alternativeto: 'bing_web',
  saashub: 'bing_web',
  peerpush: 'bing_web',
  stackshare: 'bing_web',
  g2: 'bing_web',
  capterra: 'bing_web',
  trustradius: 'bing_web',
  getapp: 'bing_web',
  sourceforge: 'bing_web',
  linkedin_company: 'bing_web',
  crunchbase: 'bing_web',
  wellfound: 'bing_web',
  yc_directory: 'bing_web',
  dealroom: 'bing_web',
  pitchbook: 'bing_web',
  coderlegion: 'bing_web',
  hashnode: 'bing_web',
  npm: 'bing_web',
  pypi: 'bing_web',
  dockerhub: 'bing_web',
  huggingface: 'bing_web',
  kaggle: 'bing_web',
  indiehackers: 'bing_web',
  builderbook: 'bing_web',
  devhunt: 'bing_web',
  betalist: 'bing_web',
  launchingnext: 'bing_web',
};

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const FETCH_TIMEOUT = 12_000;

async function fetchWithTimeout(url: string, timeoutMs = FETCH_TIMEOUT): Promise<Awaited<ReturnType<typeof httpFetch>> | null> {
  try {
    const res = await httpFetch(url, {
      headers: {
        'User-Agent': UA,
        'Accept': 'text/html,application/json,application/xml,text/xml,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      timeoutMs,
      attempts: 3,
    });
    return res;
  } catch {
    return null;
  }
}

function truncate(text: string, max: number): string {
  if (!text) return '';
  if (text.length <= max) return text;
  return text.slice(0, max - 1) + '…';
}

function stripHtml(input: string): string {
  return input
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}


function parseMetaDescription(html: string): string {
  const match = html.match(/<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]*content=["']([^"']+)["'][^>]*>/i)
    || html.match(/<meta[^>]*content=["']([^"']+)["'][^>]*(?:name|property)=["'](?:description|og:description)["'][^>]*>/i);
  return truncate(stripHtml(match?.[1] || ''), 220);
}

function parseSchemaEntityName(html: string): string {
  const scripts = html.match(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const block of scripts.slice(0, 8)) {
    const jsonMatch = block.match(/<script[^>]*>([\s\S]*?)<\/script>/i);
    const raw = (jsonMatch?.[1] || '').trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw);
      const candidates = Array.isArray(parsed) ? parsed : [parsed];
      for (const node of candidates) {
        const name = typeof node?.name === 'string' ? node.name : typeof node?.headline === 'string' ? node.headline : '';
        if (name && name.length >= 3) return truncate(stripHtml(name), 140);
      }
    } catch {
      continue;
    }
  }
  return '';
}

async function enrichMentionContext(row: MentionRow): Promise<MentionRow> {
  const res = await fetchWithTimeout(row.url, 9000);
  if (!res?.ok) return row;
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/html')) return row;
  const html = await res.text();
  const metaDescription = parseMetaDescription(html);
  const schemaEntityName = parseSchemaEntityName(html);
  if (!metaDescription && !schemaEntityName) return row;

  const context = [
    metaDescription ? `meta:${metaDescription}` : '',
    schemaEntityName ? `schema_name:${schemaEntityName}` : '',
  ].filter(Boolean).join(' | ');

  return {
    ...row,
    snippet: truncate(`${row.snippet ? `${row.snippet} | ` : ''}${context}`, 300),
  };
}

function normalizeForMatch(value: string): string {
  return value
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/[^a-z0-9\s.-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function toDomainRoot(domain: string): string {
  const normalized = normalizeForMatch(domain).split('/')[0];
  const parts = normalized.split('.').filter(Boolean);
  if (parts.length >= 2) {
    return parts[parts.length - 2];
  }
  return parts[0] || '';
}

function buildEntityAliases(brand: string, domain: string): string[] {
  const cleanBrand = normalizeForMatch(brand);
  const compactBrand = cleanBrand.replace(/[\s.-]+/g, '');
  const dashedBrand = cleanBrand.replace(/\s+/g, '-');
  const domainRoot = toDomainRoot(domain);

  const aliases = new Set<string>([
    cleanBrand,
    compactBrand,
    dashedBrand,
    domainRoot,
  ]);

  if (domainRoot) {
    aliases.add(domainRoot.replace(/-/g, ' '));
    aliases.add(domainRoot.replace(/_/g, ' '));
  }

  for (const token of cleanBrand.split(/\s+/)) {
    if (token.length >= 4) aliases.add(token);
  }

  return Array.from(aliases)
    .map((a) => a.trim())
    .filter((a) => a.length >= 3)
    .slice(0, 16);
}

function semanticTokenOverlapScore(text: string, aliases: string[]): number {
  const normalized = normalizeForMatch(text);
  if (!normalized) return 0;
  const textTokens = new Set(normalized.split(/\s+/).filter((t) => t.length >= 3));
  if (textTokens.size === 0) return 0;

  const aliasTokens = new Set<string>();
  for (const alias of aliases) {
    for (const token of normalizeForMatch(alias).split(/\s+/)) {
      if (token.length >= 3) aliasTokens.add(token);
    }
  }

  if (aliasTokens.size === 0) return 0;

  let overlap = 0;
  for (const token of aliasTokens) {
    if (textTokens.has(token)) overlap++;
  }

  return overlap / aliasTokens.size;
}

function matchAliasesInText(text: string, aliases: string[]): string[] {
  const hits: string[] = [];
  const normalizedText = normalizeForMatch(text);
  for (const alias of aliases) {
    const normalizedAlias = normalizeForMatch(alias);
    if (!normalizedAlias) continue;
    if (textMentionsBrand(normalizedText, normalizedAlias) || normalizedText.includes(normalizedAlias)) {
      hits.push(alias);
    }
  }
  return hits.slice(0, 6);
}

function scoreMentionRelevance(row: MentionRow, brand: string, domain: string, aliases: string[]): {
  relevant: boolean;
  score: number;
  reasons: string[];
  authorityWeight: number;
} {
  const authorityWeight = SOURCE_AUTHORITY_WEIGHT[row.source] ?? DEFAULT_SOURCE_AUTHORITY_WEIGHT;
  const compositeText = `${row.title || ''} ${row.snippet || ''} ${row.url || ''}`;
  const reasons: string[] = [];
  let score = 0;

  const normalizedDomain = normalizeForMatch(domain);
  const normalizedUrl = normalizeForMatch(row.url || '');
  const normalizedBrand = normalizeForMatch(brand);

  if (normalizedDomain && normalizedUrl.includes(normalizedDomain)) {
    score += 0.8;
    reasons.push('owned-domain');
  }

  if (normalizedBrand && textMentionsBrand(compositeText, normalizedBrand)) {
    score += 0.5;
    reasons.push('brand-hit');
  }

  const aliasHits = matchAliasesInText(compositeText, aliases);
  if (aliasHits.length > 0) {
    score += Math.min(0.5, aliasHits.length * 0.15);
    reasons.push(`alias-hit:${aliasHits.join('|')}`);
  }

  const semanticOverlap = semanticTokenOverlapScore(compositeText, aliases);
  if (semanticOverlap >= 0.2) {
    score += Math.min(0.35, semanticOverlap * 0.5);
    reasons.push(`semantic-overlap:${semanticOverlap.toFixed(2)}`);
  }

  score += authorityWeight * 0.25;
  reasons.push(`authority:${authorityWeight.toFixed(2)}`);

  const threshold = authorityWeight >= 0.7 ? 0.45 : 0.6;
  return {
    relevant: score >= threshold,
    score: Number(score.toFixed(4)),
    reasons,
    authorityWeight,
  };
}

// ── Source: Reddit (OAuth API via redditSearchClient) ───────────────────────

/**
 * Throws RedditSearchError when Reddit could not be searched, so the scan can
 * report the source as failed instead of "searched, nothing found".
 */
async function scanReddit(brand: string): Promise<MentionRow[]> {
  const posts = await searchRedditPosts(brand, { sort: 'new', time: 'all', limit: 25 });
  const rows: MentionRow[] = [];
  for (const d of posts) {
    if (!d.title) continue;
    rows.push({
      source: 'reddit',
      url: `https://www.reddit.com${d.permalink}`,
      title: d.title,
      snippet: truncate(d.selftext.replace(/\s+/g, ' ') || (d.subreddit ? `r/${d.subreddit}` : ''), 300),
      detected_at: d.created_utc ? new Date(d.created_utc * 1000).toISOString() : new Date().toISOString(),
    });
  }
  return rows;
}

// ── Source: Hacker News Algolia ─────────────────────────────────────────────

async function scanHackerNews(brand: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  const url = `https://hn.algolia.com/api/v1/search_by_date?query=${encodeURIComponent(brand)}&tags=(story,show_hn,ask_hn,comment)&hitsPerPage=25`;
  const res = await fetchWithTimeout(url);
  if (!res?.ok) return rows;
  try {
    const data = await res.json() as any;
    for (const hit of data?.hits || []) {
      const title = hit.title || hit.story_title || '';
      const snippet = hit.comment_text
        ? truncate(stripHtml(hit.comment_text), 300)
        : [hit.points != null ? `${hit.points} pts` : '', hit.num_comments != null ? `${hit.num_comments} comments` : ''].filter(Boolean).join(', ');
      rows.push({
        source: 'hackernews',
        url: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
        title: title || 'HN Comment',
        snippet,
        detected_at: hit.created_at || new Date().toISOString(),
      });
    }
  } catch { /* skip */ }
  return rows;
}

// ── Source: Mastodon public API ─────────────────────────────────────────────

async function scanMastodon(brand: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  const url = `https://mastodon.social/api/v2/search?q=${encodeURIComponent(brand)}&type=statuses&limit=20`;
  const res = await fetchWithTimeout(url);
  if (!res?.ok) return rows;
  try {
    const data = await res.json() as any;
    for (const status of data?.statuses || []) {
      const content = stripHtml(status.content || '');
      if (!content) continue;
      rows.push({
        source: 'mastodon',
        url: status.url || status.uri || '',
        title: `@${status.account?.acct || 'unknown'}`,
        snippet: truncate(content, 300),
        detected_at: status.created_at || new Date().toISOString(),
      });
    }
  } catch { /* skip */ }
  return rows;
}

// ── Source: Web search dork (You.com → Geekflare → Bing) ────────────────────

async function scanDuckDuckGoDork(brand: string, domain: string, operatorConfig?: MentionOperatorConfig): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  const queries = buildDorkQueries(brand, domain, operatorConfig);
  const seen = new Set<string>();
  for (const query of queries.slice(0, 8)) {
    if (rows.length >= 25) break;
    try {
      const results = await scrapeSearchRaw(query, 15);
      for (const r of results) {
        if (!r.href || r.href.includes(domain) || seen.has(r.href)) continue;
        seen.add(r.href);
        rows.push({
          source: 'web_dork',
          url: r.href,
          title: truncate(r.title, 200),
          snippet: truncate(r.snippet, 300),
          detected_at: new Date().toISOString(),
        });
        if (rows.length >= 25) break;
      }
    } catch { /* skip */ }
  }
  return rows;
}

// ── Source: Bing HTML dork ──────────────────────────────────────────────────

async function scanBingDork(brand: string, domain: string, operatorConfig?: MentionOperatorConfig): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  const queries = buildDorkQueries(brand, domain, operatorConfig);
  const seen = new Set<string>();
  for (const query of queries.slice(0, 8)) {
    if (rows.length >= 25) break;
    const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&count=20`;
    const res = await fetchWithTimeout(url);
    if (!res?.ok) continue;
    try {
      const html = await res.text();
      const blockRegex = /<li\s+class="b_algo"[^>]*>([\s\S]*?)<\/li>/gi;
      let block: RegExpExecArray | null;
      while ((block = blockRegex.exec(html)) !== null && rows.length < 25) {
        const inner = block[1];
        const linkMatch = inner.match(/<a[^>]*href="(https?:\/\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
        const snippetMatch = inner.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
        if (!linkMatch) continue;
        const href = linkMatch[1];
        if (href.includes(domain) || seen.has(href)) continue;
        seen.add(href);
        rows.push({
          source: 'bing_dork',
          url: href,
          title: truncate(stripHtml(linkMatch[2]), 200),
          snippet: truncate(stripHtml(snippetMatch?.[1] || ''), 300),
          detected_at: new Date().toISOString(),
        });
      }
    } catch { /* skip */ }
  }
  return rows;
}

// ── Source: Google News RSS ─────────────────────────────────────────────────

async function scanGoogleNewsRss(brand: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  const strictQuery = `("${brand}") OR ("${brand}.biz") OR ("${brand.toLowerCase()}.biz") -Landmanis -Latvia -Ministry -Transport`
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(strictQuery)}&hl=en-US&gl=US&ceid=US:en`;
  const res = await fetchWithTimeout(url);
  if (!res?.ok) return rows;
  try {
    const xml = await res.text();
    const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
    let item: RegExpExecArray | null;
    while ((item = itemRegex.exec(xml)) !== null && rows.length < 20) {
      const block = item[1];
      const titleMatch = block.match(/<title>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/title>/i);
      const linkMatch = block.match(/<link>([\s\S]*?)<\/link>/i);
      const pubDateMatch = block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i);
      const title = stripHtml(titleMatch?.[1] || '');
      const href = linkMatch?.[1]?.trim() || '';
      if (!title || !href) continue;
      rows.push({
        source: 'google_news',
        url: href,
        title: truncate(title, 200),
        snippet: '',
        detected_at: pubDateMatch?.[1] ? new Date(pubDateMatch[1].trim()).toISOString() : new Date().toISOString(),
      });
    }
  } catch { /* skip */ }
  return rows;
}

// ── Source: GitHub search ───────────────────────────────────────────────────

async function scanGitHub(brand: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  // Search repositories, issues, and discussions
  const url = `https://api.github.com/search/repositories?q=${encodeURIComponent(brand)}&per_page=10&sort=updated&order=desc`;
  try {
    const res = await httpFetch(url, {
      headers: { 'User-Agent': 'AiVIS Cite Ledger-MentionTracker/1.0', Accept: 'application/vnd.github+json' },
      timeoutMs: FETCH_TIMEOUT,
      attempts: 3,
    });
    if (!res.ok) return rows;
    const data = await res.json() as any;
    for (const repo of data?.items || []) {
      rows.push({
        source: 'github',
        url: repo.html_url,
        title: repo.full_name,
        snippet: truncate(repo.description || '', 300),
        detected_at: repo.updated_at || new Date().toISOString(),
      });
    }
  } catch { /* skip */ }
  return rows;
}

// ── Source: Quora via Bing site dork ────────────────────────────────────────

async function scanQuora(brand: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  const query = `site:quora.com "${brand}"`;
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&count=10`;
  const res = await fetchWithTimeout(url);
  if (!res?.ok) return rows;
  try {
    const html = await res.text();
    const blockRegex = /<li\s+class="b_algo"[^>]*>([\s\S]*?)<\/li>/gi;
    let block: RegExpExecArray | null;
    while ((block = blockRegex.exec(html)) !== null && rows.length < 10) {
      const inner = block[1];
      const linkMatch = inner.match(/<a[^>]*href="(https?:\/\/[^"]*quora\.com[^"]*)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!linkMatch) continue;
      const snippetMatch = inner.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
      rows.push({
        source: 'quora',
        url: linkMatch[1],
        title: truncate(stripHtml(linkMatch[2]), 200),
        snippet: truncate(stripHtml(snippetMatch?.[1] || ''), 300),
        detected_at: new Date().toISOString(),
      });
    }
  } catch { /* skip */ }
  return rows;
}

// ── Source: Product Hunt search ─────────────────────────────────────────────

async function scanProductHunt(brand: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  const url = `https://www.producthunt.com/search?q=${encodeURIComponent(brand)}`;
  const res = await fetchWithTimeout(url);
  if (!res?.ok) return rows;
  try {
    const html = await res.text();
    const linkRegex = /<a[^>]*href="(\/posts\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    let match: RegExpExecArray | null;
    while ((match = linkRegex.exec(html)) !== null && rows.length < 10) {
      const title = stripHtml(match[2]);
      if (!title || title.length < 3) continue;
      rows.push({
        source: 'producthunt',
        url: `https://www.producthunt.com${match[1]}`,
        title: truncate(title, 200),
        snippet: '',
        detected_at: new Date().toISOString(),
      });
    }
  } catch { /* skip */ }
  return rows;
}

// ── Source: Stack Overflow via Bing site dork ────────────────────────────────

async function scanStackOverflow(brand: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  const query = `site:stackoverflow.com "${brand}"`;
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&count=10`;
  const res = await fetchWithTimeout(url);
  if (!res?.ok) return rows;
  try {
    const html = await res.text();
    const blockRegex = /<li\s+class="b_algo"[^>]*>([\s\S]*?)<\/li>/gi;
    let block: RegExpExecArray | null;
    while ((block = blockRegex.exec(html)) !== null && rows.length < 10) {
      const inner = block[1];
      const linkMatch = inner.match(/<a[^>]*href="(https?:\/\/[^"]*stackoverflow\.com[^"]*)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!linkMatch) continue;
      const snippetMatch = inner.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
      rows.push({
        source: 'stackoverflow',
        url: linkMatch[1],
        title: truncate(stripHtml(linkMatch[2]), 200),
        snippet: truncate(stripHtml(snippetMatch?.[1] || ''), 300),
        detected_at: new Date().toISOString(),
      });
    }
  } catch { /* skip */ }
  return rows;
}

// ── Source: Wikipedia via MediaWiki API ──────────────────────────────────────

async function scanWikipedia(brand: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(brand)}&srlimit=10&format=json&origin=*`;
  const res = await fetchWithTimeout(url);
  if (!res?.ok) return rows;
  try {
    const data = await res.json() as any;
    for (const item of data?.query?.search || []) {
      rows.push({
        source: 'wikipedia',
        url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`,
        title: item.title,
        snippet: truncate(stripHtml(item.snippet || ''), 300),
        detected_at: item.timestamp || new Date().toISOString(),
      });
    }
  } catch { /* skip */ }
  return rows;
}

// ── Source: Dev.to public API ───────────────────────────────────────────────

async function scanDevTo(brand: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  const url = `https://dev.to/api/articles?per_page=10&tag=${encodeURIComponent(brand.toLowerCase().replace(/\s+/g, ''))}&state=rising`;
  const tagRes = await fetchWithTimeout(url);
  // Also try freeform search via Bing site dork (tag search may be too narrow)
  const dorkUrl = `https://www.bing.com/search?q=${encodeURIComponent(`site:dev.to "${brand}"`)}&count=10`;
  const dorkRes = await fetchWithTimeout(dorkUrl);

  // Merge tag results
  if (tagRes?.ok) {
    try {
      const articles = await tagRes.json() as any[];
      for (const a of articles || []) {
        if (!a?.url) continue;
        rows.push({
          source: 'devto',
          url: a.url,
          title: truncate(a.title || '', 200),
          snippet: truncate(a.description || '', 300),
          detected_at: a.published_at || new Date().toISOString(),
        });
      }
    } catch { /* skip */ }
  }

  // Merge Bing site dork results
  if (dorkRes?.ok) {
    try {
      const html = await dorkRes.text();
      const blockRegex = /<li\s+class="b_algo"[^>]*>([\s\S]*?)<\/li>/gi;
      let block: RegExpExecArray | null;
      const seenUrls = new Set(rows.map(r => r.url));
      while ((block = blockRegex.exec(html)) !== null && rows.length < 15) {
        const inner = block[1];
        const linkMatch = inner.match(/<a[^>]*href="(https?:\/\/[^"]*dev\.to[^"]*)"[^>]*>([\s\S]*?)<\/a>/i);
        if (!linkMatch || seenUrls.has(linkMatch[1])) continue;
        seenUrls.add(linkMatch[1]);
        const snippetMatch = inner.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
        rows.push({
          source: 'devto',
          url: linkMatch[1],
          title: truncate(stripHtml(linkMatch[2]), 200),
          snippet: truncate(stripHtml(snippetMatch?.[1] || ''), 300),
          detected_at: new Date().toISOString(),
        });
      }
    } catch { /* skip */ }
  }

  return rows;
}

// ── Source: Medium via Bing site dork ────────────────────────────────────────

async function scanMedium(brand: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  const query = `site:medium.com "${brand}"`;
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&count=10`;
  const res = await fetchWithTimeout(url);
  if (!res?.ok) return rows;
  try {
    const html = await res.text();
    const blockRegex = /<li\s+class="b_algo"[^>]*>([\s\S]*?)<\/li>/gi;
    let block: RegExpExecArray | null;
    while ((block = blockRegex.exec(html)) !== null && rows.length < 10) {
      const inner = block[1];
      const linkMatch = inner.match(/<a[^>]*href="(https?:\/\/[^"]*medium\.com[^"]*)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!linkMatch) continue;
      const snippetMatch = inner.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
      rows.push({
        source: 'medium',
        url: linkMatch[1],
        title: truncate(stripHtml(linkMatch[2]), 200),
        snippet: truncate(stripHtml(snippetMatch?.[1] || ''), 300),
        detected_at: new Date().toISOString(),
      });
    }
  } catch { /* skip */ }
  return rows;
}

// ── Source: YouTube via Bing site dork ───────────────────────────────────────

async function scanYouTube(brand: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  const query = `site:youtube.com "${brand}"`;
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&count=10`;
  const res = await fetchWithTimeout(url);
  if (!res?.ok) return rows;
  try {
    const html = await res.text();
    const blockRegex = /<li\s+class="b_algo"[^>]*>([\s\S]*?)<\/li>/gi;
    let block: RegExpExecArray | null;
    while ((block = blockRegex.exec(html)) !== null && rows.length < 10) {
      const inner = block[1];
      const linkMatch = inner.match(/<a[^>]*href="(https?:\/\/[^"]*youtube\.com\/watch[^"]*)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!linkMatch) continue;
      const snippetMatch = inner.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
      rows.push({
        source: 'youtube',
        url: linkMatch[1],
        title: truncate(stripHtml(linkMatch[2]), 200),
        snippet: truncate(stripHtml(snippetMatch?.[1] || ''), 300),
        detected_at: new Date().toISOString(),
      });
    }
  } catch { /* skip */ }
  return rows;
}

// ── Source: Lobsters RSS ────────────────────────────────────────────────────

async function scanLobsters(brand: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  const url = `https://lobste.rs/search?q=${encodeURIComponent(brand)}&what=stories&order=newest`;
  const res = await fetchWithTimeout(url);
  if (!res?.ok) return rows;
  try {
    const html = await res.text();
    // Lobsters search results: <span class="link">...<a href="...">title</a>...</span>
    const storyRegex = /<div[^>]*class="story[^"]*"[^>]*>[\s\S]*?<a[^>]*href="(https?:\/\/[^"]+)"[^>]*class="u-url"[^>]*>([\s\S]*?)<\/a>/gi;
    let match: RegExpExecArray | null;
    while ((match = storyRegex.exec(html)) !== null && rows.length < 10) {
      const title = stripHtml(match[2]);
      if (!title || title.length < 3) continue;
      rows.push({
        source: 'lobsters',
        url: match[1],
        title: truncate(title, 200),
        snippet: '',
        detected_at: new Date().toISOString(),
      });
    }
    // Fallback: try simpler link extraction if the structured regex found nothing
    if (rows.length === 0) {
      const fallbackRegex = /<a[^>]*href="(https?:\/\/lobste\.rs\/s\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
      while ((match = fallbackRegex.exec(html)) !== null && rows.length < 10) {
        const title = stripHtml(match[2]);
        if (!title || title.length < 3) continue;
        rows.push({
          source: 'lobsters',
          url: match[1],
          title: truncate(title, 200),
          snippet: '',
          detected_at: new Date().toISOString(),
        });
      }
    }
  } catch { /* skip */ }
  return rows;
}

// ── Source: Bluesky (AT Protocol public search) ─────────────────────────────

async function scanBluesky(brand: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  const url = `https://public.api.bsky.app/xrpc/app.bsky.feed.searchPosts?q=${encodeURIComponent(brand)}&limit=20`;
  const res = await fetchWithTimeout(url);
  if (!res?.ok) return rows;
  try {
    const data = await res.json() as any;
    for (const item of data?.posts || []) {
      const text = item.record?.text || '';
      if (!text) continue;
      const author = item.author?.handle || 'unknown';
      const postUri = item.uri || '';
      // Convert AT URI to web URL: at://did:plc:xxx/app.bsky.feed.post/yyy → https://bsky.app/profile/handle/post/yyy
      let webUrl = '';
      const uriMatch = postUri.match(/at:\/\/[^/]+\/app\.bsky\.feed\.post\/(\w+)/);
      if (uriMatch) {
        webUrl = `https://bsky.app/profile/${author}/post/${uriMatch[1]}`;
      }
      rows.push({
        source: 'bluesky',
        url: webUrl || postUri,
        title: `@${author}`,
        snippet: truncate(text, 300),
        detected_at: item.record?.createdAt || item.indexedAt || new Date().toISOString(),
      });
    }
  } catch { /* skip */ }
  return rows;
}

// ── Source: Twitter/X via Bing site dork ─────────────────────────────────────

async function scanTwitter(brand: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  // Search both x.com and legacy twitter.com
  const query = `("${brand}") (site:x.com OR site:twitter.com)`;
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&count=15`;
  const res = await fetchWithTimeout(url);
  if (!res?.ok) return rows;
  try {
    const html = await res.text();
    const blockRegex = /<li\s+class="b_algo"[^>]*>([\s\S]*?)<\/li>/gi;
    let block: RegExpExecArray | null;
    const seenUrls = new Set<string>();
    while ((block = blockRegex.exec(html)) !== null && rows.length < 15) {
      const inner = block[1];
      const linkMatch = inner.match(/<a[^>]*href="(https?:\/\/[^"]*(?:x\.com|twitter\.com)[^"]*)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!linkMatch) continue;
      const href = linkMatch[1];
      if (seenUrls.has(href)) continue;
      seenUrls.add(href);
      const snippetMatch = inner.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
      rows.push({
        source: 'twitter',
        url: href,
        title: truncate(stripHtml(linkMatch[2]), 200),
        snippet: truncate(stripHtml(snippetMatch?.[1] || ''), 300),
        detected_at: new Date().toISOString(),
      });
    }
  } catch { /* skip */ }
  return rows;
}

// ── Source: Lemmy (federated link aggregator) ─────────────────────────────────

async function scanLemmy(brand: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  // Query a large, stable Lemmy instance (lemmy.world) for post mentions
  const url = `https://lemmy.world/api/v3/search?q=${encodeURIComponent(brand)}&type_=Posts&sort=New&limit=20`;
  const res = await fetchWithTimeout(url);
  if (!res?.ok) return rows;
  try {
    const data = await res.json() as any;
    for (const item of data?.posts || []) {
      const post = item.post;
      if (!post?.name) continue;
      rows.push({
        source: 'lemmy',
        url: post.ap_id || `https://lemmy.world/post/${post.id}`,
        title: post.name,
        snippet: truncate(post.body || post.url || '', 300),
        detected_at: post.published || new Date().toISOString(),
      });
    }
  } catch { /* skip */ }
  return rows;
}

// ── Source: GitHub Discussions search ────────────────────────────────────────

async function scanGitHubDiscussions(brand: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  // GitHub REST search API works without auth for public content (60 req/hr)
  const url = `https://api.github.com/search/issues?q=${encodeURIComponent(`${brand} in:title,body type:discussion`)}&per_page=10&sort=updated&order=desc`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT);
  try {
    const res = await httpFetch(url, {
      headers: {
        'User-Agent': 'AiVIS Cite Ledger-MentionTracker/1.0',
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      timeoutMs: FETCH_TIMEOUT,
      attempts: 3,
    });
    if (!res.ok) return rows;
    const data = await res.json() as any;
    for (const item of data?.items || []) {
      if (!item?.html_url) continue;
      rows.push({
        source: 'github_discussions',
        url: item.html_url,
        title: truncate(item.title || '', 200),
        snippet: truncate(item.body ? item.body.slice(0, 300) : '', 300),
        detected_at: item.updated_at || item.created_at || new Date().toISOString(),
      });
    }
  } catch { /* skip */ }
  finally { clearTimeout(timer); }
  return rows;
}

// ── Main tracker ────────────────────────────────────────────────────────────

// Operator config is threaded from trackBrandMentions into dork sources at call time.
// Non-dork sources do not use operator config.
const ALL_SOURCES = [
  { name: 'reddit', fn: (b: string, _d: string, _op?: MentionOperatorConfig) => scanReddit(b) },
  { name: 'hackernews', fn: (b: string, _d: string, _op?: MentionOperatorConfig) => scanHackerNews(b) },
  { name: 'mastodon', fn: (b: string, _d: string, _op?: MentionOperatorConfig) => scanMastodon(b) },
  { name: 'web_dork', fn: (b: string, d: string, op?: MentionOperatorConfig) => scanDuckDuckGoDork(b, d, op) },
  { name: 'bing_dork', fn: (b: string, d: string, op?: MentionOperatorConfig) => scanBingDork(b, d, op) },
  { name: 'google_news', fn: (b: string, _d: string) => scanGoogleNewsRss(b) },
  { name: 'github', fn: (b: string, _d: string, _op?: MentionOperatorConfig) => scanGitHub(b) },
  { name: 'quora', fn: (b: string, _d: string, _op?: MentionOperatorConfig) => scanQuora(b) },
  { name: 'producthunt', fn: (b: string, _d: string, _op?: MentionOperatorConfig) => scanProductHunt(b) },
  { name: 'stackoverflow', fn: (b: string, _d: string, _op?: MentionOperatorConfig) => scanStackOverflow(b) },
  { name: 'wikipedia', fn: (b: string, _d: string, _op?: MentionOperatorConfig) => scanWikipedia(b) },
  { name: 'devto', fn: (b: string, _d: string, _op?: MentionOperatorConfig) => scanDevTo(b) },
  { name: 'medium', fn: (b: string, _d: string, _op?: MentionOperatorConfig) => scanMedium(b) },
  { name: 'youtube', fn: (b: string, _d: string, _op?: MentionOperatorConfig) => scanYouTube(b) },
  { name: 'lobsters', fn: (b: string, _d: string, _op?: MentionOperatorConfig) => scanLobsters(b) },
  { name: 'bluesky', fn: (b: string, _d: string, _op?: MentionOperatorConfig) => scanBluesky(b) },
  { name: 'twitter', fn: (b: string, _d: string, _op?: MentionOperatorConfig) => scanTwitter(b) },
  { name: 'lemmy', fn: (b: string, _d: string, _op?: MentionOperatorConfig) => scanLemmy(b) },
  { name: 'github_discussions', fn: (b: string, _d: string, _op?: MentionOperatorConfig) => scanGitHubDiscussions(b) },
  // Expanded sources (scanned via site dork/fallback scrapers)
  { name: 'alternativeto', fn: (b: string) => scanDorkFallback(b, 'alternativeto.org') },
  { name: 'saashub', fn: (b: string) => scanDorkFallback(b, 'saashub.com') },
  { name: 'peerpush', fn: (b: string) => scanDorkFallback(b, 'peerpush.com') },
  { name: 'stackshare', fn: (b: string) => scanDorkFallback(b, 'stackshare.io') },
  { name: 'g2', fn: (b: string) => scanDorkFallback(b, 'g2.com') },
  { name: 'capterra', fn: (b: string) => scanDorkFallback(b, 'capterra.com') },
  { name: 'trustradius', fn: (b: string) => scanDorkFallback(b, 'trustradius.com') },
  { name: 'getapp', fn: (b: string) => scanDorkFallback(b, 'getapp.com') },
  { name: 'sourceforge', fn: (b: string) => scanDorkFallback(b, 'sourceforge.net') },
  { name: 'linkedin_company', fn: (b: string) => scanDorkFallback(b, 'linkedin.com/company') },
  { name: 'crunchbase', fn: (b: string) => scanDorkFallback(b, 'crunchbase.com') },
  { name: 'wellfound', fn: (b: string) => scanDorkFallback(b, 'wellfound.com') },
  { name: 'yc_directory', fn: (b: string) => scanDorkFallback(b, 'ycombinator.com/companies') },
  { name: 'dealroom', fn: (b: string) => scanDorkFallback(b, 'dealroom.co') },
  { name: 'pitchbook', fn: (b: string) => scanDorkFallback(b, 'pitchbook.com') },
  { name: 'coderlegion', fn: (b: string) => scanDorkFallback(b, 'coderlegion.com') },
  { name: 'hashnode', fn: (b: string) => scanDorkFallback(b, 'hashnode.com') },
  { name: 'npm', fn: (b: string) => scanDorkFallback(b, 'npmjs.com') },
  { name: 'pypi', fn: (b: string) => scanDorkFallback(b, 'pypi.org') },
  { name: 'dockerhub', fn: (b: string) => scanDorkFallback(b, 'hub.docker.com') },
  { name: 'huggingface', fn: (b: string) => scanDorkFallback(b, 'huggingface.co') },
  { name: 'kaggle', fn: (b: string) => scanDorkFallback(b, 'kaggle.com') },
  { name: 'indiehackers', fn: (b: string) => scanDorkFallback(b, 'indiehackers.com') },
  { name: 'builderbook', fn: (b: string) => scanDorkFallback(b, 'builderbook.org') },
  { name: 'devhunt', fn: (b: string) => scanDorkFallback(b, 'devhunt.org') },
  { name: 'betalist', fn: (b: string) => scanDorkFallback(b, 'betalist.com') },
  { name: 'launchingnext', fn: (b: string) => scanDorkFallback(b, 'launchingnext.com') },
] as const;

export type MentionSource = typeof ALL_SOURCES[number]['name'];

// Lightweight fallback scanner that uses Bing site dork to find pages on a host.
async function scanDorkFallback(brand: string, host: string): Promise<MentionRow[]> {
  const rows: MentionRow[] = [];
  const query = `site:${host} "${brand}"`;
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&count=12`;
  const res = await fetchWithTimeout(url);
  if (!res?.ok) return rows;
  try {
    const html = await res.text();
    const blockRegex = /<li\s+class="b_algo"[^>]*>([\s\S]*?)<\/li>/gi;
    let block: RegExpExecArray | null;
    const seen = new Set<string>();
    while ((block = blockRegex.exec(html)) !== null && rows.length < 12) {
      const inner = block[1];
      const linkMatch = inner.match(/<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!linkMatch) continue;
      const href = linkMatch[1];
      if (seen.has(href)) continue;
      seen.add(href);
      const snippetMatch = inner.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
      rows.push({
        source: host.replace(/https?:\/\//, '').replace(/[^a-z0-9_]+/gi, '_'),
        url: href,
        title: truncate(stripHtml(linkMatch[2]), 200),
        snippet: truncate(stripHtml(snippetMatch?.[1] || ''), 300),
        detected_at: new Date().toISOString(),
      });
    }
  } catch { /* skip */ }
  return rows;
}

/**
 * Check if a mention result is genuinely about the brand.
 * Uses word-boundary matching and compound-word rejection from searchDisambiguation.
 */
function isMentionRelevant(row: MentionRow, brand: string, domain: string, aliases: string[]): {
  relevant: boolean;
  score: number;
  reasons: string[];
  authorityWeight: number;
} {
  return scoreMentionRelevance(row, brand, domain, aliases);
}

/**
 * Build a dork query string with optional operator overrides.
 * Applies source isolation (site:), competitor suppression (-site:),
 * exact-phrase control, and alias expansion (OR terms).
 */
function buildDorkQueries(brand: string, domain: string, op?: MentionOperatorConfig): string[] {
  const queryPack = buildBrandMentionOperatorQueries({
    brand,
    domain,
    exactPhrase: op?.exactPhrase,
    additionalTerms: op?.additionalTerms,
    requiredIndustryTerms: op?.requiredIndustryTerms,
    disambiguationExcludeTerms: op?.disambiguationExcludeTerms,
    afterDate: op?.afterDate,
    includeUnlinkedMentions: true,
    includeHandles: true,
    includeContentTypeSlices: true,
    siteFilters: {
      includeOnlySite: op?.includeOnlySite,
      excludeSites: op?.excludeSites,
      ownDomain: domain,
      includeOwnDomain: false,
    },
  });

  if (queryPack.length > 0) return queryPack;
  return [`"${brand}"${domain ? ` -site:${domain}` : ''}`.trim()];
}

function describeSourceFailure(source: string, err: unknown): MentionSourceFailure {
  if (err instanceof RedditSearchError) {
    return {
      source,
      message:
        err.kind === 'rate_limited'
          ? 'Reddit is limiting searches right now, so Reddit mentions are missing from this scan. Try again in a minute.'
          : 'Reddit could not be searched this time, so Reddit mentions are missing from this scan.',
    };
  }
  return { source, message: 'One source could not be searched this time, so some mentions may be missing.' };
}

/**
 * Scan all free public sources for brand mentions.
 * Returns deduplicated results across all sources.
 */
export async function trackBrandMentions(
  brand: string,
  domain: string,
  sources?: MentionSource[],
  operatorConfig?: MentionOperatorConfig,
): Promise<MentionScanResult> {
  const entityAliases = buildEntityAliases(brand, domain);
  const activeSources = sources
    ? ALL_SOURCES.filter((s) => sources.includes(s.name))
    : [...ALL_SOURCES];

  const settled = await Promise.allSettled(
    activeSources.map(async (s) => {
      try {
        const rows = await (s.fn as (b: string, d: string, op?: MentionOperatorConfig) => Promise<MentionRow[]>)(brand, domain, operatorConfig);
        return { source: s.name, rows, failure: null as MentionSourceFailure | null };
      } catch (err) {
        console.warn(`[MentionTracker] source=${s.name} failed:`, (err as Error)?.message || err);
        return { source: s.name, rows: [] as MentionRow[], failure: describeSourceFailure(s.name, err) };
      }
    }),
  );

  const mentions: MentionRow[] = [];
  const seenUrls = new Set<string>();
  const sourcesChecked: string[] = [];

  const sourcesFailed: MentionSourceFailure[] = [];

  for (const result of settled) {
    if (result.status !== 'fulfilled') continue;
    const { source, rows, failure } = result.value;
    if (failure) {
      sourcesFailed.push(failure);
      continue;
    }
    sourcesChecked.push(source);
    for (const row of rows) {
      if (!row.url || seenUrls.has(row.url)) continue;
      const relevance = isMentionRelevant(row, brand, domain, entityAliases);
      if (!relevance.relevant) continue;
      const enriched = await enrichMentionContext(row);
      enriched.search_identifier = SOURCE_SEARCH_IDENTIFIER[source] || source;
      enriched.authority_weight = relevance.authorityWeight;
      enriched.relevance_score = relevance.score;
      enriched.relevance_reasons = relevance.reasons;
      seenUrls.add(enriched.url);
      mentions.push(enriched);
    }
  }

  // Sort by detected_at descending
  mentions.sort((a, b) => new Date(b.detected_at).getTime() - new Date(a.detected_at).getTime());

  return {
    brand,
    domain,
    sources_checked: sourcesChecked,
    sources_failed: sourcesFailed,
    mentions,
    entity_aliases: entityAliases,
    scanned_at: new Date().toISOString(),
  };
}

// ── Sentiment Classification ────────────────────────────────────────────────

const POSITIVE_SIGNALS = [
  'great', 'excellent', 'amazing', 'awesome', 'fantastic', 'love', 'loved', 'best',
  'incredible', 'outstanding', 'perfect', 'brilliant', 'superb', 'wonderful',
  'helpful', 'useful', 'solid', 'impressive', 'highly recommend', 'recommend',
  'worth', 'easy to use', 'powerful', 'innovative', 'fast', 'reliable',
  'featured', 'launched', 'released', 'shipped', 'new feature', 'exciting',
  'congratulations', 'congrats', 'kudos', 'interesting', 'nice', 'cool',
];

const NEGATIVE_SIGNALS = [
  'bad', 'terrible', 'awful', 'horrible', 'worst', 'broken', 'fail', 'failed',
  'failing', 'useless', 'waste', 'disappointing', 'disappointed', 'bug', 'buggy',
  'crash', 'crashed', 'error', 'problem', 'issue', 'issues', 'slow',
  'expensive', 'overpriced', 'scam', 'fraud', 'misleading', 'hate', 'hated',
  'avoid', 'not worth', 'poor', 'mediocre', 'frustrating', 'annoying',
  'broken', 'outage', 'down', 'unreliable', 'warning', 'beware',
];

/**
 * Fast rule-based sentiment classifier. Returns 'positive', 'negative', or 'neutral'.
 * Checks title and snippet text against positive/negative word/phrase lists.
 */
export function classifySentiment(title: string, snippet: string): 'positive' | 'negative' | 'neutral' {
  const text = `${title} ${snippet}`.toLowerCase();
  let posScore = 0;
  let negScore = 0;
  for (const p of POSITIVE_SIGNALS) {
    if (text.includes(p)) posScore++;
  }
  for (const n of NEGATIVE_SIGNALS) {
    if (text.includes(n)) negScore++;
  }
  if (posScore === negScore) return 'neutral';
  return posScore > negScore ? 'positive' : 'negative';
}

/**
 * Store mention scan results in the database.
 * @param workspaceId optional workspace identifier for team-shared scoping
 */
export async function persistMentionScan(
  userId: string,
  brand: string,
  domain: string,
  mentions: MentionRow[],
  workspaceId?: string | null,
): Promise<void> {
  const pool = getPool();
  if (mentions.length === 0) return;

  // Batch insert with ON CONFLICT skip for duplicate source+url per user
  const values: any[] = [];
  const valueTuples: string[] = [];
  let paramIndex = 1;

  for (const m of mentions) {
    const sentiment = classifySentiment(m.title, m.snippet);
    valueTuples.push(`($${paramIndex++}, $${paramIndex++}, $${paramIndex++}, $${paramIndex++}, $${paramIndex++}, $${paramIndex++}, $${paramIndex++}, $${paramIndex++}, $${paramIndex++})`);
    values.push(userId, brand, domain, m.source, m.url, m.title, m.snippet, sentiment, workspaceId ?? null);
  }

  await pool.query(
    `INSERT INTO brand_mentions (user_id, brand, domain, source, url, title, snippet, sentiment, workspace_id)
     VALUES ${valueTuples.join(', ')}
     ON CONFLICT (user_id, source, url) DO UPDATE SET title = EXCLUDED.title, snippet = EXCLUDED.snippet, sentiment = EXCLUDED.sentiment, workspace_id = COALESCE(EXCLUDED.workspace_id, brand_mentions.workspace_id)`,
    values,
  );
}

/**
 * Get stored mention history for a user+brand.
 * If workspaceId is provided, returns all mentions for that workspace (team-shared).
 */
export async function getMentionHistory(
  userId: string,
  brand: string,
  limit = 100,
  offset = 0,
  workspaceId?: string | null,
): Promise<{ mentions: any[]; total: number }> {
  const pool = getPool();

  const [scopeClause, scopeParams] = workspaceId
    ? [`workspace_id = $1 AND LOWER(brand) = LOWER($2)`, [workspaceId, brand]]
    : [`user_id = $1 AND LOWER(brand) = LOWER($2)`, [userId, brand]];

  const countResult = await pool.query(
    `SELECT COUNT(*) FROM brand_mentions WHERE ${scopeClause}`,
    scopeParams,
  );
  const total = parseInt(countResult.rows[0]?.count || '0', 10);

  const result = await pool.query(
    `SELECT id, brand, domain, source, url, title, snippet, detected_at
     FROM brand_mentions
     WHERE ${scopeClause}
     ORDER BY detected_at DESC
     LIMIT $3 OFFSET $4`,
    [...scopeParams, limit, offset],
  );

  return { mentions: result.rows, total };
}

/**
 * Get mention counts grouped by source for a user+brand.
 * If workspaceId is provided, scopes to the workspace.
 */
export async function getMentionSourceBreakdown(
  userId: string,
  brand: string,
  workspaceId?: string | null,
): Promise<Array<{ source: string; count: number; latest: string }>> {
  const pool = getPool();
  const [scopeClause, scopeParams] = workspaceId
    ? [`workspace_id = $1 AND LOWER(brand) = LOWER($2)`, [workspaceId, brand]]
    : [`user_id = $1 AND LOWER(brand) = LOWER($2)`, [userId, brand]];
  const result = await pool.query(
    `SELECT source, COUNT(*) as count, MAX(detected_at) as latest
     FROM brand_mentions
     WHERE ${scopeClause}
     GROUP BY source
     ORDER BY count DESC`,
    scopeParams,
  );
  return result.rows.map((r: any) => ({
    source: r.source,
    count: parseInt(r.count, 10),
    latest: r.latest,
  }));
}

/**
 * Get a timeline of mention counts per day.
 * If workspaceId is provided, scopes to the workspace.
 */
export async function getMentionTimeline(
  userId: string,
  brand: string,
  days = 30,
  workspaceId?: string | null,
): Promise<Array<{ date: string; count: number }>> {
  const pool = getPool();
  const [scopeClause, scopeParams] = workspaceId
    ? [`workspace_id = $1 AND LOWER(brand) = LOWER($2)`, [workspaceId, brand]]
    : [`user_id = $1 AND LOWER(brand) = LOWER($2)`, [userId, brand]];
  const result = await pool.query(
    `SELECT DATE(detected_at) as date, COUNT(*) as count
     FROM brand_mentions
     WHERE ${scopeClause}
       AND detected_at > NOW() - INTERVAL '1 day' * $3
     GROUP BY DATE(detected_at)
     ORDER BY date ASC`,
    [...scopeParams, days],
  );
  return result.rows.map((r: any) => ({
    date: r.date,
    count: parseInt(r.count, 10),
  }));
}

// ── KPI Computation ──────────────────────────────────────────────────────────

export interface MentionKPIResult {
  brand: string;
  volume: number;
  positive_count: number;
  negative_count: number;
  neutral_count: number;
  net_sentiment_score: number;
  brand_health_score: number;
  source_count: number;
  top_sources: Array<{ source: string; count: number }>;
  computed_at: string;
}

/**
 * Compute live KPI metrics for a brand from stored brand_mentions.
 * - net_sentiment_score: (positive - negative) / total * 100, range -100..100
 * - brand_health_score: composite 0-100
 *   40% = NSS normalised to 0-100
 *   30% = volume index (log scale, caps at ~500 mentions = 100)
 *   30% = source diversity (source_count / 17 total sources * 100)
 */
export async function computeMentionKPIs(userId: string, brand: string, workspaceId?: string | null): Promise<MentionKPIResult> {
  const pool = getPool();

  const [scopeClause, scopeParams] = workspaceId
    ? [`workspace_id = $1 AND LOWER(brand) = LOWER($2)`, [workspaceId, brand]]
    : [`user_id = $1 AND LOWER(brand) = LOWER($2)`, [userId, brand]];

  // Sentiment aggregation
  const sentResult = await pool.query(
    `SELECT
       COUNT(*) as volume,
       COUNT(*) FILTER (WHERE sentiment = 'positive') as positive_count,
       COUNT(*) FILTER (WHERE sentiment = 'negative') as negative_count,
       COUNT(*) FILTER (WHERE sentiment = 'neutral') as neutral_count,
       COUNT(DISTINCT source) as source_count
     FROM brand_mentions
     WHERE ${scopeClause}`,
    scopeParams,
  );

  const row = sentResult.rows[0] || {};
  const volume = parseInt(row.volume || '0', 10);
  const positiveCount = parseInt(row.positive_count || '0', 10);
  const negativeCount = parseInt(row.negative_count || '0', 10);
  const neutralCount = parseInt(row.neutral_count || '0', 10);
  const sourceCount = parseInt(row.source_count || '0', 10);

  const nss = volume > 0 ? ((positiveCount - negativeCount) / volume) * 100 : 0;

  // Volume index: log scale, 500 mentions → 100 points
  const volumeIndex = volume > 0 ? Math.min((Math.log10(volume + 1) / Math.log10(501)) * 100, 100) : 0;

  // Source diversity: out of 17 known sources
  // Source diversity: out of ALL_SOURCES length
  const totalKnownSources = ALL_SOURCES.length;
  const diversityScore = Math.min((sourceCount / totalKnownSources) * 100, 100);

  // Brand health composite
  const nssNorm = (nss + 100) / 2; // map -100..100 to 0..100
  const brandHealthScore = nssNorm * 0.4 + volumeIndex * 0.3 + diversityScore * 0.3;

  // Top sources
  const topSourceResult = await pool.query(
    `SELECT source, COUNT(*) as count
     FROM brand_mentions
     WHERE ${scopeClause}
     GROUP BY source
     ORDER BY count DESC
     LIMIT 5`,
    scopeParams,
  );
  const topSources = topSourceResult.rows.map((r: any) => ({
    source: r.source as string,
    count: parseInt(r.count, 10),
  }));

  return {
    brand,
    volume,
    positive_count: positiveCount,
    negative_count: negativeCount,
    neutral_count: neutralCount,
    net_sentiment_score: Math.round(nss * 10) / 10,
    brand_health_score: Math.round(brandHealthScore * 10) / 10,
    source_count: sourceCount,
    top_sources: topSources,
    computed_at: new Date().toISOString(),
  };
}

/**
 * Persist a daily KPI snapshot (upsert by user+brand+date).
 */
export async function saveMentionKPISnapshot(userId: string, kpis: MentionKPIResult): Promise<void> {
  const pool = getPool();
  await pool.query(
    `INSERT INTO mention_kpi_snapshots
       (user_id, brand, snapshot_date, volume, positive_count, negative_count, neutral_count,
        net_sentiment_score, brand_health_score, source_count, top_sources)
     VALUES ($1, $2, CURRENT_DATE, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (user_id, brand, snapshot_date)
     DO UPDATE SET
       volume = EXCLUDED.volume,
       positive_count = EXCLUDED.positive_count,
       negative_count = EXCLUDED.negative_count,
       neutral_count = EXCLUDED.neutral_count,
       net_sentiment_score = EXCLUDED.net_sentiment_score,
       brand_health_score = EXCLUDED.brand_health_score,
       source_count = EXCLUDED.source_count,
       top_sources = EXCLUDED.top_sources`,
    [
      userId, kpis.brand, kpis.volume, kpis.positive_count, kpis.negative_count,
      kpis.neutral_count, kpis.net_sentiment_score, kpis.brand_health_score,
      kpis.source_count, JSON.stringify(kpis.top_sources),
    ],
  );
}

/**
 * Get historical KPI snapshots for trend charts (last N days).
 */
export async function getMentionKPIHistory(
  userId: string,
  brand: string,
  days = 30,
): Promise<Array<{ date: string; volume: number; net_sentiment_score: number; brand_health_score: number }>> {
  const pool = getPool();
  const result = await pool.query(
    `SELECT snapshot_date as date, volume, net_sentiment_score, brand_health_score
     FROM mention_kpi_snapshots
     WHERE user_id = $1 AND LOWER(brand) = LOWER($2)
       AND snapshot_date > CURRENT_DATE - INTERVAL '1 day' * $3
     ORDER BY snapshot_date ASC`,
    [userId, brand, days],
  );
  return result.rows.map((r: any) => ({
    date: r.date,
    volume: parseInt(r.volume, 10),
    net_sentiment_score: parseFloat(r.net_sentiment_score),
    brand_health_score: parseFloat(r.brand_health_score),
  }));
}

