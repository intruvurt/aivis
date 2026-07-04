// Centralized Redis stream configuration
export const STREAM_KEY = process.env.STREAM_KEY || 'ai:events:global';
export const TENANT_STREAM_PREFIX = process.env.TENANT_STREAM_PREFIX || 'ai:events';
export const STREAM_MAXLEN_GLOBAL = Number(process.env.STREAM_MAXLEN_GLOBAL || 10000);
export const TENANT_STREAM_TTL_SECONDS = Number(process.env.TENANT_STREAM_TTL_SECONDS || 7 * 24 * 60 * 60);

// Helper: throw when Redis is required but unavailable (production guard)
export function ensureRedisAvailableOrThrow(redis: unknown): void {
    if (!redis && process.env.NODE_ENV === 'production') {
        throw new Error('Redis unavailable in production');
    }
}
