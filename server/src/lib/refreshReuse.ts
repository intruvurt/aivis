/**
 * Refresh-token reuse grace.
 *
 * Every tab of a browser shares one refresh cookie. If two tabs refresh at
 * almost the same moment, the slower request still carries the cookie that the
 * faster one has just rotated. The browser already holds the new cookie, so
 * this is a race between our own tabs, not a stolen token. Within the grace
 * window the server answers 409 REFRESH_SUPERSEDED and leaves the cookies in
 * place; after it, reuse is treated as replay and the session ends.
 */
export const DEFAULT_REFRESH_REUSE_GRACE_MS = 30_000;
export const MAX_REFRESH_REUSE_GRACE_MS = 120_000;

export function resolveRefreshReuseGraceMs(raw: string | undefined): number {
    if (raw === undefined || raw === null || String(raw).trim() === '') {
        return DEFAULT_REFRESH_REUSE_GRACE_MS;
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed)) return DEFAULT_REFRESH_REUSE_GRACE_MS;
    return Math.max(0, Math.min(MAX_REFRESH_REUSE_GRACE_MS, Math.floor(parsed)));
}

export function isWithinRefreshReuseGrace(usedAtMs: number, now: number, graceMs: number): boolean {
    if (!Number.isFinite(usedAtMs) || usedAtMs <= 0 || graceMs <= 0) return false;
    const age = now - usedAtMs;
    return age >= 0 && age <= graceMs;
}
