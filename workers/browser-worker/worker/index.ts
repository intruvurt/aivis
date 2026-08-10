/**
 * AiVIS Browser Worker — full-featured citation ingestion & retrieval engine.
 *
 * Single worker entry combining:
 *   - /api/citable-extract, /api/ingest   → crawl + extract + citation ledger (KV)
 *   - /api/retrieve                        → search operator retrieval + BRAG grading
 *   - /api/kv                              → generic KV get/list/put/delete
 *   - /api/health                          → liveness + capability report
 *   - GET/HEAD /* (EDGE_SCHEMA_INJECT_ENABLED) → edge schema-injection proxy
 *
 * Security:
 *   - Worker secret auth (fails closed when secret is set)
 *   - SSRF firewall (private/loopback/link-local/metadata-IP/IPv6-ULA)
 *   - Bounded fetch (timeout + max body size)
 *   - Schema-injection proxy validates origin hostname (no open proxy)
 */

interface KVNamespaceType {
  get(key: string, options?: unknown): Promise<string | null>;
  put(
    key: string,
    value: string | ReadableStream | ArrayBuffer,
    options?: {
      expiration?: number;
      expirationTtl?: number;
      metadata?: Record<string, unknown>;
    },
  ): Promise<void>;
  delete(key: string): Promise<void>;
  list(options?: {
    prefix?: string;
    limit?: number;
    cursor?: string;
  }): Promise<{
    keys: Array<{ name: string; expiration?: number; metadata?: unknown }>;
    list_complete: boolean;
    cursor?: string;
  }>;
}

export interface Env {
  KV?: KVNamespaceType;
  browse_con?: KVNamespaceType;
  FIXPACK_CACHE?: {
    get(key: string, type?: 'json'): Promise<unknown>;
    put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>;
  };
  AIVIS_API?: string;
  AIVIS_ORIGIN?: string;
  INTERNAL_TOKEN?: string;
  BROWSER_WORKER_SECRET?: string;
  EDGE_SCHEMA_INJECT_ENABLED?: string;
}

// ── Types ────────────────────────────────────────────────────────────────────
type KvWritePayload = {
  key?: unknown;
  value?: unknown;
  ttlSeconds?: unknown;
  metadata?: unknown;
};

type ExtractPayload = {
  url?: unknown;
  brand_name?: unknown;
  max_queries?: unknown;
  max_blocks?: unknown;
  ttl_seconds?: unknown;
};

type CitationSignals = {
  hasBrand: boolean;
  numericClaims: boolean;
  evidenceLanguage: boolean;
  definitionSignal: boolean;
};

export type CitationRecord = {
  id: string;
  url: string;
  brand?: string;
  title: string;
  description: string;
  score: number;
  signals: CitationSignals;
  fingerprint: string;
  extractedAt: number;
  ttl: number;
};

type VisibilityCandidate = {
  text: string;
  score: number;
  signals: CitationSignals;
  fingerprint: string;
  reason: string;
};

type IngestionReport = {
  url: string;
  brand: string;
  fetched_at: string;
  cache_hit: boolean;
  page_signals: {
    title: string;
    meta_description: string;
    h1: string;
    h2_count: number;
    word_count: number;
  };
  visibility_candidates: VisibilityCandidate[];
  citation_ledger: CitationRecord[];
  topic_candidates: string[];
  entity_candidates: string[];
  brand_queries: string[];
  summary: {
    examined: number;
    persisted: number;
    duplicates: number;
    write_errors: number;
    max_score: number;
  };
};

export type SearchOperator = {
  query: string;
  mustInclude?: string[];
  mustExclude?: string[];
  site?: string[];
  filetype?: string[];
  evidenceRequired?: boolean;
  freshnessDays?: number;
  intent: 'definition' | 'pricing' | 'review' | 'controversy' | 'general';
};

export type BragAudit = {
  approved: boolean;
  confidence: number;
  evidenceScore: number;
  noiseScore: number;
  explanation: string[];
};

export type RetrievalGrade = {
  grade: 'A' | 'B' | 'C' | 'D' | 'F';
  score: number;
  breakdown: {
    evidenceQuality: number;
    sourceAuthority: number;
    queryRelevance: number;
    bragConfidence: number;
  };
  explain: string[];
};

export type RetrievalEvent = {
  id: string;
  query: string;
  operator: SearchOperator;
  url: string;
  rawTextHash: string;
  extractedText: string;
  visibilityScore: number;
  brag: BragAudit;
  timestamp: number;
  agentVersion: string;
  fingerprint: string;
  grade?: RetrievalGrade;
};

type RetrievePayload = {
  brand?: unknown;
  operators?: unknown;
  max_results?: unknown;
};

