import { createHash } from 'crypto';
import { getRedis } from '../redis.js';
import { normalizePublicHttpUrl } from '../../lib/urlSafety.js';

export type FrontierSource = 'llm' | 'serp' | 'backlink' | 'sitemap' | 'competitor' | 'seed' | 'unknown';

export interface FrontierPriorityInput {
  source: FrontierSource;
  intent: number;
  freshness: number;
  authority: number;
  depth: number;
}

export interface FrontierEnqueueInput {
  url: string;
  priority: number;
  source: FrontierSource;
  topic?: string;
  confidence?: number;
  metadata?: Record<string, unknown>;
}

export interface FrontierDequeueResult {
  url: string;
  priority: number;
}

export interface FrontierStats {
  queueSize: number;
  inflight: number;
  seen: number;
}

export interface FrontierMetadata {
  url: string;
  source: FrontierSource;
  priority: number;
  topic: string | null;
  confidence: number;
  discovered_at: string;
  metadata: Record<string, unknown>;
}

const SOURCE_WEIGHT: Record<FrontierSource, number> = {
  llm: 1.0,
  serp: 0.9,
  backlink: 0.8,
  sitemap: 0.6,
  competitor: 0.75,
  seed: 0.65,
  unknown: 0.5,
};

const KEY_PREFIX = String(process.env.CRAWL_FRONTIER_PREFIX || 'crawl').trim() || 'crawl';
const DOMAIN_DELAY_SECONDS = Number(process.env.CRAWL_DOMAIN_DELAY_SECONDS || 2);
const DEFAULT_INFLIGHT_TIMEOUT_MS = Number(process.env.CRAWL_INFLIGHT_TIMEOUT_MS || 30_000);
const DEFAULT_RECOVERY_PRIORITY = Number(process.env.CRAWL_RECOVERY_PRIORITY || 0.5);
const DEFAULT_RETRY_DECAY = Number(process.env.CRAWL_RETRY_DECAY || 0.9);

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value < 0) return 0;
  if (value > 1) return 1;
  return value;
}

function toPriority(value: number): number {
  return Number(clamp01(value).toFixed(6));
}

function sourceWeight(source: FrontierSource): number {
  return SOURCE_WEIGHT[source] ?? SOURCE_WEIGHT.unknown;
}

function normalizeUrl(url: string): string | null {
  const normalized = normalizePublicHttpUrl(url);
  if (!normalized.ok) return null;

  const parsed = new URL(normalized.url);
  parsed.hash = '';

  for (const key of [...parsed.searchParams.keys()]) {
    if (key.toLowerCase().startsWith('utm_')) {
      parsed.searchParams.delete(key);
    }
  }

  // Keep consistent canonical URLs in queue members.
  parsed.pathname = parsed.pathname.replace(/\/+$/, '') || '/';
  return parsed.toString();
}

function domainFromUrl(url: string): string | null {
  try {
    return new URL(url).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return null;
  }
}

function metaKeyForUrl(url: string): string {
  return createHash('sha1').update(url).digest('hex');
}

const DEQUEUE_LUA = `
local top = redis.call('ZREVRANGE', KEYS[1], 0, 0, 'WITHSCORES')
if not top or #top == 0 then
  return nil
end
local url = top[1]
local score = top[2]
redis.call('ZREM', KEYS[1], url)
redis.call('ZADD', KEYS[2], ARGV[1], url)
redis.call('HSET', KEYS[3], url, score)
return {url, score}
`;

export function computeFrontierPriority(input: FrontierPriorityInput): number {
  const score =
    clamp01(input.intent) * 0.3 +
    clamp01(input.authority) * 0.25 +
    clamp01(input.freshness) * 0.2 +
    sourceWeight(input.source) * 0.15 +
    (1 - clamp01(input.depth)) * 0.1;

  return toPriority(score);
}

export class FrontierQueue {
  private readonly frontierKey = `${KEY_PREFIX}:frontier`;
  private readonly seenKey = `${KEY_PREFIX}:seen`;
  private readonly inflightKey = `${KEY_PREFIX}:inflight`;
  private readonly inflightPriorityKey = `${KEY_PREFIX}:inflight:priority`;
  private readonly metaKey = `${KEY_PREFIX}:meta`;

  async enqueue(input: FrontierEnqueueInput): Promise<boolean> {
    const redis = getRedis();
    if (!redis) return false;

    const normalizedUrl = normalizeUrl(input.url);
    if (!normalizedUrl) return false;

    const priority = toPriority(input.priority);
    const discoveredAt = new Date().toISOString();
    const seenAdded = await redis.sadd(this.seenKey, normalizedUrl);

    if (seenAdded === 0) {
      const currentScoreRaw = await redis.zscore(this.frontierKey, normalizedUrl);
      const currentScore = currentScoreRaw ? Number(currentScoreRaw) : null;
      if (currentScore !== null && Number.isFinite(currentScore) && priority > currentScore) {
        await redis.zadd(this.frontierKey, priority, normalizedUrl);
      }
      return false;
    }

    const payload = {
      url: normalizedUrl,
      source: input.source,
      priority,
      topic: input.topic || null,
      confidence: clamp01(Number(input.confidence ?? 0.5)),
      discovered_at: discoveredAt,
      metadata: input.metadata || {},
    };

    await redis.zadd(this.frontierKey, priority, normalizedUrl);
    await redis.hset(this.metaKey, metaKeyForUrl(normalizedUrl), JSON.stringify(payload));
    return true;
  }

