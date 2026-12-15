import type { NextFunction, Request, Response } from 'express';
import { ipRateLimit } from './tieredRateLimiter.js';
import { logAbusePattern } from '../lib/securityEventLogger.js';

// Per-endpoint limiters
const strictLimiter = ipRateLimit({ maxRequests: 20, windowMs: 60_000 });
const defaultLimiter = ipRateLimit({ maxRequests: 90, windowMs: 60_000 });
// Very tight limit for MCP tool execution (expensive operations)
const mcpCallLimiter = ipRateLimit({ maxRequests: 10, windowMs: 60_000 });

// Global per-IP ceiling across ALL endpoints — prevents spreading load across paths.
// Keyed on IP only (no path component) so every request from the same IP counts.
const GLOBAL_IP_CEILING = 300; // req/min total
const globalCeilingBuckets = new Map<string, { tokens: number; lastRefill: number }>();

function checkGlobalIpCeiling(ip: string): boolean {
    const now = Date.now();
    const refillRate = GLOBAL_IP_CEILING / 60_000;
    let bucket = globalCeilingBuckets.get(ip);
    if (!bucket) {
        globalCeilingBuckets.set(ip, { tokens: GLOBAL_IP_CEILING - 1, lastRefill: now });
        return true;
    }
    const elapsed = now - bucket.lastRefill;
    bucket.tokens = Math.min(GLOBAL_IP_CEILING, bucket.tokens + elapsed * refillRate);
    bucket.lastRefill = now;
    if (bucket.tokens >= 1) {
        bucket.tokens -= 1;
        return true;
    }
    return false;
}

// Periodic cleanup of global ceiling buckets
setInterval(() => {
    const now = Date.now();
    for (const [key, bucket] of globalCeilingBuckets) {
        if (now - bucket.lastRefill > 10 * 60_000) globalCeilingBuckets.delete(key);
    }
}, 5 * 60_000).unref?.();

const PUBLIC_ALLOWLIST: RegExp[] = [
    /^\/api\/health(?:\/|$)/i,
    /^\/api\/pricing(?:\/|$)/i,
    /^\/api\/agent\/pricing(?:\/|$)/i,
    /^\/api\/public(?:\/|$)/i,
    /^\/api\/badge\/(?:svg|embed|img|click)(?:\/|$)/i,
    /^\/api\/feed\.xml$/i,
    /^\/api\/openapi(?:\/|$)/i,
    /^\/api\/v1\/openapi\.json(?:\?.*)?$/i,
    /^\/api\/mcp\/tools(?:\/|$)/i,
    // Free single-URL diagnostics behind the public /tools pages and `aivis check`.
    // They have their own per-IP limiter (publicToolLimiter) and SSRF URL guard;
    // without this, logged-out visitors and the CLI got API_AUTH_REQUIRED.
    /^\/api\/tools\/(?:robots-checker|schema-validator|content-extractability|language-checker)\/?$/i,
    /^\/api\/auth\/(?:login|signin|register|signup|refresh|resend-verification|verify-email|forgot-password|reset-password|google|github)/i,
    /^\/api\/user\/refresh(?:\/|$)/i,
    /^\/api\/webhooks?(?:\/|$)/i,
    /^\/api\/v1\/webhooks?(?:\/|$)/i,
];

const STRICT_PATHS: RegExp[] = [
    /^\/api\/analyze(?:\/|$)/i,
    /^\/api\/payment(?:\/|$)/i,
    /^\/api\/billing(?:\/|$)/i,
    /^\/api\/stripe(?:\/|$)/i,
    /^\/api\/auth(?:\/|$)/i,
    /^\/api\/queue(?:\/|$)/i,
    /^\/api\/scan(?:\/|$)/i,
    /^\/api\/python(?:\/|$)/i,  // internal Python sidecar routes must never be publicly reachable
];

const MCP_CALL_PATHS: RegExp[] = [
    /^\/api\/mcp\/call(?:\/|$)/i,
];

const ABUSE_LOG_DEDUPE_WINDOW_MS = 5 * 60_000;
const abuseLogWindows = new Map<string, number>();

function shouldEmitAbuseLog(signature: string): boolean {
    const now = new Date().getTime();
    const expiresAt = abuseLogWindows.get(signature) ?? 0;
    if (expiresAt > now) return false;

    abuseLogWindows.set(signature, now + ABUSE_LOG_DEDUPE_WINDOW_MS);

    // Opportunistic cleanup to keep the map bounded.
    if (abuseLogWindows.size > 2000) {
        for (const [key, expiry] of abuseLogWindows) {
            if (expiry <= now) abuseLogWindows.delete(key);
        }
    }

    return true;
}

function hasAuthSignal(req: Request): boolean {
    const auth = String(req.headers.authorization || '').trim();
    if (auth.length > 0) return true;
    const apiKey = String(req.headers['x-api-key'] || req.headers['x-aivis-agent-key'] || '').trim();
    if (apiKey.length > 0) return true;
    return Boolean((req as any).user?.id);
}

function isAllowlisted(pathname: string): boolean {
    return PUBLIC_ALLOWLIST.some((pattern) => pattern.test(pathname));
}

function isStrict(pathname: string): boolean {
    return STRICT_PATHS.some((pattern) => pattern.test(pathname));
}

function isMcpCall(pathname: string): boolean {
    return MCP_CALL_PATHS.some((pattern) => pattern.test(pathname));
}

export function enforceApiProtection(req: Request, res: Response, next: NextFunction): void {
    const pathname = String(req.originalUrl || req.path || '');
    const allowlisted = isAllowlisted(pathname);

    // Global per-IP ceiling check runs first — catches path-spreading abuse.
    // Allowlisted public paths (health, pricing, webhooks) are exempt.
    if (!allowlisted) {
        const ip = req.ip || req.socket?.remoteAddress || 'unknown';
        if (!checkGlobalIpCeiling(ip)) {
            res.setHeader('Retry-After', '60');
            res.status(429).json({
                error: 'Too many requests. Please slow down.',
                code: 'GLOBAL_RATE_LIMIT_EXCEEDED',
            });
            return;
        }
    }

    // Select the per-endpoint limiter: MCP call > strict > default
    const limiter = isMcpCall(pathname)
        ? mcpCallLimiter
        : isStrict(pathname)
            ? strictLimiter
            : defaultLimiter;

    limiter(req, res, (limitErr?: unknown) => {
        if (limitErr) {
            next(limitErr);
            return;
        }

        if (!allowlisted && !hasAuthSignal(req)) {
            const method = String(req.method || 'GET').toUpperCase();
            const isMutating = method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS';
            const userAgent = String(req.headers['user-agent'] || '').slice(0, 140);
            const abuseSignature = `${method}:${pathname}:${userAgent}`;
            if (isMutating) {
                if (shouldEmitAbuseLog(abuseSignature)) {
                    logAbusePattern(
                        req,
                        undefined,
                        'anonymous_unprotected_api_access_attempt',
                        {
                            path: pathname,
                            method,
                            userAgent,
                        }
                    );
                }
                res.status(401).json({
                    error: 'Authentication required for this API route',
                    code: 'API_AUTH_REQUIRED',
                });
                return;
            }
            next();
            return;
        }

        next();
    });
}

export function getApiProtectionMatrix(): {
    publicAllowlist: string[];
    strictPaths: string[];
} {
    return {
        publicAllowlist: PUBLIC_ALLOWLIST.map((pattern) => pattern.source),
        strictPaths: STRICT_PATHS.map((pattern) => pattern.source),
    };
}
