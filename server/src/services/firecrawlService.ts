/**
 * firecrawlService.ts — Firecrawl API integration for citation and answer enrichment.
 *
 * Standard Plan: 50 concurrent browsers, 500 requests per minute (/scrape endpoint)
 * Queue strategy: p-queue with concurrency=45 (headroom below 50), intervalCap=8 (stay <500 RPM)
 *
 * Roles (alignment+ tier):
 *   1. Citation Enrichment: Full-page extraction for citation validation and authority signals
 *   2. Answer Block Gap Detection: Competitor answer pattern extraction for prompt intelligence
 *
 * Resilience:
 *   - Queue depth monitoring (warn at 100+ pending, throttle UI at 150+)
 *   - Exponential backoff with jitter on 429 errors (up to 5 retries)
 *   - Individual request timeout: 30s (accounts for queue wait + extraction time)
 *   - Always use /extract (single page), never /crawl (site-wide, high concurrency overhead)
 */

import PQueue from 'p-queue';
import { randomInt } from 'crypto';
import { getRedis } from '../infra/redis.js';

// ── Configuration ─────────────────────────────────────────────────────────

const FIRECRAWL_API_KEY = process.env.FIRECRAWL_API_KEY?.trim() || '';
const FIRECRAWL_BASE_URL = 'https://api.firecrawl.dev/v1';

// Standard Plan: 50 concurrent browsers, 500 RPM
const QUEUE_CONCURRENCY = 45; // stay slightly under 50
const QUEUE_INTERVAL_MS = 1000;
const QUEUE_INTERVAL_CAP = 8; // ~8 reqs/sec = ~480 RPM (safe headroom)
const QUEUE_DEPTH_WARN = 100; // UI warning threshold
const QUEUE_DEPTH_THROTTLE = 150; // UI throttle threshold

const REQUEST_TIMEOUT_MS = 30_000; // 30s (accounts for queue wait + extraction)
const RETRY_ATTEMPTS = 5;

const CACHE_TTL_SECONDS = 60 * 60 * 24; // 24h extraction cache

// ── Queue Instance ────────────────────────────────────────────────────────

let auditQueue: PQueue | null = null;

function getQueue(): PQueue {
  if (!auditQueue) {
    auditQueue = new PQueue({
      concurrency: QUEUE_CONCURRENCY,
      interval: QUEUE_INTERVAL_MS,
      intervalCap: QUEUE_INTERVAL_CAP,
    });
  }
  return auditQueue;
}

// ── Types ─────────────────────────────────────────────────────────────────

export interface FirecrawlExtractResult {
  success: boolean;
  data: {
    markdown: string;
    html?: string;
    links: string[];
    screenshot?: string;
    metadata?: {
      title?: string;
      description?: string;
      language?: string;
      sourceURL: string;
    };
  };
}

export interface FirecrawlEnrichment {
  markdown: string;
  html?: string;
  links: string[];
  title?: string;
  description?: string;
  language?: string;
  extractedAt: string; // ISO timestamp
  method: 'firecrawl';
}

// ── Availability & Auth ───────────────────────────────────────────────────

export function isFirecrawlAvailable(): boolean {
  return !!FIRECRAWL_API_KEY;
}

// ── Exponential Backoff with Jitter ───────────────────────────────────────

async function withBackoff<T>(
  operation: () => Promise<T>,
  attempt = 0,
): Promise<T> {
  try {
    return await operation();
  } catch (err: any) {
    // Check for 429 (rate limit)
    if (err.status === 429 && attempt < RETRY_ATTEMPTS) {
      // Exponential backoff: 2^attempt * 1000 + random jitter
      const baseDelay = Math.pow(2, attempt) * 1000;
      const jitter = randomInt(0, 1000);
      const delay = baseDelay + jitter;

      console.warn(
        `[Firecrawl] Rate limited (429). Retry ${attempt + 1}/${RETRY_ATTEMPTS} after ${Math.round(delay)}ms`,
      );

      await new Promise((resolve) => setTimeout(resolve, delay));
      return withBackoff(operation, attempt + 1);
    }

    // Re-throw if not retriable
    throw err;
  }
}

// ── Queue Depth Monitoring ────────────────────────────────────────────────

