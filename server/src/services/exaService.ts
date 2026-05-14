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
