type CitableExtractRequest = {
  url?: string;
  brand_name?: string;
  max_queries?: number;
  max_blocks?: number;
};

type CitableBlock = {
  text: string;
  reason: string;
  source: 'body';
};

type SchemaFixpackResponse = {
  schemas?: unknown[];
};

export interface Env {
  FIXPACK_CACHE?: KVNamespace;

  AIVIS_API?: string;
  AIVIS_ORIGIN?: string;
  INTERNAL_TOKEN?: string;

  BROWSER_WORKER_SECRET?: string;

  EDGE_SCHEMA_INJECT_ENABLED?: string;
}

function readEnvString(env: unknown, key: string): string {
  const value = (env as Record<string, unknown> | undefined)?.[key];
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

async function fetchEdgeSchemasForUrl(pageUrl: string, env: unknown): Promise<unknown[]> {
  const cacheKey = `fixpack:${pageUrl}`;
  const kv = (env as { FIXPACK_CACHE?: { get(key: string, type?: 'json'): Promise<unknown>; put(key: string, value: string, opts?: { expirationTtl?: number }): Promise<void>; }; } | undefined)?.FIXPACK_CACHE;

  if (kv) {
    try {
      const cached = await kv.get(cacheKey, 'json');
      if (Array.isArray(cached)) return cached;
    } catch {
      // ignore KV read errors and fall back to API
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

  let body: SchemaFixpackResponse;
  try {
    body = (await resp.json()) as SchemaFixpackResponse;
  } catch {
    return [];
  }

  const schemas = Array.isArray(body?.schemas) ? body.schemas : [];

  if (kv) {
    try {
      await kv.put(cacheKey, JSON.stringify(schemas), { expirationTtl: 3600 });
    } catch {
      // ignore KV write errors
    }
  }

  return schemas;
}

async function proxyWithEdgeSchemaInjection(request: Request, env: unknown): Promise<Response> {
  const originBase = readEnvString(env, 'AIVIS_ORIGIN');
  if (!originBase) {
    return Response.json(
      { error: 'edge_schema_injection_origin_not_configured' },
      { status: 503 },
    );
  }

  let originUrl: URL;
  try {
    originUrl = new URL(originBase);
  } catch {
    return Response.json(
      { error: 'edge_schema_injection_origin_invalid' },
      { status: 503 },
    );
  }

  const reqUrl = new URL(request.url);

  // Only proxy requests whose host matches the configured origin hostname.
  // Prevents this worker from being used as an open proxy for arbitrary paths.
  if (reqUrl.hostname.toLowerCase() !== originUrl.hostname.toLowerCase()) {
    return Response.json(
      { error: 'edge_schema_injection_origin_mismatch' },
      { status: 403 },
    );
  }

  const upstreamUrl = new URL(`${reqUrl.pathname}${reqUrl.search}`, originBase);

  const upstreamReq = new Request(upstreamUrl.toString(), request);
  const upstreamRes = await fetch(upstreamReq);

  const contentType = String(upstreamRes.headers.get('content-type') || '');
  if (!isHtmlContentType(contentType)) return upstreamRes;

  const pageUrl = upstreamUrl.toString();
  const schemas = await fetchEdgeSchemasForUrl(pageUrl, env);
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

function readWorkerSecret(env: unknown): string {
  return String((env as { BROWSER_WORKER_SECRET?: string } | undefined)?.BROWSER_WORKER_SECRET || '').trim();
}

function isWorkerAuthorized(request: Request, env: unknown): boolean {
  const expected = readWorkerSecret(env);
  if (!expected) return false;

  const headerSecret = String(request.headers.get('x-aivis-worker-secret') || '').trim();
  if (headerSecret && headerSecret === expected) return true;

  const authHeader = String(request.headers.get('authorization') || '').trim();
  if (authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim() === expected;
  }

  return false;
}

function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/\.$/, '');

  if (host === 'localhost' || host === '::1' || host.endsWith('.local')) return true;

  if (host === '0.0.0.0' || host === 'metadata.google.internal') return true;

  if (/^127\./.test(host)) return true;
  if (/^10\./.test(host)) return true;
  if (/^192\.168\./.test(host)) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;

  // IPv6 link-local / unique-local / loopback
  if (/^fc00:/i.test(host) || /^fd00:/i.test(host) || /^fe80:/i.test(host)) return true;
  if (/^::1$/i.test(host)) return true;

  return false;
}

async function safeFetch(url: string, timeoutMs = 12000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'user-agent': 'AiVIS-Cite-Ledger-Worker/1.0',
        accept: 'text/html,application/xhtml+xml',
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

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
  return decodeHtmlEntities(input)
    .replace(/\s+/g, ' ')
    .trim();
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
  const match = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i').exec(html);
  return cleanText(match?.[1] || '');
}

function extractMetaDescription(html: string): string {
  const match = /<meta\s+name=["']description["']\s+content=["']([^"']+)["'][^>]*>/i.exec(html)
    || /<meta\s+content=["']([^"']+)["']\s+name=["']description["'][^>]*>/i.exec(html);
  return cleanText(match?.[1] || '');
}

function extractHeadings(html: string, tag: 'h1' | 'h2'): string[] {
  const out: string[] = [];
  const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'gi');
  let match: RegExpExecArray | null;
  while ((match = regex.exec(html))) {
    const value = cleanText(match[1] || '');
    if (value.length >= 6) out.push(value);
  }
  return Array.from(new Set(out));
}

function scoreParagraph(para: string, brand: string): { score: number; reason: string } {
  const lower = para.toLowerCase();
  const brandLower = brand.toLowerCase();

  const hasBrand = brandLower.length > 1 && lower.includes(brandLower);
  const hasNumericClaim = /\b\d+(?:\.\d+)?%?\b/.test(para);
  const hasCitationVerb = /(according to|source|cited|evidence|study|report|data)/i.test(para);
  const hasDefinition = /(is |means |defined as|refers to)/i.test(para);

  let score = 0;
  if (hasBrand) score += 5;
  if (hasNumericClaim) score += 3;
  if (hasCitationVerb) score += 3;
  if (hasDefinition) score += 2;
  if (para.length >= 120 && para.length <= 420) score += 2;

  const reasons: string[] = [];
  if (hasBrand) reasons.push('brand-mention');
  if (hasNumericClaim) reasons.push('numeric-claim');
  if (hasCitationVerb) reasons.push('evidence-language');
  if (hasDefinition) reasons.push('definition-signal');
  if (reasons.length === 0) reasons.push('structural-context');

  return { score, reason: reasons.join(',') };
}

function extractCitableBlocks(bodyText: string, brand: string, maxBlocks: number): CitableBlock[] {
  const rawParagraphs = bodyText
    .split(/\n{2,}/g)
    .map((p) => cleanText(p))
    .filter((p) => p.length >= 90);

  const ranked = rawParagraphs
    .map((paragraph) => {
      const { score, reason } = scoreParagraph(paragraph, brand);
      return { paragraph, score, reason };
    })
    .filter((entry) => entry.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxBlocks);

  return ranked.map((entry) => ({
    text: entry.paragraph.slice(0, 420),
    reason: entry.reason,
    source: 'body',
  }));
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
  citableBlocks: CitableBlock[];
  maxQueries: number;
}): string[] {
  const { brand, title, topicCandidates, citableBlocks, maxQueries } = params;
  const queries: string[] = [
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

  if (title) {
    queries.push(`what is ${title.toLowerCase()}`);
  }

  for (const block of citableBlocks.slice(0, 6)) {
    const fragment = block.text
      .split(/[.!?]/g)[0]
      ?.replace(/"/g, '')
      .trim()
      .slice(0, 80);
    if (fragment && fragment.length >= 28) {
      queries.push(`"${fragment}" ${brand}`);
    }
  }

  return Array.from(new Set(queries.map((q) => cleanText(q)))).slice(0, maxQueries);
}

async function handleCitableExtract(request: Request): Promise<Response> {
  let payload: CitableExtractRequest;
  try {
    payload = (await request.json()) as CitableExtractRequest;
  } catch {
    return Response.json({ error: 'invalid_json' }, { status: 400 });
  }

  const rawUrl = String(payload.url || '').trim();
  if (!rawUrl) {
    return Response.json({ error: 'url_required' }, { status: 400 });
  }

  let target: URL;
  try {
    target = new URL(rawUrl);
  } catch {
    return Response.json({ error: 'invalid_url' }, { status: 400 });
  }

  if (!/^https?:$/.test(target.protocol)) {
    return Response.json({ error: 'invalid_protocol' }, { status: 400 });
  }
  if (isPrivateOrLocalHost(target.hostname)) {
    return Response.json({ error: 'private_or_local_host_blocked' }, { status: 400 });
  }

  const brand = cleanText(payload.brand_name || target.hostname.replace(/^www\./i, '').split('.')[0] || 'brand');
  const maxQueries = Math.min(Math.max(Number(payload.max_queries || 20) || 20, 5), 20);
  const maxBlocks = Math.min(Math.max(Number(payload.max_blocks || 12) || 12, 4), 20);

  const upstream = await safeFetch(target.toString());

  if (!upstream.ok) {
    return Response.json({ error: 'upstream_fetch_failed', status: upstream.status }, { status: 502 });
  }

  const html = (await upstream.text()).slice(0, 2_000_000);
  const title = extractSingleTag(html, 'title');
  const metaDescription = extractMetaDescription(html);
  const h1 = extractHeadings(html, 'h1')[0] || '';
  const h2s = extractHeadings(html, 'h2');
  const bodyText = stripHtmlToText(html);
  const wordCount = bodyText.split(/\s+/g).filter(Boolean).length;

  const citableBlocks = extractCitableBlocks(bodyText, brand, maxBlocks);
  const topicCandidates = extractTopicCandidates(title, h1, h2s);
  const entityCandidates = extractEntityCandidates(brand, title, h1);
  const brandQueries = buildBrandQueries({
    brand,
    title: title || h1,
    topicCandidates,
    citableBlocks,
    maxQueries,
  });

  return Response.json({
    url: target.toString(),
    fetched_at: new Date().toISOString(),
    page_signals: {
      title,
      meta_description: metaDescription,
      h1,
      h2_count: h2s.length,
      word_count: wordCount,
    },
    citable_blocks: citableBlocks,
    topic_candidates: topicCandidates,
    entity_candidates: entityCandidates,
    brand_queries: brandQueries,
  });
}

export default {
  async fetch(request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'GET' && url.pathname === '/api/health') {
      return Response.json({
        ok: true,
        service: 'browser-worker',
        schema_injection: isTruthy(readEnvString(env, 'EDGE_SCHEMA_INJECT_ENABLED')),
      });
    }

    if (request.method === 'POST' && url.pathname === '/api/citable-extract') {
      if (!isWorkerAuthorized(request, env)) {
        return Response.json({ error: 'unauthorized' }, { status: 401 });
      }
      return handleCitableExtract(request);
    }

    if (
      isTruthy(readEnvString(env, 'EDGE_SCHEMA_INJECT_ENABLED')) &&
      request.method === 'GET' &&
      !url.pathname.startsWith('/api/')
    ) {
      return proxyWithEdgeSchemaInjection(request, env);
    }

    return Response.json({ error: 'not_found' }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;

