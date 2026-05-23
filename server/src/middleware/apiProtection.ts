import type { NextFunction, Request, Response } from 'express';
import { ipRateLimit } from './tieredRateLimiter.js';
import { logAbusePattern } from '../lib/securityEventLogger.js';

const strictLimiter = ipRateLimit({ maxRequests: 20, windowMs: 60_000 });
const defaultLimiter = ipRateLimit({ maxRequests: 90, windowMs: 60_000 });

const PUBLIC_ALLOWLIST: RegExp[] = [
    /^\/api\/health(?:\/|$)/i,
    /^\/api\/pricing(?:\/|$)/i,
    /^\/api\/agent\/pricing(?:\/|$)/i,
    /^\/api\/public\/(?:benchmarks|insights)(?:\/|$)/i,
    /^\/api\/feed\.xml$/i,
    /^\/api\/openapi(?:\/|$)/i,
    /^\/api\/mcp\/tools(?:\/|$)/i,
    /^\/api\/auth\/(?:login|register|refresh|resend-verification|verify-email|forgot-password|reset-password|google|github)/i,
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

export function enforceApiProtection(req: Request, res: Response, next: NextFunction): void {
    const pathname = String(req.originalUrl || req.path || '');
    const allowlisted = isAllowlisted(pathname);

    const limiter = isStrict(pathname) ? strictLimiter : defaultLimiter;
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
