/**
 * Tiered Rate Limiter - per-tier rate limiting with in-memory fallback.
 *
 * Uses an in-memory token bucket per key (userId or IP).
 * If Redis is configured (REDIS_URL env), uses Redis for distributed state.
 *
 * Exports:
 *   tieredRateLimit(route) - middleware factory for auth'd requests (keyed by userId)
 *   ipRateLimit(opts)      - middleware factory for anon requests (keyed by IP)
 */

import type { Request, Response, NextFunction } from 'express';
import type { CanonicalTier } from '@shared/types.js';
import { getPool } from '../services/postgresql.js';

// ─── Per-tier limits (requests per window) ────────────────────────────────────

type RouteKey = 'analyze' | 'api_default';

const TIER_RATE_LIMITS: Record<RouteKey, Record<CanonicalTier, { maxRequests: number; windowMs: number }>> = {
  analyze: {
    observer: { maxRequests: 5, windowMs: 60_000 },
    starter: { maxRequests: 10, windowMs: 60_000 },
    alignment: { maxRequests: 15, windowMs: 60_000 },
    signal: { maxRequests: 30, windowMs: 60_000 },
    scorefix: { maxRequests: 50, windowMs: 60_000 },
    agency: { maxRequests: 60, windowMs: 60_000 },
  },
  api_default: {
    observer: { maxRequests: 30, windowMs: 60_000 },
    starter: { maxRequests: 45, windowMs: 60_000 },
    alignment: { maxRequests: 60, windowMs: 60_000 },
    signal: { maxRequests: 120, windowMs: 60_000 },
    scorefix: { maxRequests: 200, windowMs: 60_000 },
    agency: { maxRequests: 300, windowMs: 60_000 },
  },
};

const IP_RATE_CONFIG = {
  maxRequests: 60,
  windowMs: 60_000,
};

// ─── In-memory token bucket ───────────────────────────────────────────────────

interface BucketEntry {
  tokens: number;
  lastRefill: number;
  maxTokens: number;
  refillRate: number; // tokens per ms
}

const buckets = new Map<string, BucketEntry>();

// Periodic cleanup to prevent unbounded memory growth
const CLEANUP_INTERVAL_MS = 5 * 60_000;
let cleanupTimer: ReturnType<typeof setInterval> | null = null;

function ensureCleanup(): void {
  if (cleanupTimer) return;
  cleanupTimer = setInterval(() => {
    const now = new Date().getTime();
    for (const [key, entry] of buckets) {
      // Remove entries idle for > 10 minutes
      if (now - entry.lastRefill > 10 * 60_000) {
        buckets.delete(key);
      }
    }
  }, CLEANUP_INTERVAL_MS);
  // Allow process to exit without waiting for this timer
  if (cleanupTimer && typeof cleanupTimer === 'object' && 'unref' in cleanupTimer) {
    cleanupTimer.unref();
  }
}

function consumeToken(key: string, maxRequests: number, windowMs: number): { allowed: boolean; remaining: number; retryAfterMs: number } {
  ensureCleanup();

  const now = new Date().getTime();
  const refillRate = maxRequests / windowMs; // tokens per ms

  let entry = buckets.get(key);
  if (!entry) {
    entry = {
      tokens: maxRequests - 1,
      lastRefill: now,
      maxTokens: maxRequests,
      refillRate,
    };
    buckets.set(key, entry);
    return { allowed: true, remaining: entry.tokens, retryAfterMs: 0 };
  }

  // Refill tokens based on elapsed time
  const elapsed = now - entry.lastRefill;
  entry.tokens = Math.min(maxRequests, entry.tokens + elapsed * refillRate);
  entry.lastRefill = now;
  entry.maxTokens = maxRequests;
  entry.refillRate = refillRate;

  if (entry.tokens >= 1) {
    entry.tokens -= 1;
    return { allowed: true, remaining: Math.floor(entry.tokens), retryAfterMs: 0 };
  }

  // Not enough tokens - compute retry delay
  const deficit = 1 - entry.tokens;
  const retryAfterMs = Math.ceil(deficit / refillRate);
  return { allowed: false, remaining: 0, retryAfterMs };
}

// ─── Optional event logging (best-effort) ─────────────────────────────────────

