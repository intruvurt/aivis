import { executeTransaction } from './postgresql.js';
import { getAvailablePackCredits, consumePackCredits } from './scanPackCredits.js';
import { TIER_LIMITS, uiTierFromCanonical } from '../../../shared/types.js';
import type { CanonicalTier, LegacyTier } from '../../../shared/types.js';

export class QuotaEnforcementError extends Error {
  readonly code: string;
  readonly traceId: string;
  readonly userId: string;
  readonly limit: number;
  readonly current: number;

  constructor(message: string, args: {
    code: string;
    traceId: string;
    userId: string;
    limit: number;
    current: number;
  }) {
    super(message);
    this.name = 'QuotaEnforcementError';
    this.code = args.code;
    this.traceId = args.traceId;
    this.userId = args.userId;
    this.limit = args.limit;
    this.current = args.current;
  }
}

function getMonthBounds(now = new Date()) {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return {
    monthStartIso: monthStart.toISOString().slice(0, 10),
    monthEndIso: monthEnd.toISOString().slice(0, 10),
  };
}

function toCanonicalTier(raw: string): CanonicalTier {
  const normalized = uiTierFromCanonical((raw || 'observer') as CanonicalTier | LegacyTier);
  return normalized as CanonicalTier;
}

export async function enforceAuditQuotaOrThrow(args: {
  userId: string;
  traceId: string;
  tierHint?: string;
  actionLabel?: string;
}): Promise<{ remaining: number; limit: number; viaPackCredits: boolean }> {
  const userId = String(args.userId || '').trim();
  if (!userId) {
    throw new Error('Cannot enforce quota without a user id');
  }

  const actionLabel = String(args.actionLabel || 'audit_queue');
  const { monthStartIso, monthEndIso } = getMonthBounds();

  const gate = await executeTransaction(async (client: any) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`quota:${userId}:${monthStartIso}`]);

    const userRes = await client.query(
      'SELECT tier FROM users WHERE id = $1 LIMIT 1',
      [userId]
    );
    const dbTier = String(userRes.rows[0]?.tier || args.tierHint || 'observer');
    const canonicalTier = toCanonicalTier(dbTier);
    const monthlyLimit = Number(TIER_LIMITS[canonicalTier]?.scansPerMonth ?? TIER_LIMITS.observer.scansPerMonth);

    if (monthlyLimit < 0) {
      return {
        allowed: true,
        remaining: Number.MAX_SAFE_INTEGER,
        limit: monthlyLimit,
        currentUsage: 0,
      };
    }

    const usageRes = await client.query(
      `SELECT COALESCE(SUM(requests), 0) AS used
       FROM usage_daily
       WHERE user_id = $1
         AND date >= $2::date
         AND date < $3::date`,
      [userId, monthStartIso, monthEndIso]
    );

    const currentUsage = Number(usageRes.rows[0]?.used || 0);
    if (currentUsage >= monthlyLimit) {
      return {
        allowed: false,
        remaining: 0,
        limit: monthlyLimit,
        currentUsage,
      };
    }

    await client.query(
      `INSERT INTO usage_daily (user_id, date, requests)
       VALUES ($1, CURRENT_DATE, 1)
       ON CONFLICT (user_id, date)
       DO UPDATE SET requests = usage_daily.requests + 1`,
      [userId]
    );

    return {
      allowed: true,
      remaining: Math.max(0, monthlyLimit - currentUsage - 1),
      limit: monthlyLimit,
      currentUsage,
    };
  });

  if (gate.allowed) {
    return { remaining: gate.remaining, limit: gate.limit, viaPackCredits: false };
  }

  const packCredits = await getAvailablePackCredits(userId);
  if (packCredits > 0) {
    const consumed = await consumePackCredits(userId, 1, actionLabel, {
      traceId: args.traceId,
      source: 'audit_queue',
      idempotencyKey: `${userId}:${monthStartIso}:${args.traceId}`,
    });
    if (consumed.consumed) {
      return {
        remaining: Math.max(0, Math.floor(consumed.remaining)),
        limit: gate.limit,
        viaPackCredits: true,
      };
    }
  }

  throw new QuotaEnforcementError('Quota exceeded', {
    code: 'USAGE_LIMIT_REACHED',
    traceId: args.traceId,
    userId,
    limit: gate.limit,
    current: gate.currentUsage,
  });
}
