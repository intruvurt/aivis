import { createHash } from 'node:crypto';

export type ExaSearchType = 'auto' | 'deep' | 'deep-reasoning';

export interface ExaRawResult {
  href: string;
  title: string;
  snippet: string;
  highlights: string[];
  text?: string;
}

export interface ExaDeepWebAuditItem {
  sourceUrl: string;
  title: string;
  highlights: string[];
  keyClaims: string[];
  citationPotential: number;
  competitorsMentioned: string[];
}

export interface ExaRoundupQueryPlan {
  targetUrl: string;
  targetDomain: string;
  brandToken: string;
  queries: string[];
}

export interface ExaCiteAddEvent {
  type: 'cite:add';
  payload: {
    citeId: string;
    citeHash: string;
    parentHash: string;
    sourceUrl: string;
    evidenceHash: string;
    claimId: string;
    scanId: string;
    timestamp: string;
    ledgerSequence: number;
  };
}

const EXA_API_BASE = process.env.EXA_API_BASE_URL || 'https://api.exa.ai';
const EXA_TIMEOUT_MS = Math.max(5000, Number(process.env.EXA_TIMEOUT_MS || 30000));
const EXA_DEFAULT_TYPE = (process.env.EXA_SEARCH_TYPE || 'deep') as ExaSearchType;

function isValidUrl(raw: unknown): raw is string {
  if (typeof raw !== 'string' || !raw.trim()) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function toSha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function normalizeHighlights(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .map((v) => String(v || '').trim())
      .filter(Boolean)
      .slice(0, 8);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return [raw.trim()];
  }
  return [];
}

function toExaRawResult(raw: any): ExaRawResult | null {
  const href = String(raw?.url || raw?.href || '').trim();
  if (!isValidUrl(href)) return null;

  const title = String(raw?.title || raw?.name || href).trim().slice(0, 300);
  const highlights = normalizeHighlights(raw?.highlights);
  const text = typeof raw?.text === 'string' ? raw.text : undefined;
  const snippet = (highlights[0] || text || '').toString().trim().slice(0, 500);

  return {
    href,
    title,
    snippet,
    highlights,
    text,
  };
}

export function isExaConfigured(): boolean {
  return !!String(process.env.EXA_API_KEY || '').trim();
}

function normalizeUrlDomain(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    return u.hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return '';
  }
}

function normalizeBrandToken(rawBrand: string, fallbackDomain: string): string {
  const cleaned = String(rawBrand || '')
    .trim()
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ');
  if (cleaned) return cleaned;
  const base = fallbackDomain.split('.')[0] || fallbackDomain || 'brand';
  return base
    .split(/[-_]+/g)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
    .trim() || 'Brand';
}

function dedupeQueries(queries: string[], max = 8): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const q of queries) {
    const normalized = String(q || '').trim().replace(/\s+/g, ' ');
    if (!normalized) continue;
    const key = normalized.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(normalized);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Deterministic query planner for "find similar" competitor discovery.
 * This planner avoids model-generated query drift and keeps runs replayable.
 */
export function buildExaFindSimilarQueries(args: {
  targetUrl: string;
  brandName?: string;
  topicHints?: string[];
  maxQueries?: number;
}): ExaRoundupQueryPlan {
  const targetUrl = String(args.targetUrl || '').trim();
  const targetDomain = normalizeUrlDomain(targetUrl);
  const brandToken = normalizeBrandToken(String(args.brandName || ''), targetDomain);
  const topic = Array.isArray(args.topicHints)
    ? args.topicHints.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 2)
    : [];

  const baseQueries = [
    `sites similar to ${targetDomain || brandToken}`,
    `${brandToken} alternatives`,
    `${brandToken} competitors`,
    `${brandToken} vs`,
    ...(topic[0] ? [`${topic[0]} tools like ${brandToken}`] : []),
    ...(topic[1] ? [`${topic[1]} software alternatives`] : []),
  ];

  return {
    targetUrl,
    targetDomain,
    brandToken,
    queries: dedupeQueries(baseQueries, Math.max(2, Math.min(10, Number(args.maxQueries || 6)))),
  };
}

/**
 * Deterministic roundup query planner for external mention/"best of" coverage.
 */
export function buildExaRoundupQueries(args: {
  targetUrl: string;
  brandName?: string;
  topicHints?: string[];
  maxQueries?: number;
}): ExaRoundupQueryPlan {
  const targetUrl = String(args.targetUrl || '').trim();
  const targetDomain = normalizeUrlDomain(targetUrl);
  const brandToken = normalizeBrandToken(String(args.brandName || ''), targetDomain);
  const topic = Array.isArray(args.topicHints)
    ? args.topicHints.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 3)
    : [];

  const baseQueries = [
    `best ${brandToken} alternatives`,
    `${brandToken} comparison`,
    `${brandToken} review roundup`,
    `${brandToken} competitors list`,
    ...(topic[0] ? [`best ${topic[0]} tools`] : []),
    ...(topic[1] ? [`${topic[1]} software comparison`] : []),
    ...(topic[2] ? [`top ${topic[2]} platforms`] : []),
  ];

  return {
    targetUrl,
    targetDomain,
    brandToken,
    queries: dedupeQueries(baseQueries, Math.max(2, Math.min(12, Number(args.maxQueries || 7)))),
  };
}

