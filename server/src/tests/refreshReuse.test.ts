import { describe, expect, it } from 'vitest';
import {
    DEFAULT_REFRESH_REUSE_GRACE_MS,
    MAX_REFRESH_REUSE_GRACE_MS,
    isWithinRefreshReuseGrace,
    resolveRefreshReuseGraceMs,
} from '../lib/refreshReuse.js';

describe('resolveRefreshReuseGraceMs', () => {
    it('defaults when unset or invalid', () => {
        expect(resolveRefreshReuseGraceMs(undefined)).toBe(DEFAULT_REFRESH_REUSE_GRACE_MS);
        expect(resolveRefreshReuseGraceMs('')).toBe(DEFAULT_REFRESH_REUSE_GRACE_MS);
        expect(resolveRefreshReuseGraceMs('abc')).toBe(DEFAULT_REFRESH_REUSE_GRACE_MS);
    });
    it('allows turning the grace off and caps it', () => {
        expect(resolveRefreshReuseGraceMs('0')).toBe(0);
        expect(resolveRefreshReuseGraceMs('-5')).toBe(0);
        expect(resolveRefreshReuseGraceMs('999999')).toBe(MAX_REFRESH_REUSE_GRACE_MS);
        expect(resolveRefreshReuseGraceMs('15000')).toBe(15000);
    });
});

describe('isWithinRefreshReuseGrace', () => {
    const now = 1_000_000;
    it('accepts reuse shortly after rotation (parallel tabs)', () => {
        expect(isWithinRefreshReuseGrace(now - 500, now, 30_000)).toBe(true);
        expect(isWithinRefreshReuseGrace(now - 30_000, now, 30_000)).toBe(true);
    });
    it('treats late reuse as replay', () => {
        expect(isWithinRefreshReuseGrace(now - 30_001, now, 30_000)).toBe(false);
    });
    it('treats unknown or legacy markers as replay', () => {
        expect(isWithinRefreshReuseGrace(0, now, 30_000)).toBe(false);
        expect(isWithinRefreshReuseGrace(Number.NaN, now, 30_000)).toBe(false);
    });
    it('is disabled when grace is 0', () => {
        expect(isWithinRefreshReuseGrace(now - 1, now, 0)).toBe(false);
    });
});
