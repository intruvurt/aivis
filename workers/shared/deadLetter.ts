/**
 * Dead-letter helpers for Redis stream workers.
 *
 * Problem: when a worker throws on a message it leaves it un-acked. On the
 * next restart the pending-recovery loop re-delivers it, it throws again,
 * repeat forever. A single poison message starves the whole pipeline.
 *
 * Solution: before processing any un-acked (pending) message, check how many
 * times it has already been delivered. If it exceeds MAX_DELIVERY_COUNT:
 *   1. Move a copy to the dead-letter stream (aivis_dlq).
 *   2. ACK the original so the consumer group stops seeing it.
 *   3. Log clearly so the operator knows.
 *
 * The DLQ stream is an ordinary Redis stream — you can inspect it with
 * XRANGE aivis_dlq - + COUNT 100, or replay messages manually after fixing
 * the bug by re-publishing them to aivis_stream.
 */

import type { Redis } from 'ioredis';

// ── Graceful shutdown ────────────────────────────────────────────────────────

/**
 * Wire SIGTERM / SIGINT + unhandledRejection onto every stream worker.
 *
 * Call once at startup:
 *   registerShutdownHandlers(redis, 'scan-worker');
 *
 * On SIGTERM/SIGINT the handler sets a module-level flag, logs cleanly,
 * disconnects Redis so XREADGROUP BLOCK unblocks, then exits 0.
 * unhandledRejection crashes hard with exit 1 so the orchestrator restarts.
 */
export function registerShutdownHandlers(redis: Redis, workerName: string): void {
  const shutdown = (signal: string) => {
    console.log(`[${workerName}] ${signal} received — shutting down cleanly`);
    redis.disconnect();
    process.exit(0);
  };

  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT',  () => shutdown('SIGINT'));

  process.on('unhandledRejection', (reason) => {
    console.error(`[${workerName}] unhandledRejection — crashing so orchestrator restarts:`, reason);
    redis.disconnect();
    process.exit(1);
  });
}

export const DLQ_STREAM = 'aivis_dlq';
export const MAX_DELIVERY_COUNT = 3;

export interface DeliveryInfo {
  deliveryCount: number;
  isPoisoned: boolean;
}

/**
 * Look up how many times this message has been delivered to any consumer
 * in the group. Uses XPENDING which returns:
 *   [id, consumer, idle_ms, delivery_count]
 */
export async function getDeliveryInfo(
  redis: Redis,
  stream: string,
  group: string,
  msgId: string,
): Promise<DeliveryInfo> {
  try {
    const entries = await redis.xpending(stream, group, msgId, msgId, 1) as unknown[];
    if (!Array.isArray(entries) || entries.length === 0) {
      return { deliveryCount: 1, isPoisoned: false };
    }
    // Each entry: [id, consumer, idle_ms, delivery_count]
    const entry = entries[0] as unknown[];
    const deliveryCount = typeof entry[3] === 'number' ? entry[3] : 1;
    return { deliveryCount, isPoisoned: deliveryCount >= MAX_DELIVERY_COUNT };
  } catch {
    // If XPENDING fails (e.g. group race), treat as first delivery
    return { deliveryCount: 1, isPoisoned: false };
  }
}

/**
 * Move a message to the dead-letter stream and ACK it in the source group.
 * The DLQ entry carries: original stream, group, msgId, event type, error,
 * delivery count, and the raw payload for replay.
 */
export async function moveToDlq(
  redis: Redis,
  opts: {
    sourceStream: string;
    group: string;
    msgId: string;
    workerName: string;
    eventType: string;
    rawPayload: string;
    error: string;
    deliveryCount: number;
  },
): Promise<void> {
  const { sourceStream, group, msgId, workerName, eventType, rawPayload, error, deliveryCount } = opts;

  try {
    await redis.xadd(
      DLQ_STREAM,
      '*',
      'source_stream', sourceStream,
      'source_group', group,
      'source_msg_id', msgId,
      'worker', workerName,
      'event_type', eventType,
      'error', error.slice(0, 500),
      'delivery_count', String(deliveryCount),
      'failed_at', new Date().toISOString(),
      'payload', rawPayload.slice(0, 10_000),
    );
  } catch (dlqErr) {
    // DLQ write failure must never crash the worker — log and continue
    console.error(`[dead-letter] failed to write DLQ entry for msgId=${msgId}:`, dlqErr);
  }

  // ACK unconditionally so the source group never sees this message again
  await redis.xack(sourceStream, group, msgId);

  console.error(
    `[dead-letter] POISONED msgId=${msgId} worker=${workerName} type=${eventType} ` +
    `deliveries=${deliveryCount} error="${error.slice(0, 200)}" → moved to ${DLQ_STREAM}`,
  );
}

/**
 * Convenience wrapper: call this in place of the bare catch block in each
 * worker's handleMessage. Returns true if the message was poisoned and moved;
 * the caller should return immediately in that case.
 *
 * Usage:
 *   const poisoned = await handleDeliveryFailure(redis, {
 *     stream: STREAM_KEY, group: CONSUMER_GROUP, msgId,
 *     workerName: 'scan-worker', eventType: String(event.type ?? 'unknown'),
 *     rawPayload: fields[idx + 1] ?? '',
 *     error: (e as Error).message,
 *   });
 *   if (poisoned) return;
 *   // otherwise: leave un-acked for retry on next restart
 */
export async function handleDeliveryFailure(
  redis: Redis,
  opts: {
    stream: string;
    group: string;
    msgId: string;
    workerName: string;
    eventType: string;
    rawPayload: string;
    error: string;
  },
): Promise<boolean> {
  const { stream, group, msgId } = opts;
  const { deliveryCount, isPoisoned } = await getDeliveryInfo(redis, stream, group, msgId);

  if (isPoisoned) {
    await moveToDlq(redis, { ...opts, sourceStream: stream, deliveryCount });
    return true;
  }

  // Not yet at the limit — leave un-acked (will retry on next consumer restart)
  console.error(
    `[${opts.workerName}] failed msgId=${msgId} delivery=${deliveryCount}/${MAX_DELIVERY_COUNT} ` +
    `type=${opts.eventType} error="${opts.error.slice(0, 200)}" — will retry`,
  );
  return false;
}