export function getQueueStatus(): {
  pending: number;
  running: number;
  isWarning: boolean;
  isThrottled: boolean;
} {
  const queue = getQueue();
  const pending = queue.size;
  const running = queue.pending;

  return {
    pending,
    running,
    isWarning: pending >= QUEUE_DEPTH_WARN,
    isThrottled: pending >= QUEUE_DEPTH_THROTTLE,
  };
}

// ── Redis Caching ─────────────────────────────────────────────────────────

function cacheKey(url: string): string {
  // Normalize URL to avoid duplicate caching of same page with different params
  const normalized = url.split('?')[0].split('#')[0].toLowerCase();
  return `firecrawl:extract:${Buffer.from(normalized).toString('base64')}`;
}

async function getCached(url: string): Promise<FirecrawlEnrichment | null> {
  const redis = getRedis();
  if (!redis) return null;

  try {
    const key = cacheKey(url);
    const raw = await redis.get(key);
    if (!raw) return null;
    return JSON.parse(raw) as FirecrawlEnrichment;
  } catch (err: any) {
    console.warn(`[Firecrawl] Cache read failed: ${err?.message}`);
    return null;
  }
}

async function setCached(url: string, data: FirecrawlEnrichment): Promise<void> {
  const redis = getRedis();
  if (!redis) return;

  try {
    const key = cacheKey(url);
    await redis.setex(key, CACHE_TTL_SECONDS, JSON.stringify(data));
  } catch (err: any) {
    console.warn(`[Firecrawl] Cache write failed: ${err?.message}`);
  }
}

// ── Main Extraction ───────────────────────────────────────────────────────

/**
 * Extract page via Firecrawl /extract endpoint with queue-based throttling.
 * Returns cached result if available (24h TTL).
 * Handles 429 backoff automatically with exponential jitter.
 */
export async function extractPage(url: string): Promise<FirecrawlEnrichment> {
  // Check cache first
  const cached = await getCached(url);
  if (cached) {
    console.log(`[Firecrawl] Cache hit for ${url}`);
    return cached;
  }

  // Check queue depth
  const status = getQueueStatus();
  if (status.isThrottled) {
    throw new Error(
      `[Firecrawl] Queue throttled (${status.pending} pending). Please retry in 5–10 seconds.`,
    );
  }

  if (status.isWarning) {
    console.warn(
      `[Firecrawl] Queue at warning level: ${status.pending} pending jobs`,
    );
  }

  // Queue the extraction with backoff
  const result = (await getQueue().add(
    () =>
      withBackoff(async () => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

        try {
          const res = await fetch(`${FIRECRAWL_BASE_URL}/extract`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${FIRECRAWL_API_KEY}`,
            },
            body: JSON.stringify({
              url,
              formats: ['markdown', 'html'],
              timeout: REQUEST_TIMEOUT_MS - 2000, // Leave 2s buffer for API overhead
            }),
            signal: controller.signal,
          });

          if (!res.ok) {
            const body = await res.text().catch(() => '(no body)');
            const err: any = new Error(
              `[Firecrawl] HTTP ${res.status}: ${body.slice(0, 200)}`,
            );
            err.status = res.status;
            throw err;
          }

          const json = (await res.json()) as FirecrawlExtractResult;

          if (!json.success) {
            throw new Error(`[Firecrawl] API returned success=false: ${JSON.stringify(json)}`);
          }

          // Cache and return
          const enrichment: FirecrawlEnrichment = {
            markdown: json.data.markdown,
            html: json.data.html,
            links: json.data.links || [],
            title: json.data.metadata?.title,
            description: json.data.metadata?.description,
            language: json.data.metadata?.language,
            extractedAt: new Date().toISOString(),
            method: 'firecrawl',
          };

          await setCached(url, enrichment);
          return enrichment;
        } finally {
          clearTimeout(timer);
        }
      }),
  )) as FirecrawlEnrichment;

  return result;
}

// ── Health Check ──────────────────────────────────────────────────────────

export async function healthCheck(): Promise<{
  available: boolean;
  message: string;
  queueStatus: ReturnType<typeof getQueueStatus>;
}> {
  const status = getQueueStatus();

  if (!isFirecrawlAvailable()) {
    return {
      available: false,
      message: 'FIRECRAWL_API_KEY not configured',
      queueStatus: status,
    };
  }

  // Optional: Could do a lightweight test request here
  return {
    available: true,
    message: 'Ready',
    queueStatus: status,
  };
}
