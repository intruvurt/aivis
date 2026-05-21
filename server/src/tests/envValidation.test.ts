import { describe, expect, it, beforeEach, afterEach, vi } from 'vitest';
import { validateRuntimeEnvironment } from '../config/envValidation.js';

const originalEnv = { ...process.env };

describe('envValidation', () => {
    beforeEach(() => {
        process.env = { ...originalEnv };
    });

    afterEach(() => {
        process.env = { ...originalEnv };
    });

    it('throws in fail-fast mode when critical keys are missing', () => {
        delete process.env.DATABASE_URL;
        delete process.env.JWT_SECRET;
        delete process.env.SESSION_SECRET;
        delete process.env.INTERNAL_API_SECRET;

        expect(() => validateRuntimeEnvironment({ failFast: true })).toThrow(/Missing critical environment keys/i);
    });

    it('does not fail-fast on missing INTERNAL_API_SECRET unless strict mode is enabled', () => {
        process.env.DATABASE_URL = 'postgres://db';
        process.env.JWT_SECRET = 'jwt';
        process.env.SESSION_SECRET = 'session';
        delete process.env.INTERNAL_API_SECRET;

        expect(() => validateRuntimeEnvironment({ failFast: true })).not.toThrow();
        expect(() =>
            validateRuntimeEnvironment({ failFast: true, requireInternalSecret: true })
        ).toThrow(/INTERNAL_API_SECRET/i);
    });

    it('returns missing key lists in warning mode', () => {
        process.env.DATABASE_URL = 'postgres://db';
        process.env.JWT_SECRET = 'jwt';
        process.env.SESSION_SECRET = 'session';
        process.env.INTERNAL_API_SECRET = 'internal';
        delete process.env.SENTRY_DSN;

        const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
        const result = validateRuntimeEnvironment({ failFast: false });

        expect(result.missingCritical).toHaveLength(0);
        expect(result.missingOptional.length).toBeGreaterThan(0);
        expect(result.missingStrictOptional).toHaveLength(0);
        expect(warnSpy).toHaveBeenCalled();
        warnSpy.mockRestore();
    });
});