// ── Constants ────────────────────────────────────────────────────────────────
const FETCH_TIMEOUT_MS = 12_000;
const MAX_UPSTREAM_BYTES = 2 * 1024 * 1024;
const RAW_CACHE_TTL_SECONDS = 60 * 60 * 12;
const DEFAULT_CITATION_TTL_SECONDS = 60 * 60 * 24 * 7;
const MIN_CITATION_SCORE = 4;

// ── Env helpers ──────────────────────────────────────────────────────────────
function readEnvString(env: Env, key: keyof Env): string {
  const value = (env as Record<string, unknown>)?.[key];
  return String(value || '').trim();
}

function isTruthy(value: string): boolean {
  return /^(1|true|yes|on)$/i.test(String(value || '').trim());
}

function isHtmlContentType(contentType: string): boolean {
  return /text\/html/i.test(contentType || '');
}

function escapeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

function readWorkerSecret(env: Env): string {
  return String(env.BROWSER_WORKER_SECRET || '').trim();
}

function isWorkerAuthorized(request: Request, env: Env): boolean {
  const expected = readWorkerSecret(env);
  if (!expected) return true;

  const headerSecret = String(request.headers.get('x-aivis-worker-secret') || '').trim();
  if (headerSecret && headerSecret === expected) return true;

  const authHeader = String(request.headers.get('authorization') || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim() === expected;
  }

  return false;
}

function getKvBinding(env: Env): KVNamespaceType | null {
  if (env.KV) return env.KV as KVNamespaceType;
  if (env.browse_con) return env.browse_con as KVNamespaceType;
  return null;
}

// ── SSRF firewall ────────────────────────────────────────────────────────────
function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');

  if (host === 'localhost' || host === '::1' || host.endsWith('.local')) return true;
  if (host === 'metadata.google.internal' || host === '[IP_ADDRESS]') return true;

  if (/^127\./.test(host)) return true;
  if (/^10\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
  if (/^169\.254\./.test(host)) return true;

  if (/^fc00:/i.test(host) || /^fd00:/i.test(host) || /^fe80:/i.test(host)) return true;

  return false;
}

// ── Bounded fetch ────────────────────────────────────────────────────────────
async function readResponseTextWithLimit(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return response.text();

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  const chunks: string[] = [];

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel('upstream_body_too_large');
        throw new Error('upstream_body_too_large');
      }
      chunks.push(decoder.decode(value, { stream: true }));
    }
    chunks.push(decoder.decode());
    return chunks.join('');
  } finally {
    reader.releaseLock();
  }
}

async function safeFetch(url: string, timeoutMs: number, maxBytes: number): Promise<string> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'user-agent': 'AiVIS Cite Ledger-CITE-LEDGER/1.0 (+https://aivis.biz)',
        accept: 'text/html,application/xhtml+xml',
        'accept-encoding': 'gzip, br',
      },
    });

    if (!response.ok) {
      throw new Error(`upstream_fetch_failed:${response.status}`);
    }

    return await readResponseTextWithLimit(response, maxBytes);
  } finally {
    clearTimeout(timeoutId);
  }
}

// ── HTML extraction ──────────────────────────────────────────────────────────
function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function cleanText(input: string): string {
  return decodeHtmlEntities(input).replace(/\s+/g, ' ').trim();
}

function stripHtmlToText(html: string): string {
  return cleanText(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<br\s*\/?\s*>/gi, '\n')
      .replace(/<\/(p|section|article|div|li|h1|h2|h3)>/gi, '\n\n')
      .replace(/<[^>]+>/g, ' '),
  );
}

function extractSingleTag(html: string, tag: string): string {
  return cleanText(
    new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(html)?.[1] || '',
  );
}

