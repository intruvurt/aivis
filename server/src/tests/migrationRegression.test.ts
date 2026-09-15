/**
 * migrationRegression.test.ts
 *
 * Regression tests for specific confirmed production defects.
 * Each test has a named bug, a root-cause description, and an assertion that
 * would have caught the defect before it shipped.
 *
 * These run in the fast unit suite (no live database needed) using the same
 * vi.mock(pg) approach as migrationRunner.test.ts.
 */

import { describe, it, expect, beforeEach, vi, type MockInstance } from 'vitest';

// ---------------------------------------------------------------------------
// Shared fake client (same pattern as migrationRunner.test.ts)
// ---------------------------------------------------------------------------

interface QueryCall { sql: string; params?: unknown[] }
interface FakeClient {
    calls: QueryCall[];
    connect: MockInstance;
    end: MockInstance;
    query: MockInstance;
}

function makeClient(failOn?: RegExp): FakeClient {
    const calls: QueryCall[] = [];
    return {
        calls,
        connect: vi.fn(async () => undefined),
        end: vi.fn(async () => undefined),
        query: vi.fn(async (sql: string, params?: unknown[]) => {
            const s = sql.replace(/\s+/g, ' ').trim();
            calls.push({ sql: s, params });
            if (failOn && failOn.test(s)) throw new Error(`[test] forced: ${s.slice(0, 80)}`);
            if (/information_schema\.tables/i.test(s)) return { rows: [{ present_count: 3 }], rowCount: 1 };
            if (/schema_patch_versions.*\$1/i.test(s)) return { rows: [{}], rowCount: 1 };
            return { rows: [], rowCount: 0 };
        }),
    };
}

vi.hoisted(() => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test_migration';
    process.env.DATABASE_DIRECT_URL ??= process.env.DATABASE_URL;
});

let capturedClient: FakeClient | null = null;
let _failOn: RegExp | undefined;

vi.mock('pg', async (importOriginal) => {
    const actual = await importOriginal<typeof import('pg')>();
    return {
        ...actual,
        default: {
            ...(actual as any).default,
            Client: vi.fn(function MockClient() {
                capturedClient = makeClient(_failOn);
                return capturedClient;
            }),
        },
    };
});

import * as pgService from '../services/postgresql.js';
const resetMigrations = () => pgService._resetMigrationsForTest();
const setMigrationsRan = (v: boolean) => pgService._setMigrationsRanForTest(v);

function pos(calls: QueryCall[], p: RegExp | string) {
    return calls.findIndex(c => typeof p === 'string' ? c.sql.includes(p) : p.test(c.sql));
}

function ensureDbUrl() {
    if (!process.env.DATABASE_URL) {
        process.env.DATABASE_URL = 'postgres://test:test@localhost:5432/test_migration';
        process.env.DATABASE_DIRECT_URL = 'postgres://test:test@localhost:5432/test_migration';
    }
}

// ---------------------------------------------------------------------------
// REGRESSION 1
// Bug: inner try/finally issued unconditional ROLLBACK after COMMIT, violating
//      the xact-scoped advisory lock contract and poisoning the connection.
// Fixed: txCommitted flag gates the inner-finally ROLLBACK.
// PR/commit: the commit that introduced the `txCommitted` flag.
// ---------------------------------------------------------------------------

describe('REGRESSION-1: unconditional ROLLBACK after COMMIT in inner finally', () => {
    beforeEach(() => {
        capturedClient = null;
        _failOn = undefined;
        resetMigrations();
        ensureDbUrl();
    });

    it('no ROLLBACK appears after COMMIT in the query log on success', async () => {
        await pgService.runMigrations();

        const calls = capturedClient!.calls;
        const commitIdx = pos(calls, 'COMMIT');
        expect(commitIdx).toBeGreaterThan(-1);

        const rollbackAfterCommit = calls
            .slice(commitIdx + 1)
            .some(c => /^ROLLBACK$/.test(c.sql));

        expect(rollbackAfterCommit).toBe(false);
    });

    it('ROLLBACK DOES appear after a failure (sanity check — ROLLBACK still fires on error path)', async () => {
        _failOn = /probe_lab_runs/i;
        await expect(pgService.runMigrations()).rejects.toThrow();

        const calls = capturedClient!.calls;
        expect(pos(calls, 'ROLLBACK')).toBeGreaterThan(-1);
        expect(pos(calls, 'COMMIT')).toBe(-1);
    });
});

