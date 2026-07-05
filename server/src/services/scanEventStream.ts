import type { ScanEvent } from '@aivis/shared-types';
import { getRedis } from '../infra/redis.js';
import { SCAN_STREAM_PREFIX, SCAN_STREAM_MAXLEN, SCAN_STREAM_TTL_SECONDS } from '../config/streams.js';
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const memoryScanEvents = new Map<string, ScanTimelineEvent[]>();
const memoryScanExpiry = new Map<string, number>();

function buildScanStreamKey(scanId: string): string {
  return `${SCAN_STREAM_PREFIX}:${scanId}:events`;
}

function parseFieldPairs(fields: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (let i = 0; i < fields.length; i += 2) {
    const key = fields[i];
    const value = fields[i + 1] ?? '';
    out[key] = value;
  }
  return out;
}

function cleanupExpiredMemoryStreams(now = new Date().getTime()): void {
  for (const [key, expiresAt] of memoryScanExpiry.entries()) {
    if (expiresAt <= now) {
      memoryScanExpiry.delete(key);
      memoryScanEvents.delete(key);
    }
  }
}

export interface ScanTimelineEvent {
  id: string;
  seq: number;
  timestamp: number;
  event: ScanEvent;
}

export async function appendScanEvent(
  scanId: string,
  seq: number,
  event: ScanEvent,
): Promise<void> {
  const now = new Date().getTime();
  cleanupExpiredMemoryStreams(now);

  const redis = getRedis();
  const key = buildScanStreamKey(scanId);

  if (!redis) {
    // Do not silently fallback to in-memory queue in production; require Redis.
    if (IS_PRODUCTION) {
      throw new Error('scanEventStream append requires Redis in production');
    }

    // In local/dev only: keep ephemeral memory buffer to aid dev workflow.
    const current = memoryScanEvents.get(key) ?? [];
    current.push({
      id: `mem-${scanId}-${seq}-${now}`,
      seq,
      timestamp: now,
      event,
    });
    if (current.length > SCAN_STREAM_MAXLEN) {
      current.splice(0, current.length - SCAN_STREAM_MAXLEN);
    }
    memoryScanEvents.set(key, current);
    memoryScanExpiry.set(key, now + SCAN_STREAM_TTL_SECONDS * 1000);
    return;
  }

  try {
    await redis.xadd(
      key,
      'MAXLEN',
      '~',
      String(SCAN_STREAM_MAXLEN),
      '*',
      'seq',
      String(seq),
      'ts',
      String(new Date().getTime()),
      'event',
      JSON.stringify(event),
    );
    await redis.expire(key, SCAN_STREAM_TTL_SECONDS);
  } catch (err: unknown) {
    const e = err as { message?: string };
    console.warn('[scanEventStream] append failed:', e?.message || String(err));
  }
}

const memorySeqCounters = new Map<string, number>();

/**
 * Worker-safe emit: allocates a monotonic seq cross-process (Redis INCR) and
 * appends the event to the scan stream. Use this from background workers that
 * do not hold the in-memory auditProgress seq counter (which only exists in the
 * HTTP process). Keyed by the scan/session id the client streams.
 */
export async function emitScanTimelineEvent(scanId: string, event: ScanEvent): Promise<void> {
  if (!scanId) return;
  const redis = getRedis();
  let seq: number;
  if (redis) {
    try {
      const seqKey = `scan:${scanId}:seq`;
      seq = await redis.incr(seqKey);
      await redis.expire(seqKey, SCAN_STREAM_TTL_SECONDS);
    } catch {
      seq = (memorySeqCounters.get(scanId) ?? 0) + 1;
      memorySeqCounters.set(scanId, seq);
    }
  } else {
    seq = (memorySeqCounters.get(scanId) ?? 0) + 1;
    memorySeqCounters.set(scanId, seq);
  }
  await appendScanEvent(scanId, seq, event);
}

export async function readScanEvents(
  scanId: string,
  limit = 300,
): Promise<ScanTimelineEvent[]> {
  const now = new Date().getTime();
  cleanupExpiredMemoryStreams(now);

  const redis = getRedis();
  const key = buildScanStreamKey(scanId);

  if (!redis) {
    if (IS_PRODUCTION) {
      throw new Error('scanEventStream read requires Redis in production');
    }

    const rows = memoryScanEvents.get(key) ?? [];
    const bounded = rows.slice(-Math.max(1, Math.min(1000, limit)));
    return [...bounded].sort((a, b) => a.seq - b.seq);
  }

  try {
    const rows = await redis.xrevrange(key, '+', '-', 'COUNT', limit);
    const parsed = rows
      .map(([id, fields]) => {
        const map = parseFieldPairs(fields);
        let event: ScanEvent | null = null;
        try {
          event = JSON.parse(map.event || '{}') as ScanEvent;
        } catch {
          event = null;
        }
        if (!event) return null;
        const seq = Number(map.seq || 0);
        const timestamp = Number(map.ts || 0);
        return {
          id,
          seq: Number.isFinite(seq) ? seq : 0,
          timestamp: Number.isFinite(timestamp) ? timestamp : 0,
          event,
        } as ScanTimelineEvent;
      })
      .filter((row): row is ScanTimelineEvent => row !== null)
      .sort((a, b) => a.seq - b.seq);

    return parsed;
  } catch (err: unknown) {
    const e = err as { message?: string };
    console.warn('[scanEventStream] read failed:', e?.message || String(err));
    return [];
  }
}
