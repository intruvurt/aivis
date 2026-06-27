/**
 * policyKernel.ts — thin, pure-function policy layer.
 *
 * Single authoritative answer to "can this tenant perform this action?"
 * No DB, no Express, no side-effects. All callers (usageGate, featureGate,
 * citationVerification controller) delegate the decision here so drift
 * between enforcement points is structurally impossible.
 *
 * Reads exclusively from TIER_LIMITS (shared/types.ts) — the canonical
 * source of truth for all tier entitlements.
 */

import {
  TIER_LIMITS,
  TRIAL_LIMIT_MODIFIER,
  meetsMinimumTier,
  uiTierFromCanonical,
  type CanonicalTier,
  type LegacyTier,
} from '@shared/types.js';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface PolicyContext {
  /** Raw tier string from req.user.tier — normalized internally. */
  tier: string;
  /** Scan count consumed this calendar month. */
  scansThisMonth?: number;
  /** AI tokens consumed today (UTC). */
  aiTokensToday?: number;
  /** When true, TRIAL_LIMIT_MODIFIER (0.5) is applied to numeric quota limits. */
  isTrialing?: boolean;
  /** Allowlisted emails bypass quota limits entirely. */
  isAllowlisted?: boolean;
}

export interface PolicyDecision {
  allowed: boolean;
  /** Human-readable reason for logs / upgrade CTAs. */
  reason?: string;
  /** Machine-readable code for API responses. */
  code?: string;
  /** Suggested upgrade tier when blocked. */
  suggestedTier?: CanonicalTier;
  /** Effective limit that applies (after trial modifier). */
  effectiveLimit?: number;
}

// ─── Tier normalization (internal) ───────────────────────────────────────────

function normalizeTier(raw: string): CanonicalTier {
  return uiTierFromCanonical(raw as CanonicalTier | LegacyTier);
}

// ─── Upgrade ladder ───────────────────────────────────────────────────────────

const UPGRADE_LADDER: CanonicalTier[] = [
  'observer', 'starter', 'alignment', 'signal', 'agency', 'scorefix',
];

/** Returns the next tier up. Returns the current tier when already at the top. */
export function nextTierUp(tier: CanonicalTier): CanonicalTier {
  const idx = UPGRADE_LADDER.indexOf(tier);
  if (idx >= 0 && idx < UPGRADE_LADDER.length - 1) return UPGRADE_LADDER[idx + 1];
  return tier; // already at top — no upgrade path; callers must handle this
}

// ─── Core policy checks ──────────────────────────────────────────────────────

/**
 * Can the tenant run a new scan (monthly quota check)?
 * Pass `scansThisMonth` from the DB; this function is pure.
 * Trial users get TRIAL_LIMIT_MODIFIER applied (0.5 × scansPerMonth, min 1).
 */
export function canScan(ctx: PolicyContext): PolicyDecision {
  if (ctx.isAllowlisted) return { allowed: true };
  const tier = normalizeTier(ctx.tier);
  const limits = TIER_LIMITS[tier];
  const rawLimit = limits.scansPerMonth;
  if (rawLimit === -1) return { allowed: true };

  const effectiveLimit = ctx.isTrialing
    ? Math.max(1, Math.floor(rawLimit * TRIAL_LIMIT_MODIFIER))
    : rawLimit;

  const used = ctx.scansThisMonth ?? 0;
  if (used < effectiveLimit) return { allowed: true, effectiveLimit };

  const suggested = nextTierUp(tier);
  return {
    allowed: false,
    code: 'QUOTA_EXCEEDED',
    reason: `Monthly scan quota reached (${used}/${effectiveLimit}).`,
    suggestedTier: suggested,
    effectiveLimit,
  };
}

/**
 * Can the tenant consume more AI tokens today?
 * Pass `aiTokensToday` from model_usage_daily; this function is pure.
 */
export function canConsumeAiTokens(ctx: PolicyContext): PolicyDecision {
  if (ctx.isAllowlisted) return { allowed: true };
  const tier = normalizeTier(ctx.tier);
  const limit = TIER_LIMITS[tier].dailyAiTokenLimit;
  if (limit === -1) return { allowed: true };

  const used = ctx.aiTokensToday ?? 0;
  if (used < limit) return { allowed: true, effectiveLimit: limit };

  const suggested = nextTierUp(tier);
  return {
    allowed: false,
    code: 'AI_TOKEN_LIMIT_EXCEEDED',
    reason: `Daily AI token limit reached (${used.toLocaleString()}/${limit.toLocaleString()}).`,
    suggestedTier: suggested,
    effectiveLimit: limit,
  };
}

/**
 * Can the tenant access citation verification at a given level?
 * Levels 1-4 all require alignment+. Level 4 is real AI probing.
 * The /verify route is already guarded by requireAlignmentOrHigher, so
 * levels 1-3 are defense-in-depth here. Level 4 is the primary enforcement.
 */
