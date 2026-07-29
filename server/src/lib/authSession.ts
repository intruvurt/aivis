import type { Request, Response } from 'express';
import { randomBytes } from 'crypto';
import { decodeUserToken, signRefreshToken } from './utils/jwt.js';

export const AUTH_SESSION_COOKIE = 'aivis_session';
export const AUTH_REFRESH_COOKIE = 'aivis_refresh';
export const AUTH_CSRF_COOKIE = 'aivis_csrf';
const SESSION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function getCookieDomain(): string | undefined {
    if (process.env.NODE_ENV !== 'production') return undefined;
    return '.aivis.biz';
}

function getCookieSecurityOptions(): { secure: boolean; sameSite: 'none' | 'lax' } {
    const secure = process.env.NODE_ENV === 'production' || String(process.env.FORCE_COOKIE_SECURE || '').toLowerCase() === 'true';
    // Cross-origin app/api deployments require SameSite=None + Secure.
    // Keep Lax for local HTTP development where Secure cookies are ignored.
    return {
        secure,
        sameSite: secure ? 'none' : 'lax',
    };
}

function parseCookieHeader(raw: string): Record<string, string> {
    return raw
        .split(';')
        .map((part) => part.trim())
        .filter(Boolean)
        .reduce<Record<string, string>>((acc, part) => {
            const separatorIndex = part.indexOf('=');
            if (separatorIndex <= 0) return acc;

            const key = part.slice(0, separatorIndex).trim();
            const value = part.slice(separatorIndex + 1).trim();
            if (!key) return acc;

            try {
                acc[key] = decodeURIComponent(value);
            } catch {
                acc[key] = value;
            }
            return acc;
        }, {});
}

export function getSessionCookieToken(req: Request): string {
    const cookieHeader = String(req.headers.cookie || '').trim();
    if (!cookieHeader) return '';
    return parseCookieHeader(cookieHeader)[AUTH_SESSION_COOKIE] || '';
}

export function getCsrfCookieToken(req: Request): string {
    const cookieHeader = String(req.headers.cookie || '').trim();
    if (!cookieHeader) return '';
    return parseCookieHeader(cookieHeader)[AUTH_CSRF_COOKIE] || '';
}

export function getRefreshCookieToken(req: Request): string {
    const cookieHeader = String(req.headers.cookie || '').trim();
    if (!cookieHeader) return '';
    return parseCookieHeader(cookieHeader)[AUTH_REFRESH_COOKIE] || '';
}

export function getRequestAuthToken(req: Request): string {
    const authHeader = String(req.headers.authorization || '').trim();
    if (/^Bearer\s+/i.test(authHeader)) {
        return authHeader.replace(/^Bearer\s+/i, '').trim();
    }
    return getSessionCookieToken(req);
}

export function setSessionCookie(res: Response, token: string): void {
    const cookieSecurity = getCookieSecurityOptions();
    const csrfToken = randomBytes(24).toString('hex');
    const domain = getCookieDomain();
    const decoded = decodeUserToken(token);
    const sessionId = randomBytes(16).toString('hex');
    const refreshToken = decoded
        ? signRefreshToken({
            userId: decoded.userId,
            email: decoded.email,
            tier: decoded.tier,
            sid: sessionId,
            family: decoded.family || sessionId,
        })
        : '';

    res.cookie(AUTH_SESSION_COOKIE, token, {
        domain,
        httpOnly: true,
        sameSite: cookieSecurity.sameSite,
        secure: cookieSecurity.secure,
        maxAge: SESSION_MAX_AGE_MS,
        path: '/',
    });

    res.cookie(AUTH_CSRF_COOKIE, csrfToken, {
        domain,
        httpOnly: false,
        sameSite: cookieSecurity.sameSite,
        secure: cookieSecurity.secure,
        maxAge: SESSION_MAX_AGE_MS,
        path: '/',
    });

    if (refreshToken) {
        res.cookie(AUTH_REFRESH_COOKIE, refreshToken, {
            domain,
            httpOnly: true,
            sameSite: cookieSecurity.sameSite,
            secure: cookieSecurity.secure,
            maxAge: SESSION_MAX_AGE_MS,
            path: '/',
        });
    }
}

export function clearSessionCookie(res: Response): void {
    const cookieSecurity = getCookieSecurityOptions();
    const domain = getCookieDomain();
    res.clearCookie(AUTH_SESSION_COOKIE, {
        domain,
        httpOnly: true,
        sameSite: cookieSecurity.sameSite,
        secure: cookieSecurity.secure,
        path: '/',
    });
    res.clearCookie(AUTH_CSRF_COOKIE, {
        domain,
        httpOnly: false,
        sameSite: cookieSecurity.sameSite,
        secure: cookieSecurity.secure,
        path: '/',
    });
    res.clearCookie(AUTH_REFRESH_COOKIE, {
        domain,
        httpOnly: true,
        sameSite: cookieSecurity.sameSite,
        secure: cookieSecurity.secure,
        path: '/',
    });
}