import { getPool } from '../services/postgresql.js';
import { getFrontierQueue, type FrontierMetadata } from '../infra/queues/frontierQueue.js';

let frontierInterval: ReturnType<typeof setInterval> | null = null;
let inFlight = false;

function toCanonicalDomain(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return null;
  }
}

async function persistDiscoveredCompetitor(url: string, metadata: FrontierMetadata | null): Promise<boolean> {
  const userId = metadata?.metadata?.user_id;
  const workspaceId = metadata?.metadata?.workspace_id;
  const source = String(metadata?.source || metadata?.metadata?.source || 'unknown');

  if (typeof userId !== 'string' || !userId.trim()) return false;
  if (typeof workspaceId !== 'string' || !workspaceId.trim()) return false;
  if (source !== 'competitor' && source !== 'seed') return false;

  const canonicalDomain = toCanonicalDomain(url);
  if (!canonicalDomain) return false;

  const competitorUrl = `https://${canonicalDomain}`;
  const nickname = canonicalDomain.split('.')[0] || canonicalDomain;

  const pool = getPool();
  const result = await pool.query(
    `INSERT INTO competitor_tracking
       (user_id, competitor_url, nickname, monitoring_enabled, next_monitor_at,
        canonical_domain, auto_discovered, workspace_id)
     VALUES ($1, $2, $3, TRUE, NOW(), $4, TRUE, $5)
     ON CONFLICT (user_id, competitor_url) DO NOTHING`,
    [userId, competitorUrl, nickname, canonicalDomain, workspaceId],
  );

  return Number(result.rowCount || 0) > 0;
}

async function drainFrontierBatch(maxItems: number): Promise<{ processed: number; inserted: number; requeued: number }> {
  const frontier = getFrontierQueue();
  let processed = 0;
  let inserted = 0;
  let requeued = 0;

  for (let i = 0; i < maxItems; i += 1) {
    const item = await frontier.dequeue();
    if (!item) break;

    const canCrawl = await frontier.canCrawl(item.url);
    if (!canCrawl) {
      await frontier.requeue(item.url, item.priority * 0.95);
      requeued += 1;
      continue;
    }

    try {
      const metadata = await frontier.getMetadata(item.url);
      const created = await persistDiscoveredCompetitor(item.url, metadata);
      if (created) {
        inserted += 1;
      }
      await frontier.complete(item.url);
      processed += 1;
    } catch (err: unknown) {
      await frontier.requeue(item.url, item.priority * 0.9);
      requeued += 1;
      const message = (err as { message?: string })?.message || String(err);
      console.warn(`[frontier-consumer] failed processing ${item.url}: ${message}`);
    }
  }

  return { processed, inserted, requeued };
}

export function startFrontierConsumerWorker(): void {
  if (frontierInterval) return;

  const disabled = String(process.env.DISABLE_FRONTIER_CONSUMER || '').toLowerCase() === 'true';
  if (disabled) {
    console.log('[frontier-consumer] disabled via DISABLE_FRONTIER_CONSUMER=true');
    return;
  }

  frontierInterval = setInterval(async () => {
    if (inFlight) return;
    inFlight = true;
    try {
      const result = await drainFrontierBatch(8);
      if (result.processed > 0 || result.inserted > 0 || result.requeued > 0) {
        console.log(
          `[frontier-consumer] processed=${result.processed} inserted=${result.inserted} requeued=${result.requeued}`,
        );
      }
    } finally {
      inFlight = false;
    }
  }, 3000);

  if (typeof frontierInterval === 'object' && 'unref' in frontierInterval) {
    frontierInterval.unref();
  }

  console.log('[frontier-consumer] started');
}

export function stopFrontierConsumerWorker(): void {
  if (!frontierInterval) return;
  clearInterval(frontierInterval);
  frontierInterval = null;
  console.log('[frontier-consumer] stopped');
}
