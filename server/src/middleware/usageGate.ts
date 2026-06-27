import type { Request, Response, NextFunction } from 'express';
import { getPool } from '../services/postgresql.js';
import { TIER_LIMITS, PRICING, uiTierFromCanonical } from '@shared/types.js';
import type { CanonicalTier, LegacyTier } from '@shared/types.js';
import { getAvailablePackCredits } from '../services/scanPackCredits.js';
import { logQuotaEvent } from '../services/quotaEnforcement.js';
import { canConsumeAiTokens, nextTierUp } from '../services/policyKernel.js';

const PRICING_BASE_URL = process.env.PRICING_URL ?? 'https://aivis.biz/pricing';

/** Returns the next tier up the ladder. Delegates to policyKernel. */
function nextUpgradeTier(currentTier: string): CanonicalTier {
  return nextTierUp(uiTierFromCanonical(currentTier as CanonicalTier | LegacyTier));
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

  const { rows } = await getPool().query(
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
  const { rows } = await getPool().query(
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

  if (process.env.NODE_ENV === 'test') return next();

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
    const usagePct = monthlyLimit > 0 ? currentUsage / monthlyLimit : 0;

    if (currentUsage < monthlyLimit) {
      req.currentUsage = currentUsage;
      req.monthlyLimit = monthlyLimit;

      // ── Upgrade trigger: soft warnings at 70% and 90% ───────────────────────
      if (usagePct >= 0.9) {
        res.locals.quotaWarning = {
          level: 'critical',
          message: `You've used ${currentUsage} of ${monthlyLimit} audits this month (${Math.round(usagePct * 100)}%). Upgrade now to avoid interruption.`,
          used: currentUsage,
          limit: monthlyLimit,
          pct: Math.round(usagePct * 100),
          upgrade_url: PRICING_BASE_URL,
          suggested_tier: nextUpgradeTier(normalizedTier),
        };
        logQuotaEvent({ userId: req.user.id, metric: 'audits_monthly', action: 'warned_90', plan: normalizedTier, used: currentUsage, limit: monthlyLimit, endpoint: req.path }).catch((e: unknown) => { console.warn('[usageGate] quota log failed:', (e as Error)?.message); });
      } else if (usagePct >= 0.7) {
        res.locals.quotaWarning = {
          level: 'warn',
          message: `You're approaching your monthly limit: ${currentUsage} of ${monthlyLimit} audits used (${Math.round(usagePct * 100)}%).`,
          used: currentUsage,
          limit: monthlyLimit,
          pct: Math.round(usagePct * 100),
          upgrade_url: PRICING_BASE_URL,
          suggested_tier: nextUpgradeTier(normalizedTier),
        };
        logQuotaEvent({ userId: req.user.id, metric: 'audits_monthly', action: 'warned_70', plan: normalizedTier, used: currentUsage, limit: monthlyLimit, endpoint: req.path }).catch((e: unknown) => { console.warn('[usageGate] quota log failed:', (e as Error)?.message); });
      }

      return next();
    }

    const packCredits = await getAvailablePackCredits(req.user.id);
    if (packCredits > 0) {
      req.currentUsage = currentUsage;
      req.monthlyLimit = monthlyLimit;
      req.usingPackCredits = true;
      logQuotaEvent({ userId: req.user.id, metric: 'audits_monthly', action: 'pack_credit', plan: normalizedTier, used: currentUsage, limit: monthlyLimit, endpoint: req.path }).catch((e: unknown) => { console.warn('[usageGate] quota log failed:', (e as Error)?.message); });
      return next();
    }

    const now = new Date();
    const nextMonthMs = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).getTime();
    const resetAt = new Date(nextMonthMs).toISOString();
    const reset_in_seconds = Math.max(0, Math.floor((nextMonthMs - now.getTime()) / 1000));
    const suggestedTier = nextUpgradeTier(normalizedTier);

    // Check daily AI token ceiling via policyKernel. Isolated try/catch: if
    // model_usage_daily is unavailable (pre-migration), we fail open (0 tokens)
    // rather than converting a quota-exceeded 402 into a 500.
    let tokensUsedToday = 0;
    try {
      tokensUsedToday = await getUserAiTokensUsedToday(req.user.id);
    } catch (tokenErr) {
      console.warn('[usageGate] model_usage_daily unavailable, skipping token check:', (tokenErr as Error)?.message);
    }
    const tokenDecision = canConsumeAiTokens({ tier: normalizedTier, aiTokensToday: tokensUsedToday });
    if (!tokenDecision.allowed) {
      const dailyTokenLimit = TIER_LIMITS[normalizedTier as CanonicalTier].dailyAiTokenLimit;
      const tomorrowMidnight = new Date();
      tomorrowMidnight.setUTCDate(tomorrowMidnight.getUTCDate() + 1);
      tomorrowMidnight.setUTCHours(0, 0, 0, 0);
      return res.status(429).json({
        error: 'Daily AI token limit exceeded',
        code: 'AI_TOKEN_LIMIT_EXCEEDED',
        tokens_limit: dailyTokenLimit,
        tokens_used_today: tokensUsedToday,
        reset_at: tomorrowMidnight.toISOString(),
        requiredPlan: suggestedTier,
        upgrade_cta: `Your tier (${normalizedTier}) allows ${dailyTokenLimit.toLocaleString()} AI tokens/day. You've used ${tokensUsedToday.toLocaleString()} today. Upgrade to increase your limit.`,
      });
    }

    logQuotaEvent({ userId: req.user.id, metric: 'audits_monthly', action: 'blocked', plan: normalizedTier, used: currentUsage, limit: monthlyLimit, endpoint: req.path }).catch((e: unknown) => { console.warn('[usageGate] quota log failed:', (e as Error)?.message); });

    return res.status(402).json({
      error: 'QUOTA_EXCEEDED',
      code: 'QUOTA_EXCEEDED',
      metric: 'audits_monthly',
      limit: monthlyLimit,
      used: currentUsage,
      reset_in_seconds,
      reset_at: resetAt,
      plan: normalizedTier,
      upgrade_url: `${PRICING_BASE_URL}?tier=${suggestedTier}#plans`,
      upgrade_cta: buildUpgradeCta(normalizedTier, monthlyLimit, suggestedTier),
      pack_credits_available: 0,
    });
  } catch (error) {
    console.error('[usageGate] failed:', error);
    return res.status(500).json({ error: 'Usage check failed', code: 'USAGE_GATE_FAILED' });
  }
}
