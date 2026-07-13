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
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { currentDir } from '../utils/runtimePaths.js';
// Prefer a local .env.local file when present (developer-friendly). Fall back
// to standard .env if not found. This mirrors common frameworks and keeps
// repository .env sanitized while allowing local overrides.
// ESM-compatible __dirname replacement
const __filename = fileURLToPath(import.meta.url);
const __dirname = currentDir(import.meta.url);
const candidates = [
  path.resolve(process.cwd(), '.env.local'),
  path.resolve(process.cwd(), 'server', '.env.local'),
  path.resolve(__dirname, '..', '.env.local'),
  path.resolve(process.cwd(), '.env'),
];
let loaded = false;
for (const p of candidates) {
  try {
    if (fs.existsSync(p)) {
      dotenv.config({ path: p });
      // eslint-disable-next-line no-console
      console.log(`[bootstrapEnv] loaded env from ${p}`);
      loaded = true;
      break;
    }
  } catch (e) {
    // ignore and continue
  }
}
if (!loaded) {
  dotenv.config();
}

/**
 * Mirror a value across two env names so reads of either resolve.
 * `primary` is the name new/most code prefers; `alt` is the other spelling
 * (a legacy name, a provider's conventional name, or a platform-fronted name).
 * Whichever is set is copied to the empty one. If both are set, both are kept
 * (no clobber) — the operator's explicit values win.
 */
function aliasEnv(primary: string, alt: string): void {
  const primaryVal = process.env[primary];
  const altVal = process.env[alt];
  if (primaryVal && !altVal) {
    process.env[alt] = primaryVal;
  } else if (altVal && !primaryVal) {
    process.env[primary] = altVal;
  }
}

// ── Env name aliases ──────────────────────────────────────────────────────────
// Each pair reconciles two spellings of the SAME secret/config so a read of
// either resolves regardless of which one the environment (Railway, .env, CI)
// actually provides. This is the single boundary; do NOT re-patch call sites.

// OpenRouter: Railway uses the no-underscore spelling; legacy code the underscore.
aliasEnv('OPENROUTER_API_KEY', 'OPEN_ROUTER_API_KEY');
// Scoring model + OpenRouter attribution headers are split across the two
// spellings too (lib/llm.ts reads OPEN_ROUTER_*, server.ts reads OPENROUTER_*).
// Without this, setting OPENROUTER_MODEL on Railway leaves lib/llm.ts on its
// hardcoded fallback model — a silent scoring-quality regression.
aliasEnv('OPENROUTER_MODEL', 'OPEN_ROUTER_MODEL');
aliasEnv('OPENROUTER_SITE_URL', 'OPEN_ROUTER_SITE_URL');
aliasEnv('OPENROUTER_APP_NAME', 'OPEN_ROUTER_APP_NAME');

// Anthropic: the provider's conventional name is ANTHROPIC_API_KEY, but several
// code paths (config/aiProviders.ts, auditLangGraph.ts) read only CLAUDE_API_KEY
// with no fallback. Reconcile so either spelling works.
aliasEnv('CLAUDE_API_KEY', 'ANTHROPIC_API_KEY');

// Redis: Railway's Redis plugin fronts REDISHOST/REDISPORT/REDISPASSWORD
// (no underscore) plus REDIS_URL. Most code uses REDIS_URL (fine), but the
// discrete-host fallback path (infra/redis.ts) reads REDIS_HOST/REDIS_PORT.
// Copy the platform-fronted names onto the underscore spellings so that path
// is not silently dead when only the plugin vars are present.
aliasEnv('REDIS_HOST', 'REDISHOST');
aliasEnv('REDIS_PORT', 'REDISPORT');
aliasEnv('REDIS_PASSWORD', 'REDISPASSWORD');

// You.com Search API: structured JSON results for niche discovery.
// Set SEARCH_API_KEY on Railway to enable; Bing HTML is the last-resort fallback.

// ── Optional but warn-if-absent ───────────────────────────────────────────────

// DATAFORSEO_LOGIN + DATAFORSEO_PASSWORD — paid backlink authority signal for starter+ tiers.
// Without both, DataForSEO is skipped; free Geekflare search fallback is used instead.
if (!process.env.DATAFORSEO_LOGIN || !process.env.DATAFORSEO_PASSWORD) {
  console.warn('[bootstrapEnv] DATAFORSEO_LOGIN/DATAFORSEO_PASSWORD not set — backlink signals will use free fallback only');
}

// GOOGLE_KG_KEY — Google Knowledge Graph entity linking in externalEntityLinkingService.ts.
// Without it the google_kg source is silently skipped during entity linking.
if (!process.env.GOOGLE_KG_KEY) {
  console.warn('[bootstrapEnv] GOOGLE_KG_KEY not set — Google Knowledge Graph entity linking will be skipped');
}

// JWT_SECRET — required for self-issued A2A identity assertions (a2aOAuthRoutes.ts).
// Without it, any /agent/identity or /oauth2/token request using HS256 throws at runtime.
if (!process.env.JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    console.error('[bootstrapEnv] FATAL: JWT_SECRET must be set in production');
    process.exit(1);
  }
  console.warn('[bootstrapEnv] JWT_SECRET not set — A2A agent identity assertions (HS256) will fail at runtime');
}

// A2A issuer/audience config — used in a2aOAuthRoutes.ts for agent JWT verification.
if (!process.env.A2A_OWN_ISSUER) {
  console.warn('[bootstrapEnv] A2A_OWN_ISSUER not set — A2A agent JWT issuer will fall back to hardcoded default');
}

export { };
