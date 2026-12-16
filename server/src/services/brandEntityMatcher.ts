/**
 * Deterministic entity matcher for captured AI responses. Pure, no model calls.
 *
 * Matches only registered names, verified aliases, known domains and product names,
 * on word boundaries. Output is reproducible and easy to audit.
 */

export const MATCHER_VERSION = 'matcher_v1';

export interface BrandProfile {
  brandId: string;
  names: string[];
  aliases: string[];
  domains: string[];
  products: string[];
}

export interface MatchHit {
  brandId: string;
  /** Exact substrings found in the response, used as evidence spans. */
  spans: string[];
  /** Domain or URL found in the response that belongs to this brand, if any. */
  sourceRef: string | null;
}

function escapeRe(v: string): string {
  return v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function findSpan(response: string, term: string): string | null {
  const t = term.trim();
  if (t.length < 3) return null;
  const re = new RegExp(`(^|[^A-Za-z0-9])(${escapeRe(t)})(?![A-Za-z0-9])`, 'i');
  const m = re.exec(response);
  return m ? m[2] : null;
}

function findDomain(response: string, domain: string): string | null {
  const d = domain.trim().toLowerCase().replace(/^www\./, '');
  if (!d) return null;
  const re = new RegExp(`(^|[^A-Za-z0-9.-])((?:[a-z0-9-]+\\.)*${escapeRe(d)})(?![A-Za-z0-9-])`, 'i');
  const m = re.exec(response);
  return m ? m[2] : null;
}

export function matchBrands(response: string, profiles: BrandProfile[]): MatchHit[] {
  const hits: MatchHit[] = [];
  for (const p of profiles) {
    const spans: string[] = [];
    for (const term of [...p.names, ...p.aliases, ...p.products]) {
      const s = findSpan(response, term);
      if (s && !spans.includes(s)) spans.push(s);
    }
    let sourceRef: string | null = null;
    for (const domain of p.domains) {
      const s = findDomain(response, domain);
      if (s) {
        sourceRef = s;
        if (!spans.includes(s)) spans.push(s);
        break;
      }
    }
    if (spans.length) hits.push({ brandId: p.brandId, spans, sourceRef });
  }
  return hits;
}
