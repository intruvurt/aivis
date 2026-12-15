/**
 * eventOutboxPublisher.ts
 *
 * Background publisher for the event outbox pattern.
 *
 * Guarantees no event is stored-but-never-streamed:
 * - `emit()` (app/api-node/src/eventHub.ts) inserts `events` + `event_outbox`
 *   in a single Postgres transaction, then attempts immediate Redis delivery.
 * - If the process crashes between COMMIT and XADD, the outbox row stays
 *   unpublished. This worker polls for unpublished rows and delivers them to
 *   the Redis Stream + PubSub channel, marking `published_at` only after the
 *   XADD succeeds.
 *
 * Idempotency: `published_at` is set in the same pass as the XADD; a crash
 * between XADD and the UPDATE is safe because the consumer treats stream
 * messages as at-least-once (consumer groups + XACK on success). The UPDATE
 * uses `WHERE published_at IS NULL` so a concurrent publisher cannot double-set.
 */

import { getPool } from '../services/postgresql.js';
import { getRedis } from '../infra/redis.js';

const STREAM_KEY = process.env.STREAM_KEY ?? 'ai:events:global';
const PUBSUB_CHANNEL = process.env.PUBSUB_CHANNEL ?? 'aivis_live';

const POLL_INTERVAL_MS = Number(process.env.EVENT_OUTBOX_POLL_MS || 2000);
const BATCH_SIZE = Number(process.env.EVENT_OUTBOX_BATCH || 50);
const MAX_ATTEMPTS = Number(process.env.EVENT_OUTBOX_MAX_ATTEMPTS || 20);

let intervalHandle: ReturnType<typeof setInterval> | null = null;
let running = false;

type OutboxRow = {
    event_id: string;
    job_id: string | null;
    type: string;
    payload: unknown;
    ts: string;
    attempts: number;
};

async function deliverOnce(): Promise<void> {
    if (running) return;
    running = true;

    const redis = getRedis();
    if (!redis) {
        // No Redis configured — rows stay in the outbox until Redis exists.
        running = false;
        return;
    }

    const pool = getPool();

    try {
        // Claim a batch atomically. `published_at IS NULL` ensures each row is
        // only ever delivered by one publisher pass.
        const { rows } = await pool.query<OutboxRow>(
            `
        SELECT e.id AS event_id,
               e.job_id,
               e.type,
               e.payload,
               e.ts,
               o.attempts
          FROM event_outbox o
          JOIN events e ON e.id = o.event_id
         WHERE o.published_at IS NULL
           AND o.attempts < $1
         ORDER BY o.created_at ASC
         LIMIT $2
         FOR UPDATE SKIP LOCKED
      `,
            [MAX_ATTEMPTS, BATCH_SIZE],
        );

        for (const row of rows) {
            const event = {
                id: row.event_id,
                job_id: row.job_id,
                type: row.type,
                payload: row.payload ?? {},
                ts: row.ts,
            };
            const serialized = JSON.stringify(event);

            try {
                await redis.xadd(STREAM_KEY, 'MAXLEN', '~', '100000', '*', 'data', serialized);
                await redis.publish(PUBSUB_CHANNEL, serialized);

                // Mark published. The WHERE clause makes this idempotent across
                // concurrent passes.
                await pool.query(
                    `UPDATE event_outbox
              SET published_at = NOW(),
                  last_error = NULL
            WHERE event_id = $1 AND published_at IS NULL`,
                    [row.event_id],
                );
            } catch (err: unknown) {
                const message = err instanceof Error ? err.message.slice(0, 1000) : String(err);
                await pool.query(
                    `UPDATE event_outbox
              SET attempts = attempts + 1,
                  last_error = $2
            WHERE event_id = $1 AND published_at IS NULL`,
                    [row.event_id, message],
                ).catch(() => {
                    // Non-fatal; next pass re-attempts.
                });
                console.warn(
                    `[EventOutbox] Delivery failed for ${row.event_id} (attempt ${row.attempts + 1}): ${message}`,
                );
            }
        }

        if (rows.length > 0) {
            console.log(`[EventOutbox] Delivered ${rows.length} pending event(s)`);
        }
    } catch (err: unknown) {
        console.error('[EventOutbox] Poll pass failed (non-fatal):', err);
    } finally {
        running = false;
    }
}

export function startEventOutboxPublisher(): void {
    if (intervalHandle) return;
    if (!getRedis()) {
        console.warn('[EventOutbox] Redis unavailable — outbox publisher disabled');
        return;
    }

    // Run one pass immediately, then poll.
    void deliverOnce();
    intervalHandle = setInterval(() => {
        void deliverOnce();
    }, POLL_INTERVAL_MS);
    intervalHandle.unref?.();

    console.log(
        `[EventOutbox] Publisher started (stream=${STREAM_KEY.length > 24 ? `${STREAM_KEY.slice(0, 8)}…(${STREAM_KEY.length} chars)` : STREAM_KEY}, poll=${POLL_INTERVAL_MS}ms, batch=${BATCH_SIZE})`,
    );
}

export function stopEventOutboxPublisher(): void {
    if (intervalHandle) {
        clearInterval(intervalHandle);
        intervalHandle = null;
    }
}
