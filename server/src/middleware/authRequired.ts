// server/src/middleware/authRequired.ts
import type { Request, Response, NextFunction } from 'express';
import { getRequestAuthToken } from '../lib/authSession.js';
import { verifyUserToken } from '../lib/utils/jwt.js';
import { getUserById } from '../models/User.js';
import { getRedis } from '../infra/redis.js';

// ── Brute-force guard for credential endpoints ────────────────────────────────
// Tracks failed attempts per IP in Redis (when available) or an in-process Map.
// Redis-backed storage survives rolling restarts and multi-instance deployments.

interface LockoutEntry { failures: number; lockedUntil: number; firstFailureAt: number; }
const _localMap = new Map<string, LockoutEntry>(); // in-process fallback
const LOCKOUT_FAILURES = 10;
const LOCKOUT_DURATION_MS = 15 * 60_000;
const LOCKOUT_WINDOW_MS  = 10 * 60_000;
const REDIS_KEY = (ip: string) => `lockout:cred:${ip}`;
const REDIS_TTL_S = Math.ceil((LOCKOUT_DURATION_MS + LOCKOUT_WINDOW_MS) / 1000); // 25 min

async function _getEntry(ip: string): Promise<LockoutEntry | null> {
  const redis = getRedis();
  if (redis) {
    try {
      const raw = await redis.get(REDIS_KEY(ip));
      return raw ? (JSON.parse(raw) as LockoutEntry) : null;
    } catch { /* fall through to map */ }
  }
  return _localMap.get(ip) ?? null;
}

async function _setEntry(ip: string, entry: LockoutEntry): Promise<void> {
  const redis = getRedis();
  if (redis) {
    try {
      await redis.set(REDIS_KEY(ip), JSON.stringify(entry), 'EX', REDIS_TTL_S);
      return;
    } catch { /* fall through to map */ }
  }
  _localMap.set(ip, entry);
}

async function _delEntry(ip: string): Promise<void> {
  const redis = getRedis();
  if (redis) {
    try { await redis.del(REDIS_KEY(ip)); return; } catch { /* fall through */ }
  }
  _localMap.delete(ip);
}

export async function recordCredentialFailure(ip: string): Promise<void> {
  const now = Date.now();
  const entry = (await _getEntry(ip)) ?? { failures: 0, lockedUntil: 0, firstFailureAt: now };
  if (entry.lockedUntil === 0 && now - entry.firstFailureAt > LOCKOUT_WINDOW_MS) {
    entry.failures = 0;
    entry.firstFailureAt = now;
  }
  entry.failures += 1;
  if (entry.failures >= LOCKOUT_FAILURES) {
    entry.lockedUntil = now + LOCKOUT_DURATION_MS;
  }
  await _setEntry(ip, entry);
}

export async function clearCredentialFailures(ip: string): Promise<void> {
  await _delEntry(ip);
}

export async function isCredentialLocked(ip: string): Promise<boolean> {
  const entry = await _getEntry(ip);
  if (!entry) return false;
  if (entry.lockedUntil > Date.now()) return true;
  if (entry.lockedUntil > 0) await _delEntry(ip); // lockout expired
  return false;
}

/** Middleware: reject requests from locked-out IPs before credential logic. */
export async function credentialBruteForceGuard(req: Request, res: Response, next: NextFunction): Promise<void> {
  const ip = req.ip || req.socket?.remoteAddress || 'unknown';
  try {
    if (await isCredentialLocked(ip)) {
      res.status(429).json({
        error: 'Too many failed attempts. Please try again later.',
        code: 'CREDENTIAL_LOCKOUT',
      });
      return;
    }
  } catch {
    // On Redis error, fail open (never block legitimate traffic due to lockout store failure)
  }
  next();
}