export function canVerifyCitationAtLevel(
  level: 1 | 2 | 3 | 4,
  ctx: Pick<PolicyContext, 'tier'>,
): PolicyDecision {
  const tier = normalizeTier(ctx.tier);
  const minimumTier: CanonicalTier = 'alignment'; // all levels require alignment+; real AI probing included
  // tier is already CanonicalTier after normalizeTier — no re-widening cast needed
  if (meetsMinimumTier(tier, minimumTier)) return { allowed: true };
  return {
    allowed: false,
    code: 'FEATURE_LOCKED',
    reason: `Citation verification level ${level} requires the ${minimumTier} plan or above.`,
    suggestedTier: minimumTier,
  };
}

/**
 * Filter a requested levels array to only those the tenant is allowed to run.
 * Returns the intersection — callers must guard against an empty result.
 */
export function allowedCitationLevels(
  requested: Array<1 | 2 | 3 | 4>,
  ctx: Pick<PolicyContext, 'tier'>,
): Array<1 | 2 | 3 | 4> {
  return requested.filter(l => canVerifyCitationAtLevel(l, ctx).allowed);
}

// ─── Unified action gate — replaces scattered tier === 'X' comparisons ────────
//
// Actions are the canonical verbs used across routes, workers, and the queue.
// Each entry declares the minimum tier required. Routes call canDo() instead of
// comparing tier strings directly.
//
// Extending this: add the action key and its minimum tier. Nothing else changes.

export type PolicyAction =
  | 'audit.run'
  | 'audit.force_refresh'
  | 'competitor.compare'
  | 'citation.test'
  | 'citation.verify.level_1'
  | 'citation.verify.level_2'
  | 'citation.verify.level_3'
  | 'citation.verify.level_4'
  | 'report.export'
  | 'report.history'
  | 'report.share'
  | 'api.access'
  | 'mcp.tool'
  | 'pr.create'
  | 'pr.autofix'
  | 'schema.patch'
  | 'simulation.triple_check'
  | 'simulation.multi_model'
  | 'agency.dashboard'
  | 'scorefix.batch'
  | 'scorefix.continuous';

const ACTION_MINIMUM_TIER: Readonly<Record<PolicyAction, CanonicalTier>> = {
  'audit.run':                 'observer',
  'audit.force_refresh':       'alignment',
  'competitor.compare':        'alignment',
  'citation.test':             'alignment',
  'citation.verify.level_1':   'alignment',
  'citation.verify.level_2':   'alignment',
  'citation.verify.level_3':   'alignment',
  'citation.verify.level_4':   'alignment',
  'report.export':             'starter',
  'report.history':            'alignment',
  'report.share':              'starter',
  'api.access':                'alignment', // matches TIER_LIMITS: alignment has hasApiAccess:true + maxApiRequestsPerMonth:500
  'mcp.tool':                  'alignment',
  'pr.create':                 'alignment',
  'pr.autofix':                'agency',
  'schema.patch':              'agency',
  'simulation.triple_check':   'signal',
  'simulation.multi_model':    'signal',
  'agency.dashboard':          'agency',
  'scorefix.batch':            'scorefix',
  'scorefix.continuous':       'scorefix',
};

/**
 * Universal policy gate. Routes call this instead of comparing tier strings.
 *
 * @example
 *   const decision = canDo('citation.test', { tier: req.user.tier });
 *   if (!decision.allowed) return res.status(403).json(decision);
 */
export function canDo(
  action: PolicyAction,
  ctx: Pick<PolicyContext, 'tier' | 'isAllowlisted'>,
): PolicyDecision {
  if (ctx.isAllowlisted) return { allowed: true };
  const tier = normalizeTier(ctx.tier);
  const requiredTier = ACTION_MINIMUM_TIER[action];
  if (meetsMinimumTier(tier, requiredTier)) return { allowed: true };
  return {
    allowed: false,
    code: 'FEATURE_LOCKED',
    reason: `${action} requires the ${requiredTier} plan or above.`,
    suggestedTier: requiredTier,
  };
}

// ─── Queue priority — single source of truth for tier → queue priority ────────
//
// Workers and the queue scheduler derive priority from this table.
// BullMQ priority: lower number = higher priority (1 = highest).

export type QueuePriority = 1 | 2 | 3 | 4;

const TIER_QUEUE_PRIORITY: Readonly<Record<CanonicalTier, QueuePriority>> = {
  scorefix:  1, // highest — paid one-time commitment
  agency:    1,
  signal:    2,
  alignment: 3,
  starter:   3,
  observer:  4, // lowest — free tier
};

/**
 * Returns the BullMQ job priority for a given tenant tier.
 * Use this in every enqueueAuditJob / enqueueCitationJob call.
 * Lower number = higher priority in BullMQ.
 */
export function queuePriorityForTier(tier: string): QueuePriority {
  const normalized = normalizeTier(tier);
  return TIER_QUEUE_PRIORITY[normalized] ?? 4;
}