  async enqueueBatch(inputs: FrontierEnqueueInput[]): Promise<{ added: number; skipped: number }> {
    let added = 0;
    let skipped = 0;

    for (const input of inputs) {
      const ok = await this.enqueue(input);
      if (ok) {
        added++;
      } else {
        skipped++;
      }
    }

    return { added, skipped };
  }

  async dequeue(): Promise<FrontierDequeueResult | null> {
    const redis = getRedis();
    if (!redis) return null;

    const now = new Date().getTime();
    const result = (await redis.eval(
      DEQUEUE_LUA,
      3,
      this.frontierKey,
      this.inflightKey,
      this.inflightPriorityKey,
      now,
    )) as [string, string] | null;

    if (!result || result.length < 2) return null;

    return {
      url: String(result[0]),
      priority: Number(result[1]),
    };
  }

  async canCrawl(url: string): Promise<boolean> {
    const redis = getRedis();
    if (!redis) return true;

    const domain = domainFromUrl(url);
    if (!domain) return false;

    const key = `rate:domain:${domain}`;
    const set = await redis.set(key, '1', 'EX', DOMAIN_DELAY_SECONDS, 'NX');
    return set === 'OK';
  }

  async requeue(url: string, priority?: number): Promise<void> {
    const redis = getRedis();
    if (!redis) return;

    const normalizedUrl = normalizeUrl(url);
    if (!normalizedUrl) return;

    const previousPriorityRaw = await redis.hget(this.inflightPriorityKey, normalizedUrl);
    const previousPriority = previousPriorityRaw ? Number(previousPriorityRaw) : DEFAULT_RECOVERY_PRIORITY;
    const nextPriority = priority !== undefined
      ? toPriority(priority)
      : toPriority(previousPriority * DEFAULT_RETRY_DECAY);

    await redis.zrem(this.inflightKey, normalizedUrl);
    await redis.hdel(this.inflightPriorityKey, normalizedUrl);
    await redis.zadd(this.frontierKey, nextPriority, normalizedUrl);
  }

  async complete(url: string): Promise<void> {
    const redis = getRedis();
    if (!redis) return;

    const normalizedUrl = normalizeUrl(url);
    if (!normalizedUrl) return;

    await redis.zrem(this.inflightKey, normalizedUrl);
    await redis.hdel(this.inflightPriorityKey, normalizedUrl);
    await redis.hdel(this.metaKey, metaKeyForUrl(normalizedUrl));
  }

  async getMetadata(url: string): Promise<FrontierMetadata | null> {
    const redis = getRedis();
    if (!redis) return null;

    const normalizedUrl = normalizeUrl(url);
    if (!normalizedUrl) return null;

    const raw = await redis.hget(this.metaKey, metaKeyForUrl(normalizedUrl));
    if (!raw) return null;

    try {
      const parsed = JSON.parse(raw) as FrontierMetadata;
      if (!parsed || typeof parsed !== 'object') return null;
      return parsed;
    } catch {
      return null;
    }
  }

  async recoverStuckJobs(timeoutMs: number = DEFAULT_INFLIGHT_TIMEOUT_MS): Promise<number> {
    const redis = getRedis();
    if (!redis) return 0;

    const cutoff = new Date().getTime() - timeoutMs;
    const stuck = await redis.zrangebyscore(this.inflightKey, 0, cutoff);
    if (!Array.isArray(stuck) || stuck.length === 0) return 0;

    let recovered = 0;
    for (const url of stuck) {
      const previousPriorityRaw = await redis.hget(this.inflightPriorityKey, url);
      const previousPriority = previousPriorityRaw ? Number(previousPriorityRaw) : DEFAULT_RECOVERY_PRIORITY;
      const recoveryPriority = toPriority(Math.max(DEFAULT_RECOVERY_PRIORITY, previousPriority * DEFAULT_RETRY_DECAY));

      await redis.zrem(this.inflightKey, url);
      await redis.hdel(this.inflightPriorityKey, url);
      await redis.zadd(this.frontierKey, recoveryPriority, url);
      recovered++;
    }

    return recovered;
  }

  async getStats(): Promise<FrontierStats> {
    const redis = getRedis();
    if (!redis) return { queueSize: 0, inflight: 0, seen: 0 };

    const [queueSizeRaw, inflightRaw, seenRaw] = await Promise.all([
      redis.zcard(this.frontierKey),
      redis.zcard(this.inflightKey),
      redis.scard(this.seenKey),
    ]);

    return {
      queueSize: Number(queueSizeRaw || 0),
      inflight: Number(inflightRaw || 0),
      seen: Number(seenRaw || 0),
    };
  }
}

let frontierQueueInstance: FrontierQueue | null = null;
let frontierRecoveryIntervalId: ReturnType<typeof setInterval> | null = null;

export function getFrontierQueue(): FrontierQueue {
  if (frontierQueueInstance) return frontierQueueInstance;
  frontierQueueInstance = new FrontierQueue();
  return frontierQueueInstance;
}

export function startFrontierRecoveryLoop(intervalMs: number = 60_000): void {
  if (frontierRecoveryIntervalId) return;

  frontierRecoveryIntervalId = setInterval(async () => {
    try {
      const recovered = await getFrontierQueue().recoverStuckJobs();
      if (recovered > 0) {
        console.log(`[frontier-queue] recovered_stuck_jobs=${recovered}`);
      }
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[frontier-queue] recovery loop error: ${message}`);
    }
  }, intervalMs);
}

export function stopFrontierRecoveryLoop(): void {
  if (!frontierRecoveryIntervalId) return;
  clearInterval(frontierRecoveryIntervalId);
  frontierRecoveryIntervalId = null;
}
