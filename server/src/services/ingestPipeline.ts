import { createHash } from 'crypto';
import { getPool } from './postgresql.js';
import { extractPage } from './firecrawlService.js';

export interface EnrichmentSchema {
  required?: string[];
  properties?: Record<string, unknown>;
}

function normalizeUrl(url: string): string {
  return url.toLowerCase().trim();
}

function validateAgainstSchema(data: Record<string, unknown>, schema?: EnrichmentSchema): Record<string, unknown> {
  if (!schema) return data;

  const required = Array.isArray(schema.required) ? schema.required : [];
  for (const key of required) {
    if (!(key in data)) {
      throw new Error(`Schema enforcement failed: missing required key "${key}"`);
    }
  }

  if (schema.properties && Object.keys(schema.properties).length > 0) {
    const allowed = new Set(Object.keys(schema.properties));
    return Object.fromEntries(Object.entries(data).filter(([key]) => allowed.has(key)));
  }

  return data;
}

/**
 * Cache-first extraction pipeline.
 * - SHA-256 hash key for idempotent URL lookups
 * - 24-hour cache TTL in extraction_cache
 * - Firecrawl extraction on cache miss
 * - Atomic upsert to prevent race-condition duplicates
 */
export async function getCachedOrFreshExtraction(
  url: string,
  schema?: EnrichmentSchema,
  forceRefresh = false,
): Promise<Record<string, unknown>> {
  const pool = getPool();
  const normalizedUrl = normalizeUrl(url);
  const urlHash = createHash('sha256').update(normalizedUrl).digest('hex');

  if (!forceRefresh) {
    const cached = await pool.query(
      `SELECT data
       FROM extraction_cache
       WHERE url_hash = $1
         AND created_at > NOW() - INTERVAL '24 hours'
       LIMIT 1`,
      [urlHash],
    );

    if (cached.rows.length > 0) {
      console.info(`[IngestPipeline] Cache hit for ${normalizedUrl}`);
      const payload = cached.rows[0].data as Record<string, unknown>;
      return validateAgainstSchema(payload, schema);
    }
  }

  console.info(`[IngestPipeline] Running Firecrawl extraction for ${normalizedUrl}`);
  const enrichment = await extractPage(normalizedUrl);

  const extractedPayload: Record<string, unknown> = {
    markdown: enrichment.markdown,
    html: enrichment.html ?? '',
    links: enrichment.links,
    title: enrichment.title ?? '',
    description: enrichment.description ?? '',
    language: enrichment.language ?? '',
    extracted_at: enrichment.extractedAt,
    method: enrichment.method,
  };

  const schemaValidatedPayload = validateAgainstSchema(extractedPayload, schema);

  await pool.query(
    `INSERT INTO extraction_cache (url_hash, url, data, created_at)
     VALUES ($1, $2, $3::jsonb, NOW())
     ON CONFLICT (url_hash) DO UPDATE
     SET data = EXCLUDED.data,
         created_at = NOW()`,
    [urlHash, normalizedUrl, JSON.stringify(schemaValidatedPayload)],
  );

  return schemaValidatedPayload;
}
