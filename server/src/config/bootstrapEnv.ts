/**
 * bootstrapEnv.ts — process-boundary environment normalization.
 *
 * MUST be the first thing that runs in every entry point (server + workers),
 * before any module that reads process.env at import time is loaded.
 *
 * Why this exists:
 *   Railway provisions the OpenRouter key as `OPENROUTER_API_KEY`, but ~26
 *   call sites across the server historically read the legacy name
 *   `OPEN_ROUTER_API_KEY` (with an underscore) WITHOUT a fallback. On Railway
 *   that name is unset, so those reads silently resolved to '' — the audit
 *   worker, citation measurement, parallel audit, and the /analyze controller
 *   were all running keyless and degrading quietly (citation_tests sat empty
 *   from March). Patching every site invites missing the next one.
 *
 *   The correct fix is a single normalization at the boundary: whichever name
 *   the environment provides, mirror it onto the other so EVERY historical read
 *   resolves regardless of spelling. New code should prefer OPENROUTER_API_KEY.
 *
 * This module loads dotenv first (no-op on Railway where vars are injected
 * directly), then performs the bidirectional alias. Importing it has the side
 * effect of normalization; there is nothing to call.
 */
import 'dotenv/config';

/** Mirror a value across two env names so reads of either resolve. */
function aliasEnv(canonical: string, legacy: string): void {
  const canonicalVal = process.env[canonical];
  const legacyVal = process.env[legacy];
  if (canonicalVal && !legacyVal) {
    process.env[legacy] = canonicalVal;
  } else if (legacyVal && !canonicalVal) {
    process.env[canonical] = legacyVal;
  }
}

// OpenRouter key: Railway uses OPENROUTER_API_KEY; legacy code uses OPEN_ROUTER_API_KEY.
aliasEnv('OPENROUTER_API_KEY', 'OPEN_ROUTER_API_KEY');

export {};
