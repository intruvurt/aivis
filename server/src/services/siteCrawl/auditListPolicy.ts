/**
 * URL-list audits inside the AI Site Crawl: an agency pastes or uploads a list
 * of URLs and each one gets a full audit, one after another. The crawl itself
 * never spends audits; this step does, so its cost is shown and agreed first.
 */

export const MAX_AUDIT_LIST_URLS = 500;

export interface ParsedUrlList {
  urls: string[];
  invalid: string[];
  duplicates: number;
  overLimit: number;
}

function normalizeOne(raw: string): string | null {
  const trimmed = raw.trim().replace(/^["'<(]+|[">)'.,;]+$/g, "");
  if (!trimmed) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
    ? trimmed
    : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    return null;
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
  if (!parsed.hostname.includes(".") || parsed.username || parsed.password)
    return null;
  parsed.hash = "";
  return parsed.toString();
}

/** Accepts pasted text, a CSV/TXT file body, or an array. One URL per line or cell. */
export function parseUrlList(
  input: unknown,
  max = MAX_AUDIT_LIST_URLS,
): ParsedUrlList {
  const pieces: string[] = Array.isArray(input)
    ? input.map((v) => String(v ?? ""))
    : String(input ?? "").split(/[\r\n,;\t]+/);

  const seen = new Set<string>();
  const urls: string[] = [];
  const invalid: string[] = [];
  let duplicates = 0;
  let overLimit = 0;

  for (const piece of pieces) {
    const raw = piece.trim();
    if (!raw || /^url$/i.test(raw)) continue; // blank lines and a CSV header
    const url = normalizeOne(raw);
    if (!url) {
      if (invalid.length < 50) invalid.push(raw.slice(0, 200));
      continue;
    }
    const key = url.replace(/\/$/, "").toLowerCase();
    if (seen.has(key)) {
      duplicates++;
      continue;
    }
    seen.add(key);
    if (urls.length >= max) {
      overLimit++;
      continue;
    }
    urls.push(url);
  }
  return { urls, invalid, duplicates, overLimit };
}

export interface AuditAllowance {
  monthlyLimit: number; // negative = unlimited
  monthlyUsed: number;
  packCredits: number;
}

export interface AuditListCost {
  count: number;
  fromMonthly: number;
  fromPackCredits: number;
  notCovered: number;
  monthlyRemaining: number | null; // null = unlimited
  packCredits: number;
}

/** 1 audit per URL: monthly audits first, then pack credits (same order as the audit queue). */
export function estimateAuditListCost(
  count: number,
  allowance: AuditAllowance,
): AuditListCost {
  const packCredits = Math.max(0, Math.floor(allowance.packCredits));
  if (allowance.monthlyLimit < 0) {
    return {
      count,
      fromMonthly: count,
      fromPackCredits: 0,
      notCovered: 0,
      monthlyRemaining: null,
      packCredits,
    };
  }
  const monthlyRemaining = Math.max(
    0,
    allowance.monthlyLimit - allowance.monthlyUsed,
  );
  const fromMonthly = Math.min(count, monthlyRemaining);
  const fromPackCredits = Math.min(count - fromMonthly, packCredits);
  return {
    count,
    fromMonthly,
    fromPackCredits,
    notCovered: count - fromMonthly - fromPackCredits,
    monthlyRemaining,
    packCredits,
  };
}
