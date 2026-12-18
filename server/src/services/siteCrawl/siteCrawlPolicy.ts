/**
 * AI Site Crawl access rules and request parsing.
 *
 * Product rules (owner, 17-18 Dec 2026):
 *   - The crawl starts at Alignment. Observer and Starter cannot run it.
 *   - Paid tiers get their tier's full page cap (TIER_LIMITS[tier].pagesPerScan:
 *     Alignment 35, Signal 100, Agency 200, ScoreFix 220).
 *   - During the Alignment free trial the crawl is limited the same way as
 *     citation tests: 2 crawls in any 7-day window, 4 in total, and the trial
 *     page cap (pagesPerScan x TRIAL_LIMIT_MODIFIER, the app-wide trial rule).
 *   - Every crawl belongs to one site in the workspace (workspace_sites) and
 *     its root URL must be on that site's domain.
 *
 * Everything here is pure so it can be unit-tested without a database.
 */

import {
  TIER_LIMITS,
  TRIAL_LIMIT_MODIFIER,
  meetsMinimumTier,
  uiTierFromCanonical,
} from '@aivis/shared-types/server';
import type { CanonicalTier } from '@aivis/shared-types';
import { isCitationTrialUser, type TrialUserFields } from '../citationTrialLimit.js';
import { CRAWL_CONCURRENCY, type CrawlDiscoveryMethod } from './types.js';

export const SITE_CRAWL_MIN_TIER: CanonicalTier = 'alignment';
export const TRIAL_CRAWLS_PER_WEEK = 2;
export const TRIAL_CRAWLS_TOTAL = 4;
export const MIN_CRAWL_DEPTH = 1;
export const MAX_CRAWL_DEPTH = 4;
export const DEFAULT_CRAWL_DEPTH = 3;
/** Crawls one workspace may have running at the same time, across all its sites. */
export const MAX_ACTIVE_CRAWLS_PER_WORKSPACE: Record<CanonicalTier, number> = {
  observer: 0,
  starter: 0,
  alignment: 1,
  signal: 3,
  scorefix: 2,
  agency: 5,
};

export interface CrawlEntitlement {
  allowed: boolean;
  tier: CanonicalTier;
  trial: boolean;
  pageCap: number;
  maxDepth: number;
  concurrency: number;
  maxActiveCrawls: number;
  code?: 'TIER_INSUFFICIENT';
  error?: string;
}

export type CrawlUser = TrialUserFields & { tier?: string | null };

export function resolveCrawlEntitlement(user: CrawlUser | null | undefined, now: Date = new Date()): CrawlEntitlement {
  const tier = uiTierFromCanonical(((user?.tier as CanonicalTier) || 'observer')) as CanonicalTier;
  const trial = isCitationTrialUser(user, now);
  const base = {
    tier,
    trial,
    maxDepth: MAX_CRAWL_DEPTH,
    concurrency: Math.max(1, CRAWL_CONCURRENCY[tier] ?? 1),
    maxActiveCrawls: MAX_ACTIVE_CRAWLS_PER_WORKSPACE[tier] ?? 0,
  };

  if (!meetsMinimumTier(tier, SITE_CRAWL_MIN_TIER)) {
    return {
      ...base,
      allowed: false,
      pageCap: 0,
      maxActiveCrawls: 0,
      code: 'TIER_INSUFFICIENT',
      error: 'The AI Site Crawl starts on the Alignment plan.',
    };
  }

  const full = Number(TIER_LIMITS[tier]?.pagesPerScan) || 0;
  const pageCap = trial ? Math.max(1, Math.floor(full * TRIAL_LIMIT_MODIFIER)) : full;
  return { ...base, allowed: pageCap > 0, pageCap };
}

export interface CrawlTrialDecision {
  allowed: boolean;
  usedThisWeek: number;
  usedTotal: number;
  weeklyLimit: number;
  totalLimit: number;
  code?: 'TRIAL_WEEKLY_CRAWL_LIMIT' | 'TRIAL_CRAWL_LIMIT';
  error?: string;
}

