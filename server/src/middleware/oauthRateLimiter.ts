import type { Request, Response, NextFunction } from 'express';
import { getRedis } from '../infra/redis.js';
import { logRateLimitTriggered } from '../lib/securityEventLogger.js';

// Simple in-memory counters as fallback when Redis is unavailable
const memCounts = new Map<string, { count: number; expiresAt: number }>();

function memIncr(key: string, windowMs: number): { count: number; remainingMs: number } {
    const now = Date.now();
    const entry = memCounts.get(key);
    if (!entry || entry.expiresAt < now) {
        memCounts.set(key, { count: 1, expiresAt: now + windowMs });
        return { count: 1, remainingMs: windowMs };
    }
    entry.count += 1;
    return { count: entry.count, remainingMs: Math.max(0, entry.expiresAt - now) };
}

export function oauthRateLimiter(opts?: { ipLimit?: number; clientLimit?: number; windowMs?: number }) {
    const ipLimit = opts?.ipLimit ?? 30; // per minute
    const clientLimit = opts?.clientLimit ?? 60; // per minute
    const windowMs = opts?.windowMs ?? 60 * 1000;

    return async (req: Request, res: Response, next: NextFunction) => {
        const redis = getRedis();
        const ip = req.ip || (req.socket as any)?.remoteAddress || 'unknown';
        const clientId = String((req.body && req.body.client_id) || (req.query && req.query.client_id) || '').trim();

        try {
            // IP bucket
            if (redis) {
                const ipKey = `oauth:token:ip:${ip}`;
                const ipCount = await redis.incr(ipKey);
                if (ipCount === 1) await redis.pexpire(ipKey, windowMs);
                if (ipCount > ipLimit) {
                    logRateLimitTriggered(req, undefined, ipLimit, `${windowMs}ms`);
                    return res.status(429).json({ error: 'Rate limit reached', code: 'RATE_LIMIT_EXCEEDED' });
                }
            } else {
                const { count } = memIncr(`oauth:token:ip:${ip}`, windowMs);
                if (count > ipLimit) {
                    logRateLimitTriggered(req, undefined, ipLimit, `${windowMs}ms`);
                    return res.status(429).json({ error: 'Rate limit reached', code: 'RATE_LIMIT_EXCEEDED' });
                }
            }

            // client_id bucket (if present)
            if (clientId) {
                if (redis) {
                    const cKey = `oauth:token:client:${clientId}`;
                    const cCount = await redis.incr(cKey);
                    if (cCount === 1) await redis.pexpire(cKey, windowMs);
                    if (cCount > clientLimit) {
                        logRateLimitTriggered(req, clientId, clientLimit, `${windowMs}ms`);
                        return res.status(429).json({ error: 'Rate limit reached', code: 'RATE_LIMIT_EXCEEDED' });
                    }
                } else {
                    const { count } = memIncr(`oauth:token:client:${clientId}`, windowMs);
                    if (count > clientLimit) {
                        logRateLimitTriggered(req, clientId, clientLimit, `${windowMs}ms`);
                        return res.status(429).json({ error: 'Rate limit reached', code: 'RATE_LIMIT_EXCEEDED' });
                    }
                }
            }

            next();
        } catch (err) {
            // Best-effort: do not block request if rate-limiter fails
            console.warn('[oauthRateLimiter] unexpected error', (err as Error)?.message || err);
            next();
        }
    };
}
