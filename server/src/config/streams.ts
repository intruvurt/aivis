// Centralized Redis stream configuration
export const STREAM_KEY = process.env.STREAM_KEY || 'ai:events:global';
export const TENANT_STREAM_PREFIX = process.env.TENANT_STREAM_PREFIX || 'ai:events';
export const STREAM_MAXLEN_GLOBAL = Number(process.env.STREAM_MAXLEN_GLOBAL || 10000);
export const TENANT_STREAM_TTL_SECONDS = Number(process.env.TENANT_STREAM_TTL_SECONDS || 7 * 24 * 60 * 60);

// BIX mobile event stream key (override via env when needed)
export const BIX_STREAM_KEY = process.env.BIX_MOBILE_STREAM_KEY || 'bix:mobile:events';
export const BIX_STREAM_MAXLEN = Math.max(100, Number(process.env.BIX_MOBILE_STREAM_MAXLEN || 5000));
export const BIX_STREAM_TTL_SECONDS = Math.max(3600, Number(process.env.BIX_MOBILE_STREAM_TTL_SECONDS || 60 * 60 * 24 * 7));

// Scan timeline stream prefix; per-scan keys are generated as `${SCAN_STREAM_PREFIX}:${scanId}:events`
export const SCAN_STREAM_PREFIX = process.env.SCAN_STREAM_PREFIX || 'scan';
export const SCAN_STREAM_MAXLEN = Number(process.env.SCAN_STREAM_MAXLEN || 2000);
export const SCAN_STREAM_TTL_SECONDS = Number(process.env.SCAN_STREAM_TTL_SECONDS || 60 * 60 * 6);

// Helper: throw when Redis is required but unavailable (production guard)
export function ensureRedisAvailableOrThrow(redis: unknown): void {
    if (!redis && process.env.NODE_ENV === 'production') {
        throw new Error('Redis unavailable in production');
    }
}