export async function findSimilarWithExa(args: {
  targetUrl: string;
  numResults?: number;
  includeText?: boolean;
  type?: ExaSearchType;
  fallbackQuery?: string;
}): Promise<ExaRawResult[]> {
  const apiKey = String(process.env.EXA_API_KEY || '').trim();
  if (!apiKey) return [];

  const targetUrl = String(args.targetUrl || '').trim();
  if (!isValidUrl(targetUrl)) {
    return searchExaRaw(String(args.fallbackQuery || '').trim(), {
      numResults: args.numResults || 10,
      type: args.type || EXA_DEFAULT_TYPE,
      includeText: args.includeText ?? true,
    });
  }

  const numResults = Math.max(1, Math.min(20, Number(args.numResults || 10)));

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), EXA_TIMEOUT_MS);

  try {
    const resp = await fetch(`${EXA_API_BASE.replace(/\/+$/, '')}/findSimilar`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
      },
      body: JSON.stringify({
        url: targetUrl,
        numResults,
        type: args.type || EXA_DEFAULT_TYPE,
        contents: {
          highlights: true,
          text: args.includeText ?? true,
        },
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const msg = await resp.text().catch(() => '');
      console.warn(`[Exa] findSimilar failed (${resp.status}): ${msg.slice(0, 180)}`);
      const fallbackQuery = String(args.fallbackQuery || '').trim();
      if (!fallbackQuery) return [];
      return searchExaRaw(fallbackQuery, {
        numResults,
        type: args.type || EXA_DEFAULT_TYPE,
        includeText: args.includeText ?? true,
      });
    }

    const payload = (await resp.json()) as { results?: unknown[] };
    const rows = Array.isArray(payload?.results) ? payload.results : [];
    return rows
      .map((r) => toExaRawResult(r))
      .filter((r): r is ExaRawResult => Boolean(r));
  } catch (err: any) {
    const msg = err?.name === 'AbortError' ? 'timeout' : String(err?.message || err);
    console.warn(`[Exa] findSimilar request failed: ${msg}`);
    const fallbackQuery = String(args.fallbackQuery || '').trim();
    if (!fallbackQuery) return [];
    return searchExaRaw(fallbackQuery, {
      numResults,
      type: args.type || EXA_DEFAULT_TYPE,
      includeText: args.includeText ?? true,
    });
  } finally {
    clearTimeout(timeout);
  }
}

export async function searchExaRaw(
  query: string,
  options?: { numResults?: number; type?: ExaSearchType; includeText?: boolean }
): Promise<ExaRawResult[]> {
  const apiKey = String(process.env.EXA_API_KEY || '').trim();
  if (!apiKey) return [];

  const q = String(query || '').trim();
  if (!q) return [];

  const numResults = Math.max(1, Math.min(20, Number(options?.numResults || 10)));
  const type = options?.type || EXA_DEFAULT_TYPE;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), EXA_TIMEOUT_MS);

  try {
    const resp = await fetch(`${EXA_API_BASE.replace(/\/+$/, '')}/search`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
      },
      body: JSON.stringify({
        query: q,
        type,
        numResults,
        contents: {
          highlights: true,
          text: options?.includeText ?? true,
        },
      }),
      signal: controller.signal,
    });

    if (!resp.ok) {
      const msg = await resp.text().catch(() => '');
      console.warn(`[Exa] Search failed (${resp.status}): ${msg.slice(0, 180)}`);
      return [];
    }

    const payload = (await resp.json()) as { results?: unknown[] };
    const rows = Array.isArray(payload?.results) ? payload.results : [];
    return rows
      .map((r) => toExaRawResult(r))
      .filter((r): r is ExaRawResult => Boolean(r));
  } catch (err: any) {
    const msg = err?.name === 'AbortError' ? 'timeout' : String(err?.message || err);
    console.warn(`[Exa] Search request failed: ${msg}`);
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

export async function deepWebAuditWithExa(args: {
  queryContext: string;
  scanId: string;
  claimIdPrefix?: string;
  parentHash?: string;
  numResults?: number;
  type?: ExaSearchType;
}): Promise<{ items: ExaDeepWebAuditItem[]; citeEvents: ExaCiteAddEvent[] }> {
  const scanId = String(args.scanId || '').trim();
  if (!scanId) {
    throw new Error('scanId is required for deepWebAuditWithExa');
  }

  const results = await searchExaRaw(args.queryContext, {
    numResults: args.numResults || 15,
    type: args.type || EXA_DEFAULT_TYPE,
    includeText: true,
  });

  const parentHash = String(args.parentHash || '').trim() || toSha256(`scan:${scanId}:root`);
  const claimIdPrefix = String(args.claimIdPrefix || 'exa-claim').trim();

  const items: ExaDeepWebAuditItem[] = results.map((r) => {
    const text = String(r.text || '').toLowerCase();
    const keyClaims = r.highlights.slice(0, 5);
    const competitorsMentioned = Array.from(
      new Set(
        (text.match(/\b([a-z0-9-]+\.(?:com|io|ai|co|net|org))\b/g) || []).map((x) => x.toLowerCase())
      )
    ).slice(0, 8);

    const citationPotential = Math.max(0, Math.min(1, Number((Math.min(5, r.highlights.length) / 5).toFixed(3))));

    return {
      sourceUrl: r.href,
      title: r.title,
      highlights: r.highlights,
      keyClaims,
      citationPotential,
      competitorsMentioned,
    };
  });

  const timestamp = new Date().toISOString();
  const citeEvents: ExaCiteAddEvent[] = items.map((item, idx) => {
    const claimId = `${claimIdPrefix}-${idx + 1}`;
    const evidenceHash = toSha256(`${scanId}|${item.sourceUrl}|${item.highlights.join('|')}`);
    const citeHash = toSha256(`${parentHash}|${evidenceHash}|${claimId}|${idx + 1}`);

    return {
      type: 'cite:add',
      payload: {
        citeId: `exa-${scanId}-${idx + 1}`,
        citeHash,
        parentHash,
        sourceUrl: item.sourceUrl,
        evidenceHash,
        claimId,
        scanId,
        timestamp,
        ledgerSequence: idx + 1,
      },
    };
  });

  return { items, citeEvents };
}