// Periodic cleanup of the local map (Redis TTLs handle expiry automatically)
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of _localMap) {
    if (entry.lockedUntil > 0 && now > entry.lockedUntil + LOCKOUT_DURATION_MS) {
      _localMap.delete(key);
    }
  }
}, 30 * 60_000).unref?.();
import { redactSensitive, sanitizeError } from '../lib/safeLogging.js';
import {
  logMissingToken,
  logInvalidToken,
  logEmailUnverified,
  sanitizeAndLogError
} from '../lib/securityEventLogger.js';
import { enforceEffectiveTier, getAllowlistedElevatedEmails } from '../services/entitlementGuard.js';

/**
 * Role-based access control middleware.
 * Must be placed AFTER authRequired in the middleware chain.
 */
export function requireRole(allowedRoles: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const role = (req as any).user?.role;
    if (!role || !allowedRoles.includes(role)) {
      res.status(403).json({ error: 'Insufficient permissions', code: 'FORBIDDEN' });
      return;
    }
    next();
  };
}

export async function authRequired(req: Request, res: Response, next: NextFunction) {
  const token = getRequestAuthToken(req);
  if (!token) {
    // Suppress log noise from our own internal scanner bot
    const ua = req.headers['user-agent'] || '';
    if (!ua.includes('AiVIS Cite Ledger-PrivateExposureScan')) {
      logMissingToken(req);
    }
    return res.status(401).json({
      error: 'Not authenticated. Please log in.',
      code: 'NO_TOKEN'
    });
  }

  try {
    const decoded = verifyUserToken(token);

    // Look up the user in the database for tier / existence check
    const user = await getUserById(decoded.userId);

    if (!user) {
      logInvalidToken(req, decoded.userId);
      return res.status(401).json({
        error: 'User not found. Token may be invalid.',
        code: 'USER_NOT_FOUND'
      });
    }

    // Enforce email verification - Resend is now wired up.
    if (!user.is_verified) {
      logEmailUnverified(req, user.id, user.email);
      return res.status(403).json({
        error: 'Email verification required. Please check your email for the verification link.',
        code: 'EMAIL_NOT_VERIFIED',
        requiresVerification: true,
        userEmail: user.email,
      });
    }

    const effectiveTier = await enforceEffectiveTier(user);

    // Detect active trial: user has trial_ends_at in the future and no confirmed stripe subscription
    const isTrialing = !!(user.trial_ends_at && new Date(user.trial_ends_at) > new Date() && !user.stripe_subscription_id);

    // Auto-elevate role to 'admin' for allowlisted emails
    const allowlisted = getAllowlistedElevatedEmails();
    const effectiveRole = (allowlisted.has(String(user.email || '').trim().toLowerCase()))
      ? 'admin'
      : (user.role || 'user');

    // Set both formats for compatibility:
    // – req.user           = full DB user (used by route handlers, getMe, etc.)
    // – req.userId / .tier = flat fields (used by usageGate, incrementUsage)
    req.user = { ...user, tier: effectiveTier as any, role: effectiveRole as any, isTrialing };
    req.userId = user.id;
    req.tier = effectiveTier;

    next();
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({
        error: 'Token expired. Please sign in again.',
        code: 'TOKEN_EXPIRED',
      });
    }

    sanitizeAndLogError('[Auth Required] Token verification failed', err, req);
    return res.status(401).json({
      error: 'Invalid or expired token',
      code: 'INVALID_TOKEN'
    });
  }
}

/**
 * Tier gate, ScoreFix only.
 * Must be placed AFTER authRequired in the middleware chain.
 * Apply only to /api/scorefix/run, /api/scorefix/ledger-sync, /api/scorefix/pr-status.
 */
export function requireScoreFixTier(req: Request, res: Response, next: NextFunction): void {
  if ((req as any).user?.tier !== 'scorefix') {
    res.status(403).json({
      error: 'Score Fix tier required. Subscribe at /pricing#scorefix to unlock continuous evidence repair.',
      code: 'SCOREFIX_TIER_REQUIRED',
    });
    return;
  }
  next();
}

