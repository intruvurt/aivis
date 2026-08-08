import crypto from "node:crypto";
import Redis from "ioredis";
import { pool } from "../../../server/src/services/postgresql.js";

const redisUrl = process.env.REDIS_URL;

if (!redisUrl) {
  throw new Error("REDIS_URL is required");
}

const redis = new Redis(redisUrl, {
  maxRetriesPerRequest: null,
  enableReadyCheck: true,
  lazyConnect: true,
});

const STREAM_KEY = process.env.STREAM_KEY ?? "ai:events:global";
const PUBSUB_CHANNEL = process.env.PUBSUB_CHANNEL ?? "aivis_live";

export type AppEvent = {
  id?: string;
  job_id?: string | null;
  type: string;
  payload: unknown;
  ts?: string | Date;
};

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

  await redis.connect().catch((error: unknown) => {
    if ((error as { message?: string }).message?.includes("already connecting")) {
      return;
    }
    throw error;
  });

  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    await client.query(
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

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }

  const serialized = JSON.stringify(event);

  try {
    await redis.xadd(
      STREAM_KEY,
      "MAXLEN",
      "~",
      "100000",
      "*",
      "data",
      serialized,
    );

    await redis.publish(PUBSUB_CHANNEL, serialized);
  } catch (error) {
    // The event remains durably persisted in Postgres and can be replayed.
    console.error("Event persisted but Redis delivery failed", {
      eventId: event.id,
      eventType: event.type,
      error,
    });
    throw error;
  }

  return event.id;
}

export async function closeEventEmitter(): Promise<void> {
  await redis.quit();
}