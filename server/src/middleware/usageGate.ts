import type { Request, Response, NextFunction } from 'express';
import { pool } from '../services/postgresql.js';
import { TIER_LIMITS, uiTierFromCanonical } from '../../../shared/types.js';
import type { CanonicalTier, LegacyTier } from '../../../shared/types.js';
import { getAvailablePackCredits } from '../services/scanPackCredits.js';

/** Returns the next tier up the upgrade ladder, defaulting to 'alignment' for edge cases. */
function nextUpgradeTier(currentTier: string): string {
  const ladder = ['observer', 'starter', 'alignment', 'signal', 'scorefix', 'agency'];
  const idx = ladder.indexOf(currentTier.toLowerCase());
  if (idx >= 0 && idx < ladder.length - 1) return ladder[idx + 1];
  // Fallback: always push toward alignment (best value for observer/unknown tiers)
  return 'alignment';
}

function getAllowlistedEmails(): Set<string> {
  const raw = String(process.env.ELEVATED_TIER_ALLOWLIST_EMAILS || process.env.ADMIN_ELEVATED_ALLOWLIST_EMAILS || '');
  return new Set(
    raw.split(',').map(e => e.trim().toLowerCase()).filter(Boolean)
  );
}

async function getUserUsageThisMonth(userId: string): Promise<number> {
  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

  const { rows } = await pool.query(
    `SELECT COALESCE(SUM(requests), 0) AS used
     FROM usage_daily
     WHERE user_id = $1
       AND date >= $2::date
       AND date < $3::date`,
    [userId, monthStart.toISOString().slice(0, 10), monthEnd.toISOString().slice(0, 10)]
  );

  return Number(rows[0]?.used || 0);
}

export async function usageGate(req: Request, res: Response, next: NextFunction) {
  if (!req.user?.id) {
    return res.status(401).json({ error: 'Unauthorized', code: 'AUTH_REQUIRED' });
  }

  if ((req as any).billingEntitlements) {
    req.currentUsage = Number((req as any).billingEntitlements.usedAudits || 0);
    req.monthlyLimit = Number((req as any).billingEntitlements.auditLimit || 0);
    return next();
  }

  // Allowlisted emails bypass usage limits but still set context for downstream credit gate
  const email = (req.user.email || '').trim().toLowerCase();
  if (email && getAllowlistedEmails().has(email)) {
    const normalizedTier = uiTierFromCanonical((req.user.tier || 'observer') as CanonicalTier | LegacyTier);
    req.monthlyLimit = TIER_LIMITS[normalizedTier].scansPerMonth;
    req.currentUsage = 0;
    return next();
  }

  try {
    const normalizedTier = uiTierFromCanonical((req.user.tier || 'observer') as CanonicalTier | LegacyTier);
    const monthlyLimit = TIER_LIMITS[normalizedTier].scansPerMonth;

    if (monthlyLimit < 0) return next();

    const currentUsage = await getUserUsageThisMonth(req.user.id);
    if (currentUsage < monthlyLimit) {
      req.currentUsage = currentUsage;
      req.monthlyLimit = monthlyLimit;
      return next();
    }

    const packCredits = await getAvailablePackCredits(req.user.id);
    if (packCredits > 0) {
      req.currentUsage = currentUsage;
      req.monthlyLimit = monthlyLimit;
      req.usingPackCredits = true;
      return next();
    }

    const resetAt = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1)).toISOString();
    const suggestedTier = nextUpgradeTier(normalizedTier);
    return res.status(402).json({
      error: 'Audit quota exceeded',
      code: 'QUOTA_EXCEEDED',
      limit: monthlyLimit,
      used: currentUsage,
      resetAt,
      requiredPlan: suggestedTier,
      upgradeUrl: `/pricing?tier=${suggestedTier}#plans`,
      upgrade_cta: normalizedTier === 'observer'
        ? `You've used all ${monthlyLimit} free scans. Try Alignment for ${15} scans/month.`
        : `Upgrade to ${suggestedTier} for more scans and advanced features.`,
      tier: normalizedTier,
      pack_credits_available: 0,
    });
  } catch (error) {
    console.error('[usageGate] failed:', error);
    return res.status(500).json({ error: 'Usage check failed', code: 'USAGE_GATE_FAILED' });
  }
}