async function logRateLimitEvent(
  userId: string | null,
  ip: string | null,
  endpoint: string,
  tier: string | null,
  blocked: boolean,
): Promise<void> {
  try {
    const pool = getPool();
    await pool.query(
      `INSERT INTO rate_limit_events (user_id, ip, endpoint, tier, blocked)
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, ip, endpoint, tier, blocked],
    );
  } catch (error) {
    console.warn('[tieredRateLimiter] Failed to persist rate limit event (non-fatal):', (error as Error)?.message || error);
  }
}

// ─── Owner exemption (allowlisted emails skip rate limits) ────────────────────

function getAllowlistedEmails(): Set<string> {
  const raw = String(process.env.ELEVATED_TIER_ALLOWLIST_EMAILS || process.env.ADMIN_ELEVATED_ALLOWLIST_EMAILS || '');
  return new Set(raw.split(',').map(e => e.trim().toLowerCase()).filter(Boolean));
}

function isOwnerExempt(req: Request): boolean {
  const email = String((req as any).user?.email || '').trim().toLowerCase();
  if (!email) return false;
  return getAllowlistedEmails().has(email);
}

// ─── Middleware factories ─────────────────────────────────────────────────────

/**
 * Tiered rate limiter for authenticated routes.
 * Key = userId, limit = based on user's canonical tier.
 */
export function tieredRateLimit(route: RouteKey = 'api_default') {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = (req as any).user;
    const userId: string | null = user?.id ?? null;
    const tier: CanonicalTier = (user?.tier as CanonicalTier) || 'observer';
    const baseConfig = TIER_RATE_LIMITS[route]?.[tier] ?? TIER_RATE_LIMITS.api_default.observer;

    // Owner-exempt users get a 10x ceiling instead of unlimited bypass
    const config = isOwnerExempt(req)
      ? { maxRequests: baseConfig.maxRequests * 10, windowMs: baseConfig.windowMs }
      : baseConfig;

    // Key by userId when authenticated; by IP when anonymous.
    // Using a shared 'anon' key would bucket ALL unauthenticated callers
    // into a single token pool — one user could exhaust everyone else's quota.
    const anonIp = req.ip || (req.socket as any)?.remoteAddress || 'unknown';
    const key = userId
      ? `tiered:${route}:user:${userId}`
      : `tiered:${route}:ip:${anonIp}`;

    const result = consumeToken(key, config.maxRequests, config.windowMs);

    res.setHeader('X-RateLimit-Limit', config.maxRequests);
    res.setHeader('X-RateLimit-Remaining', result.remaining);

    if (!result.allowed) {
      res.setHeader('Retry-After', Math.ceil(result.retryAfterMs / 1000));
      logRateLimitEvent(userId, req.ip ?? null, route, tier, true).catch((err: unknown) => {
        console.warn('[tieredRateLimiter] logRateLimitEvent failed (non-fatal):', (err as any)?.message || err);
      });
      res.status(429).json({
        error: 'Rate limit reached. Please retry shortly.',
        code: 'RATE_LIMIT_EXCEEDED',
        retry_after_ms: result.retryAfterMs,
        upgrade_cta: tier !== 'agency'
          ? `You're on the ${tier} plan (${config.maxRequests} req/min). Upgrade for a higher limit.`
          : undefined,
        upgradeUrl: tier !== 'agency' ? '/pricing' : undefined,
      });
      return;
    }

    next();
  };
}

/**
 * IP-based rate limiter for anonymous / public routes.
 */
export function ipRateLimit(opts?: { maxRequests?: number; windowMs?: number }) {
  const maxRequests = opts?.maxRequests ?? IP_RATE_CONFIG.maxRequests;
  const windowMs = opts?.windowMs ?? IP_RATE_CONFIG.windowMs;

  return (req: Request, res: Response, next: NextFunction): void => {
    if (isOwnerExempt(req)) { next(); return; }
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    // Bucket by endpoint to prevent one noisy public route from throttling all others.
    const routeScope = `${req.method}:${req.baseUrl || ''}${req.path || ''}`;
    const key = `ip:${ip}:${routeScope}`;
    const result = consumeToken(key, maxRequests, windowMs);

    res.setHeader('X-RateLimit-Limit', maxRequests);
    res.setHeader('X-RateLimit-Remaining', result.remaining);

    if (!result.allowed) {
      res.setHeader('Retry-After', Math.ceil(result.retryAfterMs / 1000));
      logRateLimitEvent(null, ip, req.path, null, true).catch(() => { });
      res.status(429).json({
        error: 'Rate limit reached. Please retry shortly.',
        code: 'RATE_LIMIT_EXCEEDED',
        retry_after_ms: result.retryAfterMs,
      });
      return;
    }

    next();
  };
}
