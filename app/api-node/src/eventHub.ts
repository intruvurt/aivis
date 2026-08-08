import crypto from "node:crypto";
import type { Redis } from "ioredis";
import { pool } from "../../../server/src/services/postgresql.js";
import { getRedis } from "../../../server/src/infra/redis.js";

const STREAM_KEY = process.env.STREAM_KEY ?? "ai:events:global";
const PUBSUB_CHANNEL = process.env.PUBSUB_CHANNEL ?? "aivis_live";

export type AppEvent = {
  id?: string;
  job_id?: string | null;
  type: string;
  payload: unknown;
  ts?: string | Date;
};

/**
 * Reuses the server's shared Redis client (server/src/infra/redis.ts) instead of
 * creating a per-module connection. This keeps the connection count flat and
 * guarantees the stream/consumer views of Redis are consistent.
 *
 * Redis is optional: when it is not configured, the event is still durably
 * persisted to Postgres (events + event_outbox) and can be replayed by the
 * outbox publisher. emit() only rejects when Postgres persistence itself fails.
 */
function getEventRedis(): Redis | null {
  const redis = getRedis();
  return redis;
}

export async function emit(input: AppEvent): Promise<string> {
  if (!input.type) {
    throw new Error("Event type is required");
  }

  const event = {
    id: input.id ?? crypto.randomUUID(),
    job_id: input.job_id ?? null,
    type: input.type,
    payload: input.payload ?? {},
    ts: input.ts ?? new Date().toISOString(),
  };

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Idempotent: retries with the same event id do not duplicate the row.
    // The row count tells us whether this was the first write (1) or a
    // duplicate/replay (0). Only the first writer publishes to Redis, so a
    // retried emit cannot double-deliver the stream event.
    const insert = await client.query(
      `
        INSERT INTO events (id, job_id, type, payload, ts)
        VALUES ($1, $2, $3, $4::jsonb, $5)
        ON CONFLICT (id) DO NOTHING
      `,
      [
        event.id,
        event.job_id,
        event.type,
        JSON.stringify(event.payload),
        event.ts,
      ],
    );

    const firstWrite = (insert.rowCount ?? 0) > 0;

    // Outbox row in the SAME transaction as the event: if the process crashes
    // after COMMIT but before XADD, the outbox row remains unpublished and a
    // background publisher replays it. No event can be stored-but-never-streamed.
    if (firstWrite) {
      await client.query(
        `
          INSERT INTO event_outbox (event_id)
          VALUES ($1)
          ON CONFLICT (event_id) DO NOTHING
        `,
        [event.id],
      );
    }

    await client.query("COMMIT");

    if (!firstWrite) {
      // Duplicate event id — already persisted and already streamed (or queued
      // in the outbox) by the first writer. Nothing else to do.
      return event.id;
    }
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Connection may already be broken; the rethrow below is the real signal.
    }
    throw error;
  } finally {
    client.release();
  }

  // Best-effort immediate delivery. On failure the event is still safe in the
  // outbox and will be picked up by the background publisher — emit() only
  // logs, it does not fail the caller for a Redis hiccup.
  const serialized = JSON.stringify(event);
  const redis = getEventRedis();
  if (redis) {
    try {
      await redis.xadd(STREAM_KEY, "MAXLEN", "~", "100000", "*", "data", serialized);
      await redis.publish(PUBSUB_CHANNEL, serialized);
      // Delivery succeeded synchronously — mark the outbox row published.
      await pool.query(
        `UPDATE event_outbox SET published_at = now(), attempts = attempts + 1 WHERE event_id = $1`,
        [event.id],
      ).catch(() => {
        // Non-fatal: the outbox publisher will reconcile published_at later.
      });
    } catch (error) {
      console.error("Event persisted to outbox but immediate Redis delivery failed", {
        eventId: event.id,
        eventType: event.type,
        error,
      });
    }
  }

  return event.id;
}

export async function closeEventEmitter(): Promise<void> {
  // The shared Redis client is owned by server/src/infra/redis.ts; do not quit
  // it here. A no-op is kept for API compatibility with callers that expect a
  // graceful shutdown hook.
}