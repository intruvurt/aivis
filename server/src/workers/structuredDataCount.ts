/**
 * Parsed JSON-LD entity count from the scraper. StructuredData exposes
 * `jsonLdCount`, not `items`; reading `items` always gave 0, so every audit
 * scored entity identity as absent (live stripe.com audit, 18 Dec 2026: entity 0).
 */
export function structuredDataCount(sd: unknown): number {
  const s = (sd || {}) as { jsonLdCount?: unknown; items?: unknown };
  if (Array.isArray(s.items)) return s.items.length;
  const n = Number(s.jsonLdCount ?? 0);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}
