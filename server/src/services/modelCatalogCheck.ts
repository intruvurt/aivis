/**
 * modelCatalogCheck.ts — boot-time check that the OpenRouter model IDs this
 * server is configured to call still exist.
 *
 * On 15 Dec 2026, 45 model IDs referenced in the code were missing from
 * OpenRouter's catalog (see config/retiredModels.ts). Nothing reported it: each
 * call failed, the caller fell through its chain, and users got template
 * fallbacks. This check logs one line at boot naming any configured ID that is
 * not listed, so the next retirement shows up in the deploy logs.
 *
 * Read-only, non-blocking, never throws. Uses the public catalog endpoint
 * (no API key is sent).
 */
import { aiModels, FREE_PROVIDERS } from './aiProviders.js';
import { MODEL_FALLBACK_CHAINS } from '../config/aiFallbacks.js';
import { RUNTIME_MODEL_PROFILE } from '../config/runtimeModelProfile.js';
import { OPENROUTER_EQUIVALENTS } from '../lib/openRouterChat.js';
import { QUERY_GEN_PAID_FALLBACKS } from './queryGenerator.js';
import { RETIRED_MODEL_REPLACEMENTS } from '../config/retiredModels.js';

const CATALOG_URL = 'https://openrouter.ai/api/v1/models';

/** Every OpenRouter chat model ID the main runtime paths are configured with. */
export function configuredChatModelIds(): string[] {
  const ids = new Set<string>();
  const add = (v: unknown) => {
    const s = String(v || '').trim();
    if (s && s.includes('/') && !s.startsWith('~')) ids.add(s);
  };
  Object.values(aiModels).forEach(add);
  FREE_PROVIDERS.forEach((p) => add(p.model));
  Object.values(MODEL_FALLBACK_CHAINS).flat().forEach(add);
  const { promptVersion: _pv, ...profileModels } = RUNTIME_MODEL_PROFILE as unknown as Record<string, string>;
  Object.values(profileModels).forEach(add);
  Object.values(OPENROUTER_EQUIVALENTS).forEach(add);
  QUERY_GEN_PAID_FALLBACKS.forEach(add);
  Object.values(RETIRED_MODEL_REPLACEMENTS).forEach(add);
  return [...ids].sort();
}

/** IDs from `configured` that are not in the catalog id list. */
export function findMissingModelIds(configured: string[], catalogIds: Iterable<string>): string[] {
  const listed = new Set(catalogIds);
  return configured.filter((id) => !listed.has(id));
}

export async function checkConfiguredModelsAgainstCatalog(
  fetchImpl: typeof fetch = fetch,
): Promise<{ checked: number; missing: string[] } | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    const res = await fetchImpl(CATALOG_URL, { signal: controller.signal }).finally(() => clearTimeout(timer));
    if (!res.ok) {
      console.warn(`[ModelCatalog] catalog check skipped: HTTP ${res.status}`);
      return null;
    }
    const body = (await res.json()) as { data?: Array<{ id?: string }> };
    const catalogIds = (body.data || []).map((m) => String(m?.id || '')).filter(Boolean);
    if (catalogIds.length === 0) {
      console.warn('[ModelCatalog] catalog check skipped: empty catalog');
      return null;
    }
    const configured = configuredChatModelIds();
    const missing = findMissingModelIds(configured, catalogIds);
    if (missing.length > 0) {
      console.error(
        `[ModelCatalog] ${missing.length} of ${configured.length} configured models are not on OpenRouter: ${missing.join(', ')}`,
      );
    } else {
      console.log(`[ModelCatalog] all ${configured.length} configured models are listed on OpenRouter`);
    }
    return { checked: configured.length, missing };
  } catch (err: any) {
    console.warn(`[ModelCatalog] catalog check skipped: ${err?.message || err}`);
    return null;
  }
}
