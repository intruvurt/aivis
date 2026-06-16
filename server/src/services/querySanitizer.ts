/**
 * querySanitizer.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Preflight gate: every generated query must pass before reaching the tester.
 *
 * Rejects / repairs:
 *   - JS artifacts ("void 0", undefined, null, NaN)
 *   - Broken brand splits (resolved via CanonicalEntity)
 *   - Duplicate slogan fragments
 *   - Non-search-intent phrases (too long, starts with punctuation, etc.)
 *   - Empty or whitespace-only strings
 */

import type { CanonicalEntity } from './entityResolver.js';
import { normalizeBrandInText } from './entityResolver.js';

export interface SanitizedQuery {
  query: string;
  type: 'direct' | 'intent' | 'comparative' | 'long_tail';
}

// JS/template artifact patterns that sneak in from AI responses
const ARTIFACT_PATTERNS = [
  /\bvoid\s+0\b/i,
  /\bundefined\b/i,
  /\bnull\b/i,
  /\bNaN\b/,
  /\$\{[^}]*\}/,           // template literal leftovers
  /\{\{[^}]*\}\}/,         // handlebars leftovers
  /\[object\s+Object\]/i,
  /<[^>]+>/,               // HTML tags leaked into queries
];

// Non-search-intent detectors
const NON_INTENT_PATTERNS = [
  /^[^a-zA-Z]/,            // starts with punctuation/number (not a real search)
  /\n/,                    // multi-line garbage
  /^.{120,}$/,             // too long to be a real search query (>120 chars)
  /^.{1,4}$/,              // too short to be meaningful (<5 chars)
];

// Duplicate/slogan fragment — things AI copies verbatim from page copy
const SLOGAN_NOISE = [
  /^(the|a|an)\s+(leading|best|top)\s+/i,  // "the leading X" — slogan, not a search
  /\s+(today|now|instantly|free trial)$/i,  // CTA tails
];

export function sanitizeQuery(
  raw: string,
  entity: CanonicalEntity,
  type: 'direct' | 'intent' | 'comparative' | 'long_tail' = 'intent',
): SanitizedQuery | null {
  let q = raw.trim();

  if (!q) return null;

  // 1. Reject if contains JS artifacts
  for (const p of ARTIFACT_PATTERNS) {
    if (p.test(q)) return null;
  }

  // 2. Normalize brand aliases → canonical display name
  q = normalizeBrandInText(q, entity);

  // 3. Strip slogan noise from edges
  for (const p of SLOGAN_NOISE) {
    q = q.replace(p, '').trim();
  }

  // 4. Reject non-intent patterns (after cleanup)
  for (const p of NON_INTENT_PATTERNS) {
    if (p.test(q)) return null;
  }

  // 5. Strip trailing punctuation left by the AI
  q = q.replace(/[.!?]+$/, '').trim();

  // 6. Lowercase the first character if it starts with a capital that isn't a brand name
  // (search queries are typically lowercase)
  const startsWithBrand =
    q.startsWith(entity.canonicalProduct) || q.startsWith(entity.canonicalBrand);
  if (!startsWithBrand && q.length > 0) {
    q = q.charAt(0).toLowerCase() + q.slice(1);
  }

  if (!q) return null;

  return { query: q, type };
}

/**
 * Sanitize an array of raw query objects, dropping anything that fails.
 * Deduplicates by normalized lowercase query string.
 */
export function sanitizeQueryBatch(
  raws: Array<{ query: string; type?: string }>,
  entity: CanonicalEntity,
): SanitizedQuery[] {
  const seen = new Set<string>();
  const out: SanitizedQuery[] = [];

  for (const raw of raws) {
    const type = toQueryType(raw.type);
    const sanitized = sanitizeQuery(raw.query, entity, type);
    if (!sanitized) continue;

    const key = sanitized.query.toLowerCase().replace(/\s+/g, ' ');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(sanitized);
  }

  return out;
}

function toQueryType(raw: unknown): 'direct' | 'intent' | 'comparative' | 'long_tail' {
  const valid = ['direct', 'intent', 'comparative', 'long_tail'];
  if (typeof raw === 'string' && valid.includes(raw)) return raw as any;
  return 'intent';
}