function extractMetaDescription(html: string): string {
  return cleanText(
    (/<meta\s+name=["']description["']\s+content=["']([^"']+)["'][^>]*>/i.exec(html) ||
      /<meta\s+content=["']([^"']+)["']\s+name=["']description["'][^>]*>/i.exec(html))?.[1] || '',
  );
}

function extractHeadings(html: string, tag: string): string[] {
  const out: string[] = [];
  const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  let match: RegExpExecArray | null;

  while ((match = regex.exec(html))) {
    const value = cleanText(match[1] || '');
    if (value.length >= 6) out.push(value);
  }
  return Array.from(new Set(out));
}

function extractCandidates(html: string): string[] {
  return Array.from(
    new Set(
      html
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<[^>]+>/g, '\n')
        .split('\n')
        .map(cleanText)
        .filter((p) => p.length > 60),
    ),
  );
}

function extractTopicCandidates(title: string, h1: string, h2s: string[]): string[] {
  const merged = [title, h1, ...h2s]
    .map((value) => cleanText(value))
    .filter(Boolean)
    .flatMap((value) => value.split(/[|:\-–,]/g).map((part) => cleanText(part)))
    .filter((value) => value.length >= 5 && value.length <= 80)
    .slice(0, 20);

  return Array.from(new Set(merged)).slice(0, 10);
}

function extractEntityCandidates(brand: string, title: string, h1: string): string[] {
  const candidates = [brand, title, h1]
    .map((value) => cleanText(value))
    .filter(Boolean)
    .map((value) => value.split(/\s+/g).slice(0, 4).join(' '));

  return Array.from(new Set(candidates)).slice(0, 6);
}

function buildBrandQueries(params: {
  brand: string;
  title: string;
  topicCandidates: string[];
  citableBlocks: Array<{ text: string }>;
  maxQueries: number;
}): string[] {
  const { brand, title, topicCandidates, citableBlocks, maxQueries } = params;

  const queries = [
    `${brand} review`,
    `${brand} pricing`,
    `${brand} alternatives`,
    `best ${brand} use cases`,
    `is ${brand} legit`,
  ];

  for (const topic of topicCandidates.slice(0, 8)) {
    queries.push(`${brand} for ${topic.toLowerCase()}`);
    queries.push(`best ${topic.toLowerCase()} tools like ${brand}`);
  }

  if (title) queries.push(`what is ${title.toLowerCase()}`);

  for (const block of citableBlocks.slice(0, 6)) {
    const fragment = block.text.split(/[.!?]/g)[0]?.replace(/"/g, '').trim().slice(0, 80);
    if (fragment && fragment.length >= 28) {
      queries.push(`"${fragment}" ${brand}`);
    }
  }

  return Array.from(new Set(queries.map((q) => cleanText(q)))).slice(0, maxQueries);
}

// ── Fingerprint / scoring ────────────────────────────────────────────────────
function hashString(input: string): string {
  let hash = 0;
  for (let index = 0; index < input.length; index++) {
    hash = (hash << 5) - hash + input.charCodeAt(index);
    hash |= 0;
  }
  return hash.toString(16);
}

function createFingerprint(title: string, body: string): string {
  const normalized = (title + body)
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 2000);
  return hashString(normalized);
}

function createRetrievalFingerprint(url: string, query: string, extractedText: string): string {
  return hashString(`${url}::${query}::${extractedText.slice(0, 2000)}`);
}

function computeVisibilityScore(text: string, brand: string): { score: number; signals: CitationSignals } {
  const lower = text.toLowerCase();
  const brandLower = brand.toLowerCase();

  const hasBrand = brandLower.length > 0 && lower.includes(brandLower);
  const numericClaims = /\b\d+(\.\d+)?%?\b/.test(text);
  const evidenceLanguage = /(according to|data shows|study|report|evidence|analysis|research)/i.test(text);
  const definitionSignal = /(is defined as|refers to|means|is a type of)/i.test(text);

  let score = 0;
  if (hasBrand) score += 6;
  if (numericClaims) score += 2;
  if (evidenceLanguage) score += 3;
  if (definitionSignal) score += 2;
  if (text.length > 120 && text.length < 500) score += 2;

  return {
    score,
    signals: { hasBrand, numericClaims, evidenceLanguage, definitionSignal },
  };
}

function bragAudit(text: string): BragAudit {
  const evidence = /(according to|data|study|report|analysis|observed|measured)/i.test(text);
  const numeric = /\b\d+(\.\d+)?%?\b/.test(text);
  const citations = /(source|references|doi|dataset|benchmark)/i.test(text);
  const hype = /(best|guaranteed|revolutionary|top rated|amazing)/i.test(text);

  const evidenceScore = (evidence ? 2 : 0) + (numeric ? 1 : 0) + (citations ? 2 : 0);
  const noiseScore = hype ? 2 : 0;
  const confidence = evidenceScore - noiseScore;

  return {
    approved: confidence >= 1,
    confidence,
    evidenceScore,
    noiseScore,
    explanation: [
      evidence ? 'evidence-found' : 'no-evidence',
      numeric ? 'numeric-signal' : 'no-numbers',
      citations ? 'citation-signal' : 'no-citations',
      hype ? 'hype-detected' : 'clean',
    ],
  };
}

// ── Retrieval (search operators) ─────────────────────────────────────────────
function compileSearchOperator(brand: string): SearchOperator[] {
  return [
    { query: `${brand} what is`, intent: 'definition', evidenceRequired: true, freshnessDays: 3650 },
    { query: `"${brand}" review OR analysis`, intent: 'review', evidenceRequired: true, mustExclude: ['spam', 'affiliate'] },
    { query: `${brand} site:reddit.com`, intent: 'controversy', site: ['reddit.com'], evidenceRequired: true },
    { query: `${brand} pricing OR cost`, intent: 'pricing', evidenceRequired: true },
  ];
}

function buildOperatorQueryString(op: SearchOperator): string {
  const parts: string[] = [op.query];
  if (op.site && op.site.length > 0) parts.push(op.site.map((s) => `site:${s}`).join(' OR '));
  if (op.mustInclude && op.mustInclude.length > 0) parts.push(op.mustInclude.map((t) => `"${t}"`).join(' '));
  if (op.mustExclude && op.mustExclude.length > 0) parts.push(op.mustExclude.map((t) => `-${t}`).join(' '));
  if (op.filetype && op.filetype.length > 0) parts.push(op.filetype.map((f) => `filetype:${f}`).join(' OR '));
  return parts.filter(Boolean).join(' ').trim();
}

async function fetchSearchResultUrls(query: string, maxUrls: number): Promise<string[]> {
  const encoded = encodeURIComponent(query);
  const searchUrl = `https://html.duckduckgo.com/html/?q=${encoded}`;

  let html: string;
  try {
    html = await safeFetch(searchUrl, FETCH_TIMEOUT_MS, MAX_UPSTREAM_BYTES);
  } catch {
    return [];
  }

  const urls: string[] = [];
  const uddgRegex = /uddg=([^&"'\s]+)/g;
  let match: RegExpExecArray | null;

  while ((match = uddgRegex.exec(html)) !== null && urls.length < maxUrls) {
    try {
      const href = decodeURIComponent(match[1]);
      const u = new URL(href);
      if (/^https?:$/.test(u.protocol) && !isPrivateOrLocalHost(u.hostname)) {
        urls.push(href);
      }
    } catch {
      // skip invalid
    }
  }

  return Array.from(new Set(urls));
}

function gradeRetrieval(event: RetrievalEvent): RetrievalGrade {
  const bragScore = event.brag.confidence;
  const evidenceQuality = event.brag.evidenceScore * 2 - event.brag.noiseScore;
  const queryRelevance = event.extractedText.toLowerCase().includes(event.operator.query.toLowerCase()) ? 2 : 0;

  const u = event.url.toLowerCase();
  const sourceAuthority =
    u.includes('wikipedia.org') || u.includes('.gov') || u.includes('.edu')
      ? 3
      : u.includes('github.com') || u.includes('stackoverflow.com') || u.includes('reddit.com')
        ? 2
        : 1;

  const score = evidenceQuality + queryRelevance + sourceAuthority + bragScore;

  let grade: RetrievalGrade['grade'] = 'F';
  if (score >= 8) grade = 'A';
  else if (score >= 6) grade = 'B';
  else if (score >= 4) grade = 'C';
  else if (score >= 2) grade = 'D';

  return {
    grade,
    score,
    breakdown: {
      evidenceQuality,
      sourceAuthority,
      queryRelevance,
      bragConfidence: bragScore,
    },
    explain: [
      `score=${score}`,
      `brag=${bragScore}`,
      `authority=${sourceAuthority}`,
      `evidence-quality=${evidenceQuality}`,
    ],
  };
}

export async function runRetrieval(
  _env: Env,
  op: SearchOperator,
  brand: string,
  maxUrls: number = 3,
): Promise<RetrievalEvent[]> {
  const queryString = buildOperatorQueryString(op);
  const urls = await fetchSearchResultUrls(queryString, maxUrls);
  const results: RetrievalEvent[] = [];

  for (const url of urls) {
    try {
      const html = await safeFetch(url, FETCH_TIMEOUT_MS, MAX_UPSTREAM_BYTES);
      const text = stripHtmlToText(html).slice(0, 4000);
      const audit = bragAudit(text);

      if (!audit.approved) continue;

      const { score } = computeVisibilityScore(text, brand);
      const fingerprint = createRetrievalFingerprint(url, op.query, text);

      const event: RetrievalEvent = {
        id: crypto.randomUUID(),
        query: op.query,
        operator: op,
        url,
        rawTextHash: hashString(text.slice(0, 2000)),
        extractedText: text.slice(0, 1000),
        visibilityScore: score,
        brag: audit,
        timestamp: Date.now(),
        agentVersion: 'v2',
        fingerprint,
      };

      event.grade = gradeRetrieval(event);
      results.push(event);
    } catch {
      // best-effort
    }
  }

  return results;
}

// ── KV helpers ───────────────────────────────────────────────────────────────
async function kvGetString(kv: KVNamespaceType, key: string): Promise<string | null> {
  return await kv.get(key);
}

async function kvSetString(kv: KVNamespaceType, key: string, value: string, ttlSeconds: number, metadata?: Record<string, unknown>): Promise<void> {
  await kv.put(key, value, { expirationTtl: Math.max(60, Math.floor(ttlSeconds)), metadata });
}

async function writeCitation(kv: KVNamespaceType, record: CitationRecord): Promise<void> {
  const key = `citation:${record.id}`;
  await kv.put(key, JSON.stringify(record), {
    expirationTtl: record.ttl,
    metadata: { brand: record.brand || null, fingerprint: record.fingerprint, score: record.score },
  });
  await kv.put(`fingerprint:${record.fingerprint}`, record.id, { expirationTtl: record.ttl });
  if (record.brand) {
    await kv.put(`brand:${record.brand.toLowerCase()}:${record.id}`, record.id, { expirationTtl: record.ttl });
  }
}

async function processExtracted(
  html: string,
  url: string,
  brand: string,
  kv: KVNamespaceType | null,
  options?: {
    maxCandidates?: number;
    maxQueries?: number;
    ttlSeconds?: number;
    cacheHit?: boolean;
  },
): Promise<IngestionReport> {
  const title = extractSingleTag(html, 'title') || url;
  const metaDescription = extractMetaDescription(html);
  const h1 = extractHeadings(html, 'h1')[0] || '';
  const h2s = extractHeadings(html, 'h2');
  const bodyText = stripHtmlToText(html);
  const wordCount = bodyText.split(/\s+/g).filter(Boolean).length;
  const ttlSeconds = options?.ttlSeconds && options.ttlSeconds > 0 ? Math.floor(options.ttlSeconds) : DEFAULT_CITATION_TTL_SECONDS;
  const maxCandidates = Math.min(Math.max(Number(options?.maxCandidates || 12) || 12, 4), 20);
  const maxQueries = Math.min(Math.max(Number(options?.maxQueries || 20) || 20, 5), 20);

  const visibilityCandidates = extractCandidates(html)
    .map((text) => {
      const { score, signals } = computeVisibilityScore(text, brand);
      return {
        text: text.slice(0, 420),
        score,
        signals,
        fingerprint: createFingerprint(title, text),
        reason:
          [
            signals.hasBrand ? 'brand-mention' : null,
            signals.numericClaims ? 'numeric-claim' : null,
            signals.evidenceLanguage ? 'evidence-language' : null,
            signals.definitionSignal ? 'definition-signal' : null,
          ]
            .filter(Boolean)
            .join(',') || 'structural-context',
      } as VisibilityCandidate;
    })
    .filter((candidate) => candidate.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxCandidates);

  const topicCandidates = extractTopicCandidates(title, h1, h2s);
  const entityCandidates = extractEntityCandidates(brand, title, h1);
  const brandQueries = buildBrandQueries({
    brand,
    title: title || h1,
    topicCandidates,
    citableBlocks: visibilityCandidates,
    maxQueries,
  });

  const citationLedger: CitationRecord[] = [];
  const seenFingerprints = new Set<string>();
  let duplicateCount = 0;
  let writeErrors = 0;

  for (const candidate of visibilityCandidates) {
    if (candidate.score < MIN_CITATION_SCORE) continue;

    const brag = bragAudit(candidate.text);
    if (!brag.approved) continue;

    if (seenFingerprints.has(candidate.fingerprint)) {
      duplicateCount += 1;
      continue;
    }
    seenFingerprints.add(candidate.fingerprint);

    if (kv) {
      const existing = await kvGetString(kv, `fingerprint:${candidate.fingerprint}`);
      if (existing) {
        duplicateCount += 1;
        continue;
      }
    }

    const record: CitationRecord = {
      id: crypto.randomUUID(),
      url,
      brand,
      title,
      description: metaDescription || candidate.text.slice(0, 180),
      score: candidate.score,
      signals: candidate.signals,
      fingerprint: candidate.fingerprint,
      extractedAt: Date.now(),
      ttl: ttlSeconds,
    };

    citationLedger.push(record);

    if (kv) {
      try {
        await writeCitation(kv, record);
      } catch {
        writeErrors += 1;
      }
    }
  }

  return {
    url,
    brand,
    fetched_at: new Date().toISOString(),
    cache_hit: Boolean(options?.cacheHit),
    page_signals: { title, meta_description: metaDescription, h1, h2_count: h2s.length, word_count: wordCount },
    visibility_candidates: visibilityCandidates,
    citation_ledger: citationLedger,
    topic_candidates: topicCandidates,
    entity_candidates: entityCandidates,
    brand_queries: brandQueries,
    summary: {
      examined: visibilityCandidates.length,
      persisted: citationLedger.length,
      duplicates: duplicateCount,
      write_errors: writeErrors,
      max_score: visibilityCandidates[0]?.score || 0,
    },
  };
}

async function ingestUrlDetailed(
  env: Env,
  url: string,
  brand: string,
  options?: { maxCandidates?: number; maxQueries?: number; ttlSeconds?: number },
): Promise<IngestionReport> {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    throw new Error('invalid_url');
  }

  if (!/^https?:$/.test(target.protocol)) throw new Error('invalid_protocol');
  if (target.username || target.password || isPrivateOrLocalHost(target.hostname)) {
    throw new Error('Blocked by SSRF firewall');
  }

  const kv = getKvBinding(env);
  const cachedKey = `cache:raw:${target.toString()}`;

  if (kv) {
    const cached = await kvGetString(kv, cachedKey);
    if (cached) {
      return await processExtracted(cached, target.toString(), brand, kv, {
        maxCandidates: options?.maxCandidates,
        maxQueries: options?.maxQueries,
        ttlSeconds: options?.ttlSeconds,
        cacheHit: true,
      });
    }
  }

  const html = await safeFetch(target.toString(), FETCH_TIMEOUT_MS, MAX_UPSTREAM_BYTES);

  if (kv) {
    try {
      await kvSetString(kv, cachedKey, html, RAW_CACHE_TTL_SECONDS);
    } catch {
      // best-effort
    }
  }

  return await processExtracted(html, target.toString(), brand, kv, {
    maxCandidates: options?.maxCandidates,
    maxQueries: options?.maxQueries,
    ttlSeconds: options?.ttlSeconds,
    cacheHit: false,
  });
}

export async function ingestUrl(env: Env, url: string, brand: string): Promise<CitationRecord[]> {
  const report = await ingestUrlDetailed(env, url, brand);
  return report.citation_ledger;
}

// ── Edge schema injection proxy ──────────────────────────────────────────────
async function fetchEdgeSchemasForUrl(pageUrl: string, env: Env): Promise<unknown[]> {
  const cacheKey = `fixpack:${pageUrl}`;
  const kv = env.FIXPACK_CACHE as { get(key: string, type?: 'json'): Promise<unknown>; put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>; } | undefined;

  if (kv) {
    try {
      const cached = await kv.get(cacheKey, 'json');
      if (Array.isArray(cached)) return cached;
    } catch {
      // fall back to API
    }
  }

  const apiBase = readEnvString(env, 'AIVIS_API') || readEnvString(env, 'AIVIS_ORIGIN');
  const internalToken = readEnvString(env, 'INTERNAL_TOKEN');
  if (!apiBase || !internalToken) return [];

  const endpoint = new URL('/api/internal/fixpacks/active', apiBase);
  endpoint.searchParams.set('url', pageUrl);

  const resp = await fetch(endpoint.toString(), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${internalToken}`,
      'x-worker-secret': internalToken,
      Accept: 'application/json',
    },
  });

  if (!resp.ok) return [];

  let body: { schemas?: unknown[] };
  try {
    body = (await resp.json()) as { schemas?: unknown[] };
  } catch {
    return [];
  }

  const schemas = Array.isArray(body?.schemas) ? body.schemas : [];

  if (kv) {
    try {
      await kv.put(cacheKey, JSON.stringify(schemas), { expirationTtl: 3600 });
    } catch {
      // best-effort
    }
  }

  return schemas;
}

async function proxyWithEdgeSchemaInjection(request: Request, env: Env): Promise<Response> {
  const originBase = readEnvString(env, 'AIVIS_ORIGIN');
  if (!originBase) {
    return Response.json({ error: 'edge_schema_injection_origin_not_configured' }, { status: 503 });
  }

  let originUrl: URL;
  try {
    originUrl = new URL(originBase);
  } catch {
    return Response.json({ error: 'edge_schema_injection_origin_invalid' }, { status: 503 });
  }

  const reqUrl = new URL(request.url);

  // Only proxy requests whose host matches the configured origin hostname.
  if (reqUrl.hostname.toLowerCase() !== originUrl.hostname.toLowerCase()) {
    return Response.json({ error: 'edge_schema_injection_origin_mismatch' }, { status: 403 });
  }

  const upstreamUrl = new URL(`${reqUrl.pathname}${reqUrl.search}`, originBase);
  const upstreamReq = new Request(upstreamUrl.toString(), request);
  const upstreamRes = await fetch(upstreamReq);

  const contentType = String(upstreamRes.headers.get('content-type') || '');
  if (!isHtmlContentType(contentType)) return upstreamRes;

  const schemas = await fetchEdgeSchemasForUrl(upstreamUrl.toString(), env);
  if (!schemas.length) return upstreamRes;

  const injection = schemas
    .map((schema) => `<script type="application/ld+json">${escapeJsonForScript(schema)}</script>`)
    .join('\n');

  return new HTMLRewriter()
    .on('head', {
      element(el) {
        el.append(injection, { html: true });
      },
    })
    .transform(upstreamRes);
}

// ── HTTP handlers ────────────────────────────────────────────────────────────
async function handleCitableExtract(request: Request, env: Env): Promise<Response> {
  let payload: ExtractPayload;
  try {
    payload = (await request.json()) as ExtractPayload;
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const rawUrl = String(payload.url || '').trim();
  if (!rawUrl) return Response.json({ error: 'url_required' }, { status: 400 });

  let target: URL;
  try {
    target = new URL(rawUrl);
  } catch {
    return Response.json({ error: 'invalid_url' }, { status: 400 });
  }

  if (!/^https?:$/.test(target.protocol)) return Response.json({ error: 'invalid_protocol' }, { status: 400 });
  if (target.username || target.password || isPrivateOrLocalHost(target.hostname)) {
    return Response.json({ error: 'private_or_local_host_blocked' }, { status: 400 });
  }

  const brand = cleanText(payload.brand_name ? String(payload.brand_name) : target.hostname.replace(/^www\./i, '').split('.')[0] || 'brand');
  const maxQueries = Math.min(Math.max(Number(payload.max_queries || 20) || 20, 5), 20);
  const maxBlocks = Math.min(Math.max(Number(payload.max_blocks || 12) || 12, 4), 20);
  const ttlSeconds = Math.min(Math.max(Number(payload.ttl_seconds || DEFAULT_CITATION_TTL_SECONDS) || DEFAULT_CITATION_TTL_SECONDS, 60), 60 * 60 * 24 * 30);

  try {
    const report = await ingestUrlDetailed(env, target.toString(), brand, { maxCandidates: maxBlocks, maxQueries, ttlSeconds });

    return Response.json({
      ok: true,
      url: report.url,
      brand: report.brand,
      fetched_at: report.fetched_at,
      cache_hit: report.cache_hit,
      page_signals: report.page_signals,
      visibility_candidates: report.visibility_candidates,
      citable_blocks: report.visibility_candidates,
      citation_ledger: report.citation_ledger,
      topic_candidates: report.topic_candidates,
      entity_candidates: report.entity_candidates,
      brand_queries: report.brand_queries,
      summary: report.summary,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'ingest_failed';
    if (message === 'Blocked by SSRF firewall' || message === 'invalid_protocol' || message === 'invalid_url') {
      return Response.json({ error: message }, { status: 400 });
    }
    return Response.json({ error: 'ingest_failed', message }, { status: 502 });
  }
}

async function handleRetrieve(request: Request, env: Env): Promise<Response> {
  let payload: RetrievePayload;
  try {
    payload = (await request.json()) as RetrievePayload;
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const brand = cleanText(String(payload.brand || ''));
  if (!brand) return Response.json({ error: 'brand_required' }, { status: 400 });

  const maxResults = Math.min(Math.max(Number(payload.max_results || 3) || 3, 1), 5);

  let operators: SearchOperator[];
  if (Array.isArray(payload.operators) && payload.operators.length > 0) {
    operators = (payload.operators as SearchOperator[]).slice(0, 4);
  } else {
    operators = compileSearchOperator(brand);
  }

  const kv = getKvBinding(env);
  const allEvents: RetrievalEvent[] = [];

  for (const op of operators) {
    try {
      const events = await runRetrieval(env, op, brand, maxResults);
      allEvents.push(...events);
    } catch {
      // one failing operator must not abort the run
    }
  }

  if (kv) {
    for (const event of allEvents) {
      try {
        await kv.put(`retrieval:${event.id}`, JSON.stringify(event), {
          expirationTtl: DEFAULT_CITATION_TTL_SECONDS,
          metadata: { brand, grade: event.grade?.grade || null, score: event.visibilityScore },
        });
      } catch {
        // best-effort
      }
    }
  }

  const gradeCounts = allEvents.reduce<Record<string, number>>((acc, e) => {
    const g = e.grade?.grade ?? 'F';
    acc[g] = (acc[g] ?? 0) + 1;
    return acc;
  }, {});

  const avgScore =
    allEvents.length > 0
      ? Math.round((allEvents.reduce((s, e) => s + e.visibilityScore, 0) / allEvents.length) * 10) / 10
      : 0;

  return Response.json({
    ok: true,
    brand,
    operators_executed: operators.length,
    events: allEvents,
    summary: { total: allEvents.length, grades: gradeCounts, avg_visibility_score: avgScore },
  });
}

async function handleKvRequest(request: Request, env: Env): Promise<Response> {
  if (!isWorkerAuthorized(request, env)) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }

  const kv = getKvBinding(env);
  if (!kv) {
    return Response.json({ error: 'kv_not_bound', message: 'Bind KV in wrangler.jsonc as KV (or browse_con).' }, { status: 500 });
  }

  const url = new URL(request.url);
  const key = String(url.searchParams.get('key') || '').trim();

  if (request.method === 'GET') {
    if (!key) {
      const prefix = String(url.searchParams.get('prefix') || '');
      const limitRaw = Number(url.searchParams.get('limit') || 100);
      const limit = Number.isFinite(limitRaw) ? Math.max(1, Math.min(1000, Math.round(limitRaw))) : 100;
      const cursor = String(url.searchParams.get('cursor') || '').trim();

      const listed = await kv.list({ prefix, limit, cursor: cursor || undefined });
      return Response.json({
        ok: true,
        mode: 'list',
        prefix,
        limit,
        keys: listed.keys,
        list_complete: listed.list_complete,
        cursor: listed.cursor || null,
      });
    }

    const value = await kv.get(key);
    return Response.json({ ok: true, mode: 'get', key, found: value !== null, value });
  }

  if (request.method === 'POST' || request.method === 'PUT') {
    let payload: KvWritePayload;
    try {
      payload = (await request.json()) as KvWritePayload;
    } catch {
      return Response.json({ error: 'invalid_json' }, { status: 400 });
    }

    const writeKey = String(payload.key || key || '').trim();
    if (!writeKey) return Response.json({ error: 'key_required' }, { status: 400 });

    const value = payload.value;
    if (typeof value !== 'string') {
      return Response.json({ error: 'value_must_be_string' }, { status: 400 });
    }

    const ttlRaw = Number(payload.ttlSeconds);
    const expirationTtl = Number.isFinite(ttlRaw) && ttlRaw > 0 ? Math.floor(ttlRaw) : undefined;
    const metadata = payload.metadata && typeof payload.metadata === 'object' ? (payload.metadata as Record<string, unknown>) : undefined;

    await kv.put(writeKey, value, { expirationTtl, metadata });

    return Response.json({ ok: true, mode: 'put', key: writeKey, expirationTtl: expirationTtl || null });
  }

  if (request.method === 'DELETE') {
    if (!key) return Response.json({ error: 'key_required' }, { status: 400 });
    await kv.delete(key);
    return Response.json({ ok: true, mode: 'delete', key });
  }

  return Response.json({ error: 'method_not_allowed' }, { status: 405 });
}

// ── Worker entry ─────────────────────────────────────────────────────────────
const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/api/health') {
      return Response.json({
        ok: true,
        service: 'browser-worker',
        ingestion_engine: true,
        kv_bound: !!getKvBinding(env),
      });
    }

    if (url.pathname === '/api/kv') {
      return handleKvRequest(request, env);
    }

    if (
      request.method === 'POST' &&
      (url.pathname === '/api/citable-extract' || url.pathname === '/api/ingest')
    ) {
      if (!isWorkerAuthorized(request, env)) {
        return Response.json({ error: 'unauthorized' }, { status: 401 });
      }
      return handleCitableExtract(request, env);
    }

    if (request.method === 'POST' && url.pathname === '/api/retrieve') {
      if (!isWorkerAuthorized(request, env)) {
        return Response.json({ error: 'unauthorized' }, { status: 401 });
      }
      return handleRetrieve(request, env);
    }

    if (
      isTruthy(readEnvString(env, 'EDGE_SCHEMA_INJECT_ENABLED')) &&
      (request.method === 'GET' || request.method === 'HEAD') &&
      !url.pathname.startsWith('/api/')
    ) {
      return proxyWithEdgeSchemaInjection(request, env);
    }

    return Response.json({ error: 'not_found' }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;

export default {
  async fetch(request, env, ctx) {
    // write a key-value pair
    await env.KV.put('KEY', 'VALUE');

    // read a key-value pair
    const value = await env.KV.get('KEY');

    // list all key-value pairs
    const allKeys = await env.KV.list();

    // delete a key-value pair
    await env.KV.delete('KEY');

    // return a Workers response
    return new Response(
      JSON.stringify({
        value: value,
        allKeys: allKeys,
      }),
    );
  }
}