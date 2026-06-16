/**
 * entityResolver.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Single canonical source of truth for brand/entity identity.
 *
 * CanonicalPageIdentity flows through:
 *   crawl extraction → topic classification → query generation →
 *   evidence matching → scoring → UI display
 *
 * Rules:
 *   - canonicalBrand  : short token used in UI and brand-specific queries ("AiVIS")
 *   - canonicalProduct: full product name for pricing/review queries ("AiVIS Cite Ledger")
 *   - aliases         : matching-ONLY variants, never displayed or put into queries
 *   - normalizeBrandInText replaces ALL alias forms → canonicalBrand (not product)
 */

export interface CanonicalPageIdentity {
  /** Short brand token. E.g. "AiVIS". Used in display and brand-specific queries. */
  canonicalBrand: string;
  /** Full product name. E.g. "AiVIS Cite Ledger". Used in pricing/review/trust queries. */
  canonicalProduct: string;
  /** Matching-only variants — never displayed, never put into queries as-is. */
  aliases: string[];
  /** Domain root */
  domain: string;
}

// ── Internal helpers ──────────────────────────────────────────────────────────

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Generate all broken forms a tokenizer/AI might produce for a name.
 * "AiVIS" → ["Ai VIS", "AI VIS", "aivis"]
 * "AiVIS Cite Ledger" → ["Ai VIS Cite Ledger", "AI VIS Cite Ledger", "aivis cite ledger"]
 */
function brokenForms(name: string): string[] {
  const forms: string[] = [];

  // 1. camelCase split at lowercase→uppercase boundary: "AiVIS" → "Ai VIS"
  const camelSplit = name.replace(/([a-z])([A-Z])/g, '$1 $2');
  if (camelSplit !== name) forms.push(camelSplit);

  // 2. Uppercase the first word segment (AI model often uppercases acronyms):
  //    "Ai VIS" → "AI VIS"
  const upperFirst = camelSplit.replace(/^([A-Z][a-z]+)(\s)/, (_, seg, sp) => seg.toUpperCase() + sp);
  if (upperFirst !== camelSplit && upperFirst !== name) forms.push(upperFirst);

  // 3. Fully lowercase (for case-insensitive matching completeness)
  const lower = name.toLowerCase();
  if (lower !== name) forms.push(lower);

  // 4. No-space concatenation: "AIVIS"
  const noSpace = name.replace(/\s+/g, '');
  if (noSpace !== name && noSpace !== name.replace(/\s+/g, '')) forms.push(noSpace);

  return [...new Set(forms)];
}

/**
 * Extract the short brand token from a full display name.
 * "AiVIS Cite Ledger" → "AiVIS"
 * Looks for the first token that is either camelCase or all-caps.
 */
function extractShortBrand(displayName: string): string {
  const tokens = displayName.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return displayName;

  const first = tokens[0];
  // camelCase or all-caps → this is the brand token
  if (/[a-z][A-Z]/.test(first) || /^[A-Z]{2,}$/.test(first)) return first;

  // Two-token brand (e.g. "Open AI") — return both if second is also cap-only
  if (tokens.length >= 2 && /^[A-Z][A-Za-z]+$/.test(tokens[1])) {
    return tokens.slice(0, 2).join(' ');
  }

  return first;
}

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Resolve a canonical page identity from raw inputs.
 *
 * Priority for brand resolution:
 *   1. Explicit inputBrand (user-supplied or cached from prior run)
 *   2. JSON-LD `name` field
 *   3. Page title first segment (split on | - – ,)
 *   4. Domain as last resort
 */
export function resolveEntity(opts: {
  inputBrand?: string;
  domain: string;
  pageTitle?: string;
  ldJsonItems?: Array<Record<string, unknown>>;
  ldJsonAliases?: string[];
}): CanonicalPageIdentity {
  const { inputBrand, domain, pageTitle, ldJsonItems = [], ldJsonAliases = [] } = opts;

  // 1. Explicit input wins
  let rawDisplay = (inputBrand || '').trim();

  // 2. JSON-LD name
  if (!rawDisplay) {
    for (const item of ldJsonItems) {
      if (typeof item.name === 'string' && item.name.trim()) {
        rawDisplay = item.name.trim();
        break;
      }
    }
  }

  // 3. Title first segment
  if (!rawDisplay && pageTitle) {
    rawDisplay = pageTitle.split(/[|\-–,]/)[0].trim();
  }

  // 4. Domain fallback
  if (!rawDisplay) rawDisplay = domain;

  const canonicalProduct = rawDisplay;
  const canonicalBrand = extractShortBrand(canonicalProduct);

  // Aliases: broken forms of both brand and product, plus any schema alternateName values
  const aliasSet = new Set<string>([
    ...brokenForms(canonicalBrand),
    ...brokenForms(canonicalProduct),
    ...ldJsonAliases.map(a => a.trim()).filter(Boolean),
  ]);

  // Remove canonical forms from alias set — aliases are matching-only
  aliasSet.delete(canonicalBrand);
  aliasSet.delete(canonicalProduct);

  return {
    canonicalBrand,
    canonicalProduct,
    aliases: [...aliasSet],
    domain,
  };
}

/**
 * Replace any broken/alias form of the brand in a text string with canonicalBrand.
 * Used to normalize AI-generated query text before it reaches the tester.
 *
 * Replaces toward canonicalBrand (short form), not canonicalProduct, because:
 *   - "what is Ai VIS Cite Ledger" → "what is AiVIS" is cleaner for discovery queries
 *   - Brand-specific queries (pricing, reviews) are template-built, not AI-generated
 */
export function normalizeBrandInText(text: string, entity: CanonicalPageIdentity): string {
  let result = text;

  const toReplace = [
    ...brokenForms(entity.canonicalProduct),
    ...brokenForms(entity.canonicalBrand),
    ...entity.aliases,
  ];

  // Sort longest first so "Ai VIS Cite Ledger" is replaced before "Ai VIS"
  const sorted = [...new Set(toReplace)].sort((a, b) => b.length - a.length);

  for (const variant of sorted) {
    if (!variant) continue;
    try {
      result = result.replace(new RegExp(escapeRegex(variant), 'gi'), entity.canonicalBrand);
    } catch {
      // Skip malformed patterns
    }
  }

  return result;
}

/**
 * Check whether a text string contains any form of the canonical brand.
 * Covers exact, camelCase-split, and alias forms.
 * Used by the citation tester for entity-normalized matching.
 */
export function textContainsBrand(text: string, entity: CanonicalPageIdentity): boolean {
  const lower = text.toLowerCase();
  const allForms = [
    entity.canonicalBrand,
    entity.canonicalProduct,
    ...entity.aliases,
  ];
  return allForms.some(form => lower.includes(form.toLowerCase()));
}

/**
 * Compatibility shim — previous code used CanonicalEntity.
 * @deprecated Use CanonicalPageIdentity instead.
 */
export type CanonicalEntity = CanonicalPageIdentity;
