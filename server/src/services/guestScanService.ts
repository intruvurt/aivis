/**
 * Guest scan service, one free, no-account audit per visitor.
 *
 * Fulfills the homepage promise ("No account required for your first audit").
 * A guest runs ONE real audit through the exact same worker pipeline as signed-in
 * users (no score drift), identified by IP and capped via Redis. Results are
 * polled with a short-lived, scan-scoped signed token so no account/cookie is
 * required, and the UI then prompts sign-up to save the report and run more.
 *
 * Abuse controls: per-IP daily cap (GUEST_FREE_SCANS_PER_DAY, default 1) and the
 * shared determinism/queue safeguards the worker already enforces. The guest
 * identity is a single is_test system user so guest runs never touch billing,
 * reconciliation, or real-tenant data.
 */
import jwt from 'jsonwebtoken';
import { getPool } from './postgresql.js';
import { getRedis } from '../infra/redis.js';
import { ensureDefaultWorkspaceForUser } from './tenantService.js';

const GUEST_EMAIL = 'guest@aivis.internal';
const GUEST_TOKEN_TTL_SECONDS = 60 * 60; // 1h to poll a single scan
const GUEST_SCAN_SCOPE = 'guest_scan';
const JWT_SECRET = process.env.JWT_SECRET?.trim() || '';

function guestScansPerDay(): number {
  // Default 1 free anonymous audit per IP/day — tight enough to push signups.
  // Override without redeploy via GUEST_FREE_SCANS_PER_DAY env var.
  return Math.max(1, Number(process.env.GUEST_FREE_SCANS_PER_DAY || 1));
}

let cachedGuestContext: { userId: string; workspaceId: string } | null = null;
let cachedGuestContextPromise: Promise<{ userId: string; workspaceId: string }> | null = null;

/**
 * Seed (once) and return the shared guest user + workspace. The guest user is
 * marked is_test so it is excluded from billing/reconciliation everywhere.
 */
export async function ensureGuestContext(): Promise<{ userId: string; workspaceId: string }> {
  if (cachedGuestContext) return cachedGuestContext;
  if (cachedGuestContextPromise) return cachedGuestContextPromise;

  cachedGuestContextPromise = (async () => {
    const pool = getPool();
    // password_hash is NOT NULL but the guest can never log in (no auth route uses it).
    const { rows } = await pool.query(
      `INSERT INTO users (email, password_hash, tier, is_verified)
     VALUES ($1, 'GUEST_NO_LOGIN_DISABLED', 'observer', TRUE)
     ON CONFLICT (email) DO UPDATE SET updated_at = NOW()
     RETURNING id::text AS id`,
      [GUEST_EMAIL],
    );
    const userId = String(rows[0].id);
    // Best-effort flag as test account (column added by patch 043).
    await pool.query(`UPDATE users SET is_test = TRUE WHERE id = $1`, [userId]).catch(() => undefined);
    const ws = await ensureDefaultWorkspaceForUser(userId, 'Guest Scans');
    cachedGuestContext = { userId, workspaceId: ws.workspaceId };
    return cachedGuestContext;
  })().catch((err) => {
    cachedGuestContextPromise = null;
    throw err;
  });

  return cachedGuestContextPromise;
}

export interface GuestQuotaResult {
  allowed: boolean;
  used: number;
  limit: number;
  resetSeconds: number;
}

/**
 * Atomically count + cap a guest IP's daily free scans in Redis. If Redis is
 * unavailable we fail OPEN (allow), better to honor the promise than to wall a
 * real visitor over an infra blip; the worker still enforces global safeguards.
 */
export async function consumeGuestQuota(ip: string): Promise<GuestQuotaResult> {
  const limit = guestScansPerDay();
  const redis = getRedis();
  // Fail CLOSED when Redis is unavailable — an infra blip must not open unlimited free AI spend.
  if (!redis) return { allowed: false, used: limit, limit, resetSeconds: 3600 };
  if (!ip) return { allowed: false, used: limit, limit, resetSeconds: 86400 };

  const key = `guest:scan:${ip}`;
  try {
    const used = await redis.incr(key);
    if (used === 1) await redis.expire(key, 86400);
    const ttl = await redis.ttl(key).catch(() => 86400);
    if (used > limit) {
      // Roll the counter back to the cap so it doesn't grow unbounded.
      await redis.set(key, String(limit), 'EX', ttl > 0 ? ttl : 86400).catch(() => undefined);
      return { allowed: false, used: limit, limit, resetSeconds: ttl > 0 ? ttl : 86400 };
    }
    return { allowed: true, used, limit, resetSeconds: ttl > 0 ? ttl : 86400 };
  } catch {
    // Fail closed on Redis errors — better to block one visitor than open unlimited AI spend.
    return { allowed: false, used: limit, limit, resetSeconds: 3600 };
  }
}

/**
 * Refund one free-scan slot when an audit FAILS, so a worker error doesn't eat
 * the visitor's free audit. Idempotent per scan (Redis NX marker) because the
 * client polls the failed state repeatedly. Best-effort: any Redis error is
 * swallowed (worst case the visitor stays charged, same as before).
 */
export async function refundGuestQuota(ip: string, sessionId: string): Promise<void> {
  const redis = getRedis();
  if (!redis || !ip || !sessionId) return;
  try {
    const first = await redis.set(`guest:scan:refund:${sessionId}`, '1', 'EX', 86400, 'NX');
    if (!first) return; // already refunded for this scan
    const remaining = await redis.decr(`guest:scan:${ip}`);
    if (remaining < 0) await redis.incr(`guest:scan:${ip}`); // clamp at 0
  } catch {
    // non-fatal
  }
}

/** Mint a short-lived token that authorizes polling exactly one guest scan. */
export function mintGuestScanToken(sessionId: string): string {
  if (!JWT_SECRET) throw new Error('JWT_SECRET missing');
  return jwt.sign({ sid: sessionId, scope: GUEST_SCAN_SCOPE }, JWT_SECRET, {
    expiresIn: GUEST_TOKEN_TTL_SECONDS,
  });
}

/** Verify a guest scan token is valid AND bound to the requested sessionId. */
export function verifyGuestScanToken(token: string, sessionId: string): boolean {
  if (!JWT_SECRET || !token) return false;
  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { sid?: string; scope?: string };
    return decoded.scope === GUEST_SCAN_SCOPE && decoded.sid === sessionId;
  } catch {
    return false;
  }
}
