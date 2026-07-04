import Redis from "ioredis";
import { pool } from "../../../server/src/services/postgresql.js";

const redis = new Redis(process.env.REDIS_URL || "redis://redis:6379");
const STREAM_KEY = process.env.STREAM_KEY || "ai:events:global";
const PUBSUB_CHANNEL = process.env.PUBSUB_CHANNEL || "aivis_live";

export async function emit(event: any) {
  // 1. persist
  await pool.query(
    "INSERT INTO events (id, job_id, type, payload, ts) VALUES ($1,$2,$3,$4,$5)",
    [event.id, event.job_id, event.type, event.payload, event.ts]
  );

  // 2. stream — write to canonical stream or env-configured stream
  await redis.xadd(STREAM_KEY, "*", "data", JSON.stringify(event));

  // 3. pubsub for SSE (env-configurable channel)
  await redis.publish(PUBSUB_CHANNEL, JSON.stringify(event));
}
