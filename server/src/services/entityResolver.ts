/**
 * entityResolver.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * Single canonical source of truth for brand/entity identity.
 *
 * Every pipeline surface (query gen, gap detection, citation test, gap labels)
 * pulls from ONE resolved record. No re-inference from title/H1/schema on each
 * call — that's what was producing "Ai VIS" vs "AiVIS" divergence.
 */

export interface CanonicalEntity {
  /** Short brand token — no product suffix. E.g. "AiVIS" */
  canonicalBrand: string;
  /** Full display name — brand + product line. E.g. "AiVIS Cite Ledger" */
  displayName: string;
  /** All forms the brand might appear as in text — for matching/disambiguation */
  aliases: string[];
  /** Domain root */
  domain: string;
}

/**
 * All known camelCase splits for a string.
 * "AiVIS Cite Ledger" → "Ai VIS Cite Ledger"
 * Covers both the lowercase→uppercase split the tokenizer produces,
 * and an all-caps variant ("AI VIS").
 */
function camelCaseSplitVariants(name: string): string[] {
  const variants: string[] = [];

  // Standard camelCase split: "AiVIS" → "Ai VIS"
  const standardSplit = name.replace(/([a-z])([A-Z])/g, '$1 $2');
  if (standardSplit !== name) variants.push(standardSplit);

  // All-uppercase first segment: "AI VIS" when AI model uppercases the acronym
  const upperFirst = standardSplit.replace(/^([A-Z][a-z]+)(\s)/, (_, seg, sp) => seg.toUpperCase() + sp);
  if (upperFirst !== standardSplit && upperFirst !== name) variants.push(upperFirst);

  // Fully lowercase
  const lower = name.toLowerCase();
  if (lower !== name) variants.push(lower);

  return [...new Set(variants)];
}

/**
 * Extract just the short brand token from a display name.
 * "AiVIS Cite Ledger" → "AiVIS"
 * Uses: first token before a space, unless the first two tokens together
 * form a known acronym (e.g. "Cite Ledger" is the product suffix).
 */
function extractShortBrand(displayName: string): string {
  const tokens = displayName.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return displayName;

  // If first token contains mixed-case (camelCase) treat it as the whole brand token
  const first = tokens[0];
  if (/[a-z][A-Z]/.test(first) || /[A-Z]{2,}/.test(first)) return first;

  // Otherwise return first token only
  return first;
}

/**
 * Resolve a canonical entity from raw inputs.
 *
 * Priority order for brand name:
 *   1. Explicit inputBrand passed by the caller (user provided or prior cached value)
 *   2. JSON-LD `name` field from page structured data
 *   3. Page title first segment (split on | - – ,)
 *   4. Domain name as last resort
 */
export function resolveEntity(opts: {
  inputBrand?: string;
  domain: string;
  pageTitle?: string;
  ldJsonItems?: Array<Record<string, unknown>>;
  ldJsonAliases?: string[];
}): CanonicalEntity {
  const { inputBrand, domain, pageTitle, ldJsonItems = [], ldJsonAliases = [] } = opts;

  // 1. Explicit input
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

  // 3. Page title first segment
  if (!rawDisplay && pageTitle) {
    rawDisplay = pageTitle.split(/[|\-–,]/)[0].trim();
  }

  // 4. Domain
  if (!rawDisplay) rawDisplay = domain;

  const displayName = rawDisplay;
  const canonicalBrand = extractShortBrand(displayName);

  // Collect all alias variants
  const aliasSet = new Set<string>([
    ...camelCaseSplitVariants(displayName),
    ...camelCaseSplitVariants(canonicalBrand),
    ...ldJsonAliases.map(a => a.trim()).filter(Boolean),
  ]);
  // Remove the canonical forms themselves from aliases list (they're exact, not variants)
  aliasSet.delete(displayName);
  aliasSet.delete(canonicalBrand);

  return {
    canonicalBrand,
    displayName,
    aliases: [...aliasSet],
    domain,
  };
}

/**
 * Replace any known broken-form alias in a query string with the canonical display name.
 * Used as a post-processing sanitizer on every generated query.
 */
export function normalizeBrandInText(text: string, entity: CanonicalEntity): string {
  let result = text;

  // Build all broken forms to search for: camelCase splits of displayName and canonicalBrand
  const broken = new Set<string>([
    ...camelCaseSplitVariants(entity.displayName),
    ...camelCaseSplitVariants(entity.canonicalBrand),
    ...entity.aliases,
  ]);

  for (const variant of broken) {
    if (!variant || variant === entity.displayName || variant === entity.canonicalBrand) continue;
    try {
      // Use case-insensitive replace; anchor to word boundaries where safe
      result = result.replace(new RegExp(escapeRegex(variant), 'gi'), entity.displayName);
    } catch {
      // Skip malformed patterns
    }
  }

  return result;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