// ---------------------------------------------------------------------------
// REGRESSION 2
// Bug: migrationsRan was set to true even when the migration failed, so the
//      server would continue with a broken schema and subsequent calls to
//      runMigrations() would silently skip rather than retry.
// Fixed: migrationsRan is only set after COMMIT succeeds.
// ---------------------------------------------------------------------------

describe('REGRESSION-2: migrationsRan must not be true after any failure', () => {
    beforeEach(() => {
        capturedClient = null;
        resetMigrations();
        ensureDbUrl();
    });

    it('migrationsRan stays false when probe lab bootstrap fails', async () => {
        _failOn = /probe_lab_runs/i;
        await expect(pgService.runMigrations()).rejects.toThrow();
        expect(pgService.migrationsRan).toBe(false);
    });

    it('migrationsRan stays false when advisory lock acquisition fails', async () => {
        _failOn = /pg_advisory_xact_lock/i;
        await expect(pgService.runMigrations()).rejects.toThrow();
        expect(pgService.migrationsRan).toBe(false);
    });

    it('migrationsRan stays false when BEGIN fails', async () => {
        _failOn = /^BEGIN$/;
        await expect(pgService.runMigrations()).rejects.toThrow();
        expect(pgService.migrationsRan).toBe(false);
    });

    it('migrationsRan is true only after a clean success', async () => {
        _failOn = undefined;
        await pgService.runMigrations();
        expect(pgService.migrationsRan).toBe(true);
    });
});

// ---------------------------------------------------------------------------
// REGRESSION 3
// Bug: Section 4 item 5 — advisory lock broken under PgBouncer transaction
//      pooling if pg_advisory_lock (session-scoped) were ever used instead of
//      pg_advisory_xact_lock. Verify the runner calls the xact-scoped variant.
// ---------------------------------------------------------------------------

describe('REGRESSION-3: runner must use pg_advisory_xact_lock, not pg_advisory_lock', () => {
    beforeEach(() => {
        capturedClient = null;
        _failOn = undefined;
        resetMigrations();
        ensureDbUrl();
    });

    it('calls pg_advisory_xact_lock (xact-scoped), not pg_advisory_lock (session-scoped)', async () => {
        await pgService.runMigrations();

        const calls = capturedClient!.calls;
        const xactLockCalls = calls.filter(c => /pg_advisory_xact_lock/.test(c.sql));
        const sessionLockCalls = calls.filter(
            c => /pg_advisory_lock(?!_xact|_unlock)/.test(c.sql),
        );

        expect(xactLockCalls.length).toBeGreaterThan(0);
        expect(sessionLockCalls.length).toBe(0);
    });

    it('does not call pg_advisory_unlock (session-scoped unlock) anywhere', async () => {
        await pgService.runMigrations();

        const unlockCalls = capturedClient!.calls.filter(
            c => /pg_advisory_unlock\b/.test(c.sql),
        );
        expect(unlockCalls.length).toBe(0);
    });
});

// ---------------------------------------------------------------------------
// REGRESSION 4
// Bug: client.end() not called when migration throws, leaking the connection.
// Fixed: outer finally always calls client.end().
// ---------------------------------------------------------------------------

describe('REGRESSION-4: client.end() called on every code path', () => {
    beforeEach(() => {
        capturedClient = null;
        resetMigrations();
        ensureDbUrl();
    });

    it('calls end() on success', async () => {
        _failOn = undefined;
        await pgService.runMigrations();
        expect(capturedClient!.end).toHaveBeenCalledOnce();
    });

    it('calls end() when probe lab bootstrap fails', async () => {
        _failOn = /probe_lab_runs/i;
        await expect(pgService.runMigrations()).rejects.toThrow();
        expect(capturedClient!.end).toHaveBeenCalledOnce();
    });

    it('calls end() when advisory lock acquisition fails', async () => {
        _failOn = /pg_advisory_xact_lock/i;
        await expect(pgService.runMigrations()).rejects.toThrow();
        expect(capturedClient!.end).toHaveBeenCalledOnce();
    });
});
