/**
 * platformEntityGuard.ts — Law 7 platform/user separation boundary.
 *
 * AiVIS maintains canonical entity resolution for TWO distinct populations:
 *   1. The platform itself (aivis.biz as a business/entity) — internal,
 *      dogfood, brand-integrity, and self-audit data.
 *   2. Users of the platform (their own audited entities) — the product.
 *
 * Hard rule (per product owner): "what is for the platform is for the platform,
 * not users' eyes or concern." Platform-owned entity-resolution data must never
 * be combined with user data nor surfaced in any user-facing UI/API response.
 *
 * This module is the single source of truth for that boundary. It is a pure,
 * dependency-light predicate layer — no DB, no env-time side effects — so it can
 * be applied at every user-facing read surface cheaply.
 *
 * Identity model: entity IDs are deterministic `ent-{normalizedDomain}` (see
 * entityService.resolveEntity), so a domain denylist fully determines platform
 * ownership without a schema change.
 */

/**
 * Domains owned by the AiVIS platform itself. Any entity resolved to one of
 * these (or a subdomain of one) is platform-internal, not a user entity.
 * Extend via PLATFORM_OWNED_DOMAINS env (comma-separated) for ops flexibility.
 */
const STATIC_PLATFORM_DOMAINS: readonly string[] = [
  'aivis.biz',
  'api.aivis.biz',
  'www.aivis.biz',
];

function envPlatformDomains(): string[] {
  return String(process.env.PLATFORM_OWNED_DOMAINS || '')
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^www\./, ''))
    .filter(Boolean);
}

/** Normalize a domain for comparison (lowercase, strip leading www.). */
function normalizeDomain(domain: string | null | undefined): string {
  return String(domain || '').trim().toLowerCase().replace(/^www\./, '');
}

/** The full set of platform-owned base domains (static + env), normalized. */
export function platformDomains(): Set<string> {
  const set = new Set<string>();
  for (const d of STATIC_PLATFORM_DOMAINS) set.add(normalizeDomain(d));
  for (const d of envPlatformDomains()) set.add(d);
  return set;
}

/** True if the given domain is, or is a subdomain of, a platform-owned domain. */
export function isPlatformDomain(domain: string | null | undefined): boolean {
  const candidate = normalizeDomain(domain);
  if (!candidate) return false;
  for (const base of platformDomains()) {
    if (candidate === base || candidate.endsWith(`.${base}`)) return true;
  }
  return false;
}

/** True if the given entity id (`ent-{domain}`) resolves to a platform domain. */
export function isPlatformEntityId(entityId: string | null | undefined): boolean {
  const id = String(entityId || '');
  if (!id.startsWith('ent-')) return false;
  return isPlatformDomain(id.slice('ent-'.length));
}

/**
 * Minimal shape every entity-ish record exposes for the boundary check.
 * We accept either an explicit domain or a derivable id.
 */
export interface PlatformGuardable {
  id?: string | null;
  entity_id?: string | null;
  domain?: string | null;
}

/** True if a record belongs to the platform (by id or domain). */
export function isPlatformEntity(record: PlatformGuardable): boolean {
  return (
    isPlatformEntityId(record.id) ||
    isPlatformEntityId(record.entity_id) ||
    isPlatformDomain(record.domain)
  );
}

/**
 * Strip platform-owned entities from a list destined for a user-facing
 * response. Use at every read surface that returns entities to non-platform
 * callers. Pure; returns a new array.
 */
export function filterPlatformEntities<T extends PlatformGuardable>(records: T[]): T[] {
  if (!Array.isArray(records)) return records;
  return records.filter((r) => !isPlatformEntity(r));
}
