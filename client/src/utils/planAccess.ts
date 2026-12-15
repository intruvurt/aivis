import { meetsMinimumTier } from '@aivis/shared-types';

type TierArg = Parameters<typeof meetsMinimumTier>[0];
type RequiredArg = Parameters<typeof meetsMinimumTier>[1];

/**
 * Page and nav access for subscription features.
 *
 * ScoreFix is a one-time product off the subscription ladder (owner decision,
 * 15 Dec 2026). TIER_HIERARCHY ranks 'scorefix' above Agency, so
 * meetsMinimumTier showed ScoreFix-only accounts every subscription page, but
 * the ScoreFix plan has none of the subscription billing features, so the
 * APIs behind those pages returned 403. A ScoreFix-only account now gets
 * Observer access to subscription pages, plus ScoreFix itself.
 *
 * Server gates are unchanged: they still let 'scorefix' through where the
 * ScoreFix product needs it (generate-fix, MCP ScoreFix tools).
 */
export function hasPlanAccess(tier: string | null | undefined, required: RequiredArg): boolean {
  const t = String(tier || 'observer').toLowerCase();
  if (required === 'scorefix') return t === 'scorefix';
  if (t === 'scorefix') return meetsMinimumTier('observer', required);
  return meetsMinimumTier(t as TierArg, required);
}

/** Nav items a ScoreFix-only account keeps, whatever their minTier says. */
export const SCOREFIX_ACCOUNT_ROUTES: ReadonlySet<string> = new Set(['/app/score-fix', '/app/mcp']);
