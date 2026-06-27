/**
 * backlinkSignal.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Two-tier backlink authority signal — no crawler required.
 *
 * Tier 1 (DataForSEO): full backlink summary — referring domains, total links,
 *   follow/nofollow split, domain rank. Requires DATAFORSEO_LOGIN +
 *   DATAFORSEO_PASSWORD env vars. ~$0.002 per call, cached 24h in Redis.
 *
 * Tier 2 (Geekflare search fallback): runs `link:domain.com` web search,
 *   extracts unique referring domains from result URLs. No extra key needed.
 *   Gives a conservative floor: "at least N domains link to this."
 *
 * Both tiers degrade gracefully — never throws, returns null on failure.
 */

import { getRedis } from '../infra/redis.js';
import { searchGeekflare } from './geekflareService.js';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface BacklinkSignal {
  /** Source of data */
  source: 'dataforseo' | 'geekflare_search' | 'combined';
  /** Number of unique root domains linking to the target */
  referring_domains: number;
  /** Total backlink count (undefined for search-fallback tier) */
  total_backlinks?: number;
  /** Follow links count */
  follow_links?: number;
  /** Nofollow links count */
  nofollow_links?: number;
  /** DataForSEO domain rank 0–100 */
  domain_rank?: number;
  /** Sample of discovered referring domains */
  sample_domains: string[];
  /** Conservative estimate flag — true when using search fallback */
  is_estimate: boolean;
}

// ── Redis cache helpers ───────────────────────────────────────────────────────

const CACHE_TTL_SECONDS = 60 * 60 * 24; // 24h

