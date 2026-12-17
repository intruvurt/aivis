/**
 * Citation test limits during the Alignment free trial.
 *
 * Product rule (owner, 17 Dec 2026):
 *   - Citation testing starts at Alignment (not Starter).
 *   - While an Alignment free trial is running, a user may run at most
 *     2 citation tests in any 7-day window and 4 in total for the trial.
 *   - Once the paid subscription is confirmed, the tier's normal monthly
 *     maximum (TIER_LIMITS[tier].maxCitationTestsPerMonth) applies instead.
 *
 * A trial is detected from users.trial_ends_at being in the future. Long-lived
 * grants (for example the owner account's 10-year trial_ends_at), admins and
 * accounts already marked trial_converted are not treated as trials.
 *
 * Only citation tests a user starts count. Tests the audit pipeline creates on
 * its own (query_source 'audit_probe' and 'multi_model_deterministic') do not.
 */

import { getPool } from './postgresql.js';

export const TRIAL_CITATION_TESTS_PER_WEEK = 2;
export const TRIAL_CITATION_TESTS_TOTAL = 4;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const TRIAL_DAYS = 14;
/** A trial_ends_at further out than this is a grant, not a free trial. */
const MAX_TRIAL_HORIZON_MS = 31 * 24 * 60 * 60 * 1000;

/** query_source values written by the audit pipeline, not by a user. */
export const AUTOMATIC_CITATION_TEST_SOURCES = ['audit_probe', 'multi_model_deterministic'] as const;

export interface TrialUserFields {
  role?: string | null;
  trial_ends_at?: string | Date | null;
  trial_started_at?: string | Date | null;
  trial_converted?: boolean | null;
}

export function isCitationTrialUser(user: TrialUserFields | null | undefined, now: Date = new Date()): boolean {
  if (!user || !user.trial_ends_at) return false;
  if (String(user.role || '').toLowerCase() === 'admin') return false;
  if (user.trial_converted) return false;
  const endsAt = new Date(user.trial_ends_at).getTime();
  if (!Number.isFinite(endsAt)) return false;
  const remaining = endsAt - now.getTime();
  return remaining > 0 && remaining <= MAX_TRIAL_HORIZON_MS;
}

export function trialStart(user: TrialUserFields): Date {
  if (user.trial_started_at) {
    const started = new Date(user.trial_started_at);
    if (Number.isFinite(started.getTime())) return started;
  }
  // Stripe trials do not write trial_started_at; derive it from the 14-day length.
  return new Date(new Date(user.trial_ends_at as any).getTime() - TRIAL_DAYS * 24 * 60 * 60 * 1000);
}

export interface TrialQuotaDecision {
  allowed: boolean;
  trial: boolean;
  usedThisWeek?: number;
  usedTotal?: number;
  weeklyLimit?: number;
  totalLimit?: number;
  code?: 'TRIAL_WEEKLY_CITATION_LIMIT' | 'TRIAL_CITATION_LIMIT';
  error?: string;
}

/** Pure decision, exported for tests. */
export function decideTrialQuota(usedThisWeek: number, usedTotal: number): TrialQuotaDecision {
  const base = {
    trial: true,
    usedThisWeek,
    usedTotal,
    weeklyLimit: TRIAL_CITATION_TESTS_PER_WEEK,
    totalLimit: TRIAL_CITATION_TESTS_TOTAL,
  };
  if (usedTotal >= TRIAL_CITATION_TESTS_TOTAL) {
    return {
      ...base,
      allowed: false,
      code: 'TRIAL_CITATION_LIMIT',
      error: `Your Alignment free trial includes ${TRIAL_CITATION_TESTS_TOTAL} citation tests and you have used them all. Your plan's full citation test allowance starts once your subscription is paid.`,
    };
  }
  if (usedThisWeek >= TRIAL_CITATION_TESTS_PER_WEEK) {
    return {
      ...base,
      allowed: false,
      code: 'TRIAL_WEEKLY_CITATION_LIMIT',
      error: `During the Alignment free trial you can run ${TRIAL_CITATION_TESTS_PER_WEEK} citation tests per week. Try again in a few days, or start your paid subscription for the full allowance.`,
    };
  }
  return { ...base, allowed: true };
}

/**
 * Checks the trial citation quota for a user. Non-trial users are always
 * allowed here (their monthly tier cap is enforced elsewhere).
 */
export async function checkCitationTrialQuota(userId: string, now: Date = new Date()): Promise<TrialQuotaDecision> {
  const pool = getPool();
  const { rows } = await pool.query<TrialUserFields>(
    `SELECT role, trial_ends_at, trial_started_at, trial_converted FROM users WHERE id = $1`,
    [userId],
  );
  const user = rows[0];
  if (!isCitationTrialUser(user, now)) return { allowed: true, trial: false };

  const since = trialStart(user);
  const weekAgo = new Date(now.getTime() - WEEK_MS);
  const { rows: counts } = await pool.query<{ total: string; week: string }>(
    `SELECT COUNT(*) AS total,
            COUNT(*) FILTER (WHERE created_at >= $3) AS week
       FROM citation_tests
      WHERE user_id = $1
        AND created_at >= $2
        AND COALESCE(query_source, '') <> ALL($4::text[])`,
    [userId, since.toISOString(), weekAgo.toISOString(), [...AUTOMATIC_CITATION_TEST_SOURCES]],
  );
  const usedTotal = parseInt(counts[0]?.total ?? '0', 10) || 0;
  const usedThisWeek = parseInt(counts[0]?.week ?? '0', 10) || 0;
  return decideTrialQuota(usedThisWeek, usedTotal);
}
