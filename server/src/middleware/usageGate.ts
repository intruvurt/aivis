import type { Request, Response, NextFunction } from 'express';
import { pool } from '../services/postgresql.js';
import { TIER_LIMITS, PRICING, uiTierFromCanonical } from '@shared/types.js';
import type { CanonicalTier, LegacyTier } from '@shared/types.js';
import { getAvailablePackCredits } from '../services/scanPackCredits.js';

// Tier upgrade ladder — observer → starter → alignment → signal → scorefix → agency
const UPGRADE_LADDER: CanonicalTier[] = ['observer', 'starter', 'alignment', 'signal', 'scorefix', 'agency'];

// Daily AI token limits per tier (protects against runaway costs)
const DAILY_AI_TOKEN_LIMITS: Record<CanonicalTier, number> = {
  observer: 50_000,        // minimal free tier
  starter: 500_000,        // 500K tokens/day
  alignment: 2_000_000,    // 2M tokens/day
  signal: 5_000_000,       // 5M tokens/day
  scorefix: 15_000_000,    // 15M tokens/day
  agency: -1,              // unlimited
};

/** Returns the next tier up the ladder. Never falls off the end. */
function nextUpgradeTier(currentTier: string): CanonicalTier {
  const idx = UPGRADE_LADDER.indexOf(currentTier.toLowerCase() as CanonicalTier);
  if (idx >= 0 && idx < UPGRADE_LADDER.length - 1) return UPGRADE_LADDER[idx + 1];
  return 'alignment'; // safe default for unknown/already-top tiers
}

/**
 * Build a human-readable upgrade CTA sourced from the canonical PRICING object.
 * Scan counts are read from PRICING, not hardcoded — no drift possible.
 */
function buildUpgradeCta(currentTier: string, currentLimit: number, suggestedTier: CanonicalTier): string {
  const targetPricing = PRICING[suggestedTier as keyof typeof PRICING];
  const targetScans = targetPricing?.limits?.scans;
  const targetPrice = (targetPricing as any)?.billing?.monthly;

  const scansLabel = typeof targetScans === 'number' ? `${targetScans} scans/month` : 'more scans';
  const priceLabel = typeof targetPrice === 'number' && targetPrice > 0 ? ` ($${targetPrice}/mo)` : '';
  const tierLabel = suggestedTier.charAt(0).toUpperCase() + suggestedTier.slice(1);

  if (currentTier === 'observer') {
    return `You've used all ${currentLimit} free scans. Upgrade to ${tierLabel}${priceLabel} for ${scansLabel}.`;
  }
  return `Quota reached (${currentLimit} scans/month). Upgrade to ${tierLabel}${priceLabel} for ${scansLabel}.`;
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

/** Check daily AI token usage from model_usage_daily table. */
async function getUserAiTokensUsedToday(userId: string): Promise<number> {
  const today = new Date().toISOString().slice(0, 10);
  const { rows } = await pool.query(
    `SELECT COALESCE(SUM(tokens_total), 0) AS tokens_used
     FROM model_usage_daily
     WHERE user_id = $1 AND day = $2::date`,
    [userId, today]
  );
  return Number(rows[0]?.tokens_used || 0);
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

    // Check daily AI token ceiling (protects against runaway costs)
    // TODO: Re-enable after verifying getUserAiTokensUsedToday() query doesn't block audits
    // const dailyTokenLimit = DAILY_AI_TOKEN_LIMITS[(normalizedTier as CanonicalTier)] ?? DAILY_AI_TOKEN_LIMITS.observer;
    // if (dailyTokenLimit > 0) {
    //   const tokensUsedToday = await getUserAiTokensUsedToday(req.user.id);
    //   if (tokensUsedToday >= dailyTokenLimit) {
    //     const tomorrowMidnight = new Date();
    //     tomorrowMidnight.setUTCDate(tomorrowMidnight.getUTCDate() + 1);
    //     tomorrowMidnight.setUTCHours(0, 0, 0, 0);
    //     return res.status(429).json({
    //       error: 'Daily AI token limit exceeded',
    //       code: 'AI_TOKEN_LIMIT_EXCEEDED',
    //       tokens_limit: dailyTokenLimit,
    //       tokens_used_today: tokensUsedToday,
    //       reset_at: tomorrowMidnight.toISOString(),
    //       requiredPlan: suggestedTier,
    //       upgrade_cta: `Your tier (${normalizedTier}) allows ${dailyTokenLimit.toLocaleString()} AI tokens/day. You've used ${tokensUsedToday.toLocaleString()} today. Upgrade to increase your limit.`,
    //     });
    //   }
    // }

    return res.status(402).json({
      error: 'Audit quota exceeded',
      code: 'QUOTA_EXCEEDED',
      limit: monthlyLimit,
      used: currentUsage,
      resetAt,
      requiredPlan: suggestedTier,
      upgradeUrl: `/pricing?tier=${suggestedTier}#plans`,
      upgrade_cta: buildUpgradeCta(normalizedTier, monthlyLimit, suggestedTier),
      tier: normalizedTier,
      pack_credits_available: 0,
    });
  } catch (error) {
    console.error('[usageGate] failed:', error);
    return res.status(500).json({ error: 'Usage check failed', code: 'USAGE_GATE_FAILED' });
  }
}