export function decideCrawlTrialQuota(usedThisWeek: number, usedTotal: number): CrawlTrialDecision {
  const base = {
    usedThisWeek,
    usedTotal,
    weeklyLimit: TRIAL_CRAWLS_PER_WEEK,
    totalLimit: TRIAL_CRAWLS_TOTAL,
  };
  if (usedTotal >= TRIAL_CRAWLS_TOTAL) {
    return {
      ...base,
      allowed: false,
      code: 'TRIAL_CRAWL_LIMIT',
      error: `Your Alignment free trial includes ${TRIAL_CRAWLS_TOTAL} site crawls and you have used them all. Your plan's full crawl allowance starts once your subscription is paid.`,
    };
  }
  if (usedThisWeek >= TRIAL_CRAWLS_PER_WEEK) {
    return {
      ...base,
      allowed: false,
      code: 'TRIAL_WEEKLY_CRAWL_LIMIT',
      error: `During the Alignment free trial you can run ${TRIAL_CRAWLS_PER_WEEK} site crawls per week. Try again in a few days, or start your paid subscription for the full allowance.`,
    };
  }
  return { ...base, allowed: true };
}

export function clampPageCap(requested: unknown, cap: number): number {
  const n = Number.parseInt(String(requested ?? ''), 10);
  if (!Number.isFinite(n) || n <= 0) return cap;
  return Math.min(n, cap);
}

export function clampDepth(requested: unknown): number {
  const n = Number.parseInt(String(requested ?? ''), 10);
  if (!Number.isFinite(n)) return DEFAULT_CRAWL_DEPTH;
  return Math.max(MIN_CRAWL_DEPTH, Math.min(MAX_CRAWL_DEPTH, n));
}

export function parseDiscoveryMethod(raw: unknown): CrawlDiscoveryMethod {
  const v = String(raw ?? '').trim().toLowerCase();
  if (v === 'sitemap' || v === 'navigation' || v === 'hybrid') return v;
  if (v === 'links') return 'navigation';
  return 'hybrid';
}

/**
 * Request "options" used to arrive as an object from the app but were run
 * through JSON.parse(String(...)), which threw on every call. Accept either an
 * object or a JSON string, and keep only the fields a user may set.
 */
export function parseUserCrawlOptions(raw: unknown): { maxDepth?: number; discoveryMethod?: CrawlDiscoveryMethod } {
  let obj: Record<string, unknown> = {};
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) obj = raw as Record<string, unknown>;
  else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) obj = parsed;
    } catch {
      obj = {};
    }
  }
  const out: { maxDepth?: number; discoveryMethod?: CrawlDiscoveryMethod } = {};
  if (obj.maxDepth !== undefined) out.maxDepth = clampDepth(obj.maxDepth);
  if (obj.discoveryMethod !== undefined) out.discoveryMethod = parseDiscoveryMethod(obj.discoveryMethod);
  return out;
}

/** Bare lowercase host without a leading "www.". */
export function bareHost(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

/** True when the root URL is on the site's domain (the domain itself, www, or a subdomain). */
export function rootMatchesSite(rootUrl: string, siteDomain: string): boolean {
  const host = bareHost(rootUrl);
  const domain = String(siteDomain || '').toLowerCase().replace(/^www\./, '');
  if (!host || !domain) return false;
  return host === domain || host.endsWith(`.${domain}`);
}

/** Root URL for a crawl: the user's URL if given, otherwise https://<site domain>/. */
export function resolveRootUrl(rawRoot: unknown, siteDomain: string): string | null {
  const raw = String(rawRoot ?? '').trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(raw) && !/^https?:\/\//i.test(raw)) return null;
  const candidate = raw ? (/^https?:\/\//i.test(raw) ? raw : `https://${raw}`) : `https://${siteDomain}/`;
  try {
    const u = new URL(candidate);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    u.hash = '';
    return u.href;
  } catch {
    return null;
  }
}
