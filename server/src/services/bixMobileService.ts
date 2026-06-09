/**
 * BIX Mobile Event Seam
 *
 * Publishes audit lifecycle events to a Redis stream (`bix:mobile:events`)
 * that a future mobile-push consumer (FCM / APNs / Expo) can subscribe to.
 *
 * ── Design intent ────────────────────────────────────────────────────────────
 * The BIX mobile app and its push provider do NOT exist yet. Rather than import
 * a push SDK against credentials that aren't configured (which would crash the
 * worker on load), this module emits structured events to a durable Redis stream
 * and stops there. The events accumulate (capped + TTL'd) and are a no-op until a
 * real consumer is wired.
 *
 * This keeps the seam:
 *   - REAL   : events are actually published, with the same xadd convention used
 *              by scanEventStream.ts / citationControlPlane.ts.
 *   - GATED  : controlled by BIX_MOBILE_EVENTS_ENABLED. Off by default. When off,
 *              every function is a cheap no-op — zero overhead, zero risk.
 *   - DORMANT: no firebase-admin / APNs import, no device-token lookup, no network
 *              call. Nothing to misconfigure, nothing to crash.
 *
 * ── Wiring a real consumer later ─────────────────────────────────────────────
 * When the mobile app + provider exist:
 *   1. Add a `device_tokens` table (inline DDL patch in postgresql.ts).
 *   2. Add POST /api/mobile/register-device (auth-gated) to persist tokens.
 *   3. Build a consumer (separate process or worker) that XREADs this stream,
 *      resolves the device token for `userId`, and calls the provider SDK.
 *   4. Set BIX_MOBILE_EVENTS_ENABLED=true.
 * No change to producers (auditWorker / worker.ts) is required at that point.
 */

import { getRedis } from '../infra/redis.js';

const BIX_EVENTS_ENABLED = String(process.env.BIX_MOBILE_EVENTS_ENABLED || '').toLowerCase() === 'true';
const BIX_STREAM_KEY = process.env.BIX_MOBILE_STREAM_KEY || 'bix:mobile:events';
const BIX_STREAM_MAXLEN = Math.max(100, Number(process.env.BIX_MOBILE_STREAM_MAXLEN || 5000));
const BIX_STREAM_TTL_SECONDS = Math.max(3600, Number(process.env.BIX_MOBILE_STREAM_TTL_SECONDS || 60 * 60 * 24 * 7)); // 7d
const BIX_DEEP_LINK_SCHEME = process.env.BIX_DEEP_LINK_SCHEME || 'bix';

export type BixMobileEventType =
  | 'audit_initiated'
  | 'scan_progress'
  | 'audit_complete'
  | 'audit_failed';

export interface BixMobileEvent {
  type: BixMobileEventType;
  /** Owner/user the notification is addressed to. Empty string = unresolved (skip). */
  userId: string;
  auditId: string;
  title: string;
  body: string;
  /** Deep link the mobile app opens when the notification is tapped. */
  deepLink: string;
  /** Arbitrary structured payload (scores, progress, BRAG stamp, etc.). */
  data?: Record<string, unknown>;
}

/** Returns true if the BIX mobile event seam is active. */
export function isBixMobileEnabled(): boolean {
  return BIX_EVENTS_ENABLED;
}

/** Build a BIX deep link (e.g. `bix://audit/<id>/results`). */
export function buildBixDeepLink(path: string): string {
  const clean = path.replace(/^\/+/, '');
  return `${BIX_DEEP_LINK_SCHEME}://${clean}`;
}

/**
 * Publish a BIX mobile event to the Redis stream.
 *
 * No-op (returns false) when the seam is disabled, Redis is unavailable, or the
 * event has no addressable user. Never throws into the caller's flow.
 */
export async function emitBixMobileEvent(event: BixMobileEvent): Promise<boolean> {
  if (!BIX_EVENTS_ENABLED) return false;
  if (!event.userId) return false; // unresolved recipient — nothing to deliver to

  const redis = getRedis();
  if (!redis) return false;

  try {
    await redis.xadd(
      BIX_STREAM_KEY,
      'MAXLEN',
      '~',
      String(BIX_STREAM_MAXLEN),
      '*',
      'ts',
      String(Date.now()),
      'type',
      event.type,
      'userId',
      event.userId,
      'auditId',
      event.auditId,
      'event',
      JSON.stringify(event),
    );
    await redis.expire(BIX_STREAM_KEY, BIX_STREAM_TTL_SECONDS);
    return true;
  } catch (err: unknown) {
    const e = err as { message?: string };
    console.warn('[bixMobile] event publish failed (non-fatal):', e?.message || String(err));
    return false;
  }
}

// ── Convenience emitters — called from the audit pipeline ─────────────────────

export async function emitAuditInitiated(params: {
  userId: string;
  auditId: string;
  url: string;
}): Promise<boolean> {
  let host = params.url;
  try { host = new URL(params.url).hostname; } catch { /* keep raw */ }
  return emitBixMobileEvent({
    type: 'audit_initiated',
    userId: params.userId,
    auditId: params.auditId,
    title: 'Audit started',
    body: `Scanning ${host}…`,
    deepLink: buildBixDeepLink(`audit/${params.auditId}`),
    data: { url: params.url },
  });
}

export async function emitScanProgress(params: {
  userId: string;
  auditId: string;
  progress: number;
  stage: string;
}): Promise<boolean> {
  // Throttle: only emit at 25% boundaries or on a critical stage.
  const atBoundary = params.progress > 0 && params.progress % 25 === 0;
  const isCritical = /critical|fail/i.test(params.stage);
  if (!atBoundary && !isCritical) return false;

  return emitBixMobileEvent({
    type: 'scan_progress',
    userId: params.userId,
    auditId: params.auditId,
    title: `Audit ${params.progress}%`,
    body: params.stage,
    deepLink: buildBixDeepLink(`audit/${params.auditId}`),
    data: { progress: params.progress, stage: params.stage },
  });
}

export async function emitAuditComplete(params: {
  userId: string;
  auditId: string;
  url: string;
  score: number;
  issuesCount: number;
  bragStamp?: string;
}): Promise<boolean> {
  let host = params.url;
  try { host = new URL(params.url).hostname; } catch { /* keep raw */ }
  return emitBixMobileEvent({
    type: 'audit_complete',
    userId: params.userId,
    auditId: params.auditId,
    title: 'Audit complete',
    body: `Score ${params.score} ready for ${host}`,
    deepLink: buildBixDeepLink(`audit/${params.auditId}/results`),
    data: {
      score: params.score,
      issuesCount: params.issuesCount,
      bragStamp: params.bragStamp ?? null, // Cite Ledger hash chain reference, when available
    },
  });
}