async function cacheGet<T>(key: string): Promise<T | null> {
  const redis = getRedis();
  if (!redis) return null;
  try {
    const raw = await redis.get(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch { return null; }
}

async function cacheSet<T>(key: string, value: T, ttl = CACHE_TTL_SECONDS): Promise<void> {
  const redis = getRedis();
  if (!redis) return;
  try {
    await redis.setex(key, ttl, JSON.stringify(value));
  } catch { /* no-op */ }
}

// ── URL helpers ───────────────────────────────────────────────────────────────

function extractRootDomain(url: string): string | null {
  try {
    const { hostname } = new URL(url.startsWith('http') ? url : `https://${url}`);
    // Strip www
    return hostname.replace(/^www\./, '').toLowerCase();
  } catch { return null; }
}

function normalizeTargetDomain(input: string): string {
  const d = extractRootDomain(input);
  return d ?? input.replace(/^www\./, '').toLowerCase();
}

// ── Tier 1: DataForSEO Backlinks API ─────────────────────────────────────────

interface DFSBacklinkSummaryItem {
  rank?: number;
  backlinks?: number;
  referring_domains?: number;
  referring_ips?: number;
  broken_backlinks?: number;
  broken_pages?: number;
  referring_domains_nofollow?: number;
  referring_links_types?: { follow?: number; nofollow?: number };
}

interface DFSResponse {
  status_code: number;
  tasks?: Array<{
    status_code: number;
    result?: DFSBacklinkSummaryItem[];
  }>;
}

function getDFSCredentials(): { login: string; password: string } | null {
  const login = process.env.DATAFORSEO_LOGIN?.trim();
  const password = process.env.DATAFORSEO_PASSWORD?.trim();
  if (!login || !password) return null;
  return { login, password };
}

async function fetchDataForSEOBacklinks(domain: string): Promise<BacklinkSignal | null> {
  const creds = getDFSCredentials();
  if (!creds) return null;

  const ck = `backlink:dfs:${domain}`;
  const cached = await cacheGet<BacklinkSignal>(ck);
  if (cached) return cached;

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15_000);

    const res = await fetch('https://api.dataforseo.com/v3/backlinks/summary/live', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Basic ${Buffer.from(`${creds.login}:${creds.password}`).toString('base64')}`,
      },
      body: JSON.stringify([{ target: domain, limit: 1 }]),
      signal: ctrl.signal,
    });
    clearTimeout(timer);

    if (!res.ok) return null;
    const json = (await res.json()) as DFSResponse;

    const item = json.tasks?.[0]?.result?.[0];
    if (!item) return null;

    const follow = item.referring_links_types?.follow ?? 0;
    const nofollow = item.referring_links_types?.nofollow ?? 0;
    const referring_domains = item.referring_domains ?? 0;

    const value: BacklinkSignal = {
      source: 'dataforseo',
      referring_domains,
      total_backlinks: item.backlinks ?? 0,
      follow_links: follow,
      nofollow_links: nofollow,
      domain_rank: item.rank ?? 0,
      sample_domains: [],
      is_estimate: false,
    };

    await cacheSet(ck, value);
    return value;
  } catch { return null; }
}

// ── Tier 2: Geekflare search fallback ────────────────────────────────────────

async function fetchSearchBacklinks(domain: string): Promise<BacklinkSignal | null> {
  const ck = `backlink:gf:${domain}`;
  const cached = await cacheGet<BacklinkSignal>(ck);
  if (cached) return cached;

  try {
    // `link:domain.com` surfaces pages known to link to the target domain
    const results = await searchGeekflare(`link:${domain}`, 50);
    if (!results.length) return null;

    const referringDomains = new Set<string>();
    for (const r of results) {
      const d = extractRootDomain(r.url);
      // Exclude the target domain itself
      if (d && d !== domain && !d.endsWith(`.${domain}`)) {
        referringDomains.add(d);
      }
    }

    if (referringDomains.size === 0) return null;

    const value: BacklinkSignal = {
      source: 'geekflare_search',
      referring_domains: referringDomains.size,
      sample_domains: [...referringDomains].slice(0, 10),
      is_estimate: true,
    };

    await cacheSet(ck, value, 60 * 60 * 6); // 6h — search results change faster
    return value;
  } catch { return null; }
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Fetch backlink authority signal for a domain.
 * `includePaidApi`: when true, calls DataForSEO (paid, ~$0.002/call) as the
 * primary source. When false (default), uses the free Geekflare search fallback
 * only. Always gate to paid subscription tiers before passing true.
 */
export async function fetchBacklinkSignal(
  url: string,
  opts?: { includePaidApi?: boolean },
): Promise<BacklinkSignal | null> {
  const domain = normalizeTargetDomain(url);

  // Run both tiers in parallel — DFS is authoritative when enabled, search is fallback
  const [dfs, gf] = await Promise.allSettled([
    opts?.includePaidApi ? fetchDataForSEOBacklinks(domain) : Promise.resolve(null),
    fetchSearchBacklinks(domain),
  ]);

  const dfsResult = dfs.status === 'fulfilled' ? dfs.value : null;
  const gfResult  = gf.status === 'fulfilled'  ? gf.value  : null;

  if (dfsResult && gfResult) {
    // Merge: DFS is authoritative for counts, GF adds sample domains
    return {
      ...dfsResult,
      source: 'combined',
      sample_domains: gfResult.sample_domains,
    };
  }

  return dfsResult ?? gfResult ?? null;
}

/**
 * Interpret referring domain count into a qualitative tier.
 */
export function backlinkAuthorityTier(referringDomains: number): {
  tier: 'established' | 'growing' | 'emerging' | 'unknown';
  label: string;
} {
  if (referringDomains >= 500)  return { tier: 'established', label: 'Established authority (500+ referring domains)' };
  if (referringDomains >= 50)   return { tier: 'growing',     label: 'Growing authority (50–499 referring domains)' };
  if (referringDomains >= 5)    return { tier: 'emerging',    label: 'Emerging presence (5–49 referring domains)' };
  if (referringDomains > 0)     return { tier: 'emerging',    label: 'Very limited backlink profile (<5 referring domains)' };
  return                               { tier: 'unknown',     label: 'No backlinks discovered' };
}
