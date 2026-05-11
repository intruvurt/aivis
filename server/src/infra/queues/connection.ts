
/**
 * Shared BullMQ connection using the existing Redis instance.
 * Falls back gracefully when Redis is not configured.
 */
import { getRedis, onRedisEnd } from '../redis.js';
import type { ConnectionOptions } from 'bullmq';

/**
 * Register a callback that nulls a BullMQ Queue singleton when Redis drops.
 * Call once at module load in each queue file:
 *   registerQueueReset(() => { myQueueInstance = null; });
 */
export const registerQueueReset = onRedisEnd;

export function getBullMQConnection(): ConnectionOptions | null {
  const redis = getRedis();
  if (!redis) return null;
  // BullMQ accepts an ioredis instance directly
  return redis as unknown as ConnectionOptions;
}

export function requireBullMQConnection(): ConnectionOptions {
  const conn = getBullMQConnection();
  if (!conn) throw new Error('Redis is not configured - BullMQ queues require REDIS_URL or REDIS_HOST');
  return conn;
}
