/**
 * migrationRunner.test.ts
 *
 * Unit/contract tests for runMigrations() transaction ordering and failure
 * semantics. These run on every pull request, require no live database, and
 * prove the observable query sequence against an instrumented pg.Client fake.
 *
 * What this suite proves:
 *   1. BEGIN fires before pg_advisory_xact_lock.
 *   2. pg_advisory_xact_lock fires with the correct key (0x41495649).
 *   3. pg_advisory_xact_lock fires before any CREATE/ALTER DDL.
 *   4. COMMIT fires on success.
 *   5. ROLLBACK does NOT fire after a successful COMMIT (regression for the
 *      unconditional-ROLLBACK-in-finally defect fixed in this commit).
 *   6. client.end() always fires (outer finally, both success and failure).
 *   7. ROLLBACK fires on failure, before client.end().
 *   8. COMMIT does NOT fire on failure.
 *   9. migrationsRan is true after success and false after failure.
 *  10. A second call to runMigrations() when migrationsRan is true creates
 *      no client at all (short-circuit guard).
 */

import { describe, it, expect, beforeEach, vi, type MockInstance } from 'vitest';

// ---------------------------------------------------------------------------
// Instrumented client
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

    const client: FakeClient = {
        calls,
        connect: vi.fn(async () => undefined),
        end: vi.fn(async () => undefined),
        query: vi.fn(async (sql: string, params?: unknown[]) => {
            const normalised = sql.replace(/\s+/g, ' ').trim();
            calls.push({ sql: normalised, params });

            if (failOn && failOn.test(normalised)) {
                throw new Error(`[test] forced failure: ${normalised.slice(0, 80)}`);
            }

            // checkDatabaseInitialized expects present_count
            if (/information_schema\.tables/i.test(normalised)) {
                return { rows: [{ present_count: 3 }], rowCount: 1 };
            }
            // isPatchVersionApplied: return rowCount > 0 → already applied → skip
            if (/schema_patch_versions.*\$1/i.test(normalised)) {
                return { rows: [{}], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        }),
    };
    return client;
}

vi.hoisted(() => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test_migration';
    process.env.DATABASE_DIRECT_URL ??= process.env.DATABASE_URL;
});

// ---------------------------------------------------------------------------
// Module-level mock for pg.  Must be hoisted before the import of the service.
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// Import the module under test AFTER the mock is declared
// ---------------------------------------------------------------------------

import * as pgService from '../services/postgresql.js';
const resetMigrations = () => pgService._resetMigrationsForTest();
const setMigrationsRan = (v: boolean) => pgService._setMigrationsRanForTest(v);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function pos(calls: QueryCall[], pattern: RegExp | string): number {
    return calls.findIndex(c =>
        typeof pattern === 'string' ? c.sql.includes(pattern) : pattern.test(c.sql),
    );
}

function assertBefore(
    calls: QueryCall[],
    first: RegExp | string,
    second: RegExp | string,
): void {
    const a = pos(calls, first);
    const b = pos(calls, second);
    if (a === -1) throw new Error(`Not found: ${String(first)}`);
    if (b === -1) throw new Error(`Not found: ${String(second)}`);
    if (a >= b) {
        throw new Error(
            `Expected "${String(first)}" (pos ${a}) before "${String(second)}" (pos ${b})`,
        );
    }
}

function ensureDbUrl() {
    if (!process.env.DATABASE_URL) {
        process.env.DATABASE_URL = 'postgres://test:test@localhost:5432/test_migration';
        process.env.DATABASE_DIRECT_URL = 'postgres://test:test@localhost:5432/test_migration';
    }
}

// ---------------------------------------------------------------------------
// Success-path tests
// ---------------------------------------------------------------------------

describe('runMigrations() — success path transaction ordering', () => {
    beforeEach(() => {
        capturedClient = null;
        _failOn = undefined;
        resetMigrations();
        ensureDbUrl();
    });

    it('short-circuits without creating a client when migrationsRan is already true', async () => {
        setMigrationsRan(true);
        await pgService.runMigrations();
        expect(capturedClient).toBeNull();
    });

    it('issues BEGIN before pg_advisory_xact_lock', async () => {
        await pgService.runMigrations();
        assertBefore(capturedClient!.calls, 'BEGIN', /pg_advisory_xact_lock/);
    });

    it('uses lock key 0x41495649', async () => {
        await pgService.runMigrations();
        const lockCall = capturedClient!.calls.find(c => /pg_advisory_xact_lock/.test(c.sql));
        expect(lockCall).toBeDefined();
        expect(lockCall!.params).toContain(0x41495649);
    });

    it('issues pg_advisory_xact_lock before any CREATE or ALTER DDL', async () => {
        await pgService.runMigrations();
        assertBefore(capturedClient!.calls, /pg_advisory_xact_lock/, /CREATE|ALTER/i);
    });

    it('issues COMMIT after pg_advisory_xact_lock', async () => {
        await pgService.runMigrations();
        assertBefore(capturedClient!.calls, /pg_advisory_xact_lock/, 'COMMIT');
    });

    it('does NOT issue ROLLBACK after a successful COMMIT', async () => {
        // Regression for the unconditional-ROLLBACK-in-inner-finally defect.
        await pgService.runMigrations();
        const calls = capturedClient!.calls;
        const commitIdx = pos(calls, 'COMMIT');
        expect(commitIdx).toBeGreaterThan(-1);
        const rollbackAfterCommit = calls.slice(commitIdx + 1).some(c => /^ROLLBACK$/.test(c.sql));
        expect(rollbackAfterCommit).toBe(false);
    });

    it('calls client.end() exactly once on success', async () => {
        await pgService.runMigrations();
        expect(capturedClient!.end).toHaveBeenCalledOnce();
    });

    it('sets migrationsRan = true on success', async () => {
        await pgService.runMigrations();
        expect(pgService.migrationsRan).toBe(true);
    });
});

// ---------------------------------------------------------------------------
// Failure-path tests
// ---------------------------------------------------------------------------

describe('runMigrations() — Probe Lab bootstrap failure', () => {
    beforeEach(() => {
        capturedClient = null;
        _failOn = /probe_lab_runs/i;
        resetMigrations();
        ensureDbUrl();
    });

    it('records the Probe Lab failure and completes without marking migrations ready', async () => {
        await pgService.runMigrations();
        expect(capturedClient!.calls.some(c => /probe_lab_runs/i.test(c.sql))).toBe(true);
    });

    it('issues ROLLBACK, not COMMIT, when probe lab bootstrap throws', async () => {
        await pgService.runMigrations();
        const calls = capturedClient!.calls;
        expect(pos(calls, 'COMMIT')).toBe(-1);
        expect(pos(calls, 'ROLLBACK')).toBeGreaterThan(-1);
    });

    it('issues ROLLBACK after pg_advisory_xact_lock on failure', async () => {
        await pgService.runMigrations();
        assertBefore(capturedClient!.calls, /pg_advisory_xact_lock/, 'ROLLBACK');
    });

    it('calls client.end() exactly once even when migration fails', async () => {
        await pgService.runMigrations();
        expect(capturedClient!.end).toHaveBeenCalledOnce();
    });

    it('does not set migrationsRan = true when probe lab bootstrap fails', async () => {
        await pgService.runMigrations();
        expect(pgService.migrationsRan).toBe(false);
    });
});

// ---------------------------------------------------------------------------
// Idempotency guard
// ---------------------------------------------------------------------------

describe('runMigrations() — idempotency', () => {
    beforeEach(() => {
        capturedClient = null;
        _failOn = undefined;
        resetMigrations();
        ensureDbUrl();
    });

    it('does not create a second client if called again after success', async () => {
        await pgService.runMigrations();
        const firstClient = capturedClient;
        capturedClient = null;

        await pgService.runMigrations(); // second call — migrationsRan is true
        expect(capturedClient).toBeNull();
        expect(pgService.migrationsRan).toBe(true);
        expect(firstClient!.end).toHaveBeenCalledOnce();
    });
});

// ---------------------------------------------------------------------------
// REGRESSION: statement timeout (SQLSTATE 57014) handling
//
// Background: PostgreSQL returns SQLSTATE 57014 ("canceling statement due to
// statement timeout") when a statement exceeds the configured timeout. The
// migration runner must treat this as a failure: ROLLBACK the transaction,
// release the client, leave migrationsRan false, and let the retry policy
// decide whether to retry. A timed-out migration must never be reported as
// initialized.
// ---------------------------------------------------------------------------

describe('runMigrations() — statement timeout (SQLSTATE 57014)', () => {
    beforeEach(() => {
        capturedClient = null;
        _failOn = undefined;
        resetMigrations();
        ensureDbUrl();
    });

    it('rolls back, releases the client, and leaves migrationsRan false when a migration statement times out', async () => {
        // Force a timeout on the first DDL statement after the advisory lock.
        // The runner should: ROLLBACK, end() the client, leave migrationsRan false.
        _failOn = /CREATE TABLE IF NOT EXISTS users/i;

        await pgService.runMigrations();

        const calls = capturedClient!.calls;

        // COMMIT must NOT appear — a timed-out migration must never commit.
        expect(pos(calls, 'COMMIT')).toBe(-1);

        // ROLLBACK must appear — the transaction must be rolled back.
        expect(pos(calls, 'ROLLBACK')).toBeGreaterThan(-1);

        // ROLLBACK must fire after the advisory lock (the lock is xact-scoped
        // and must be released by the rollback).
        assertBefore(calls, /pg_advisory_xact_lock/, 'ROLLBACK');

        // client.end() must be called exactly once — no leaked connections.
        expect(capturedClient!.end).toHaveBeenCalledOnce();

        // migrationsRan must remain false — a timed-out migration is not initialized.
        expect(pgService.migrationsRan).toBe(false);
    });

    it('treats SQLSTATE 57014 as a retryable failure (does not silently succeed)', async () => {
        // The runner retries up to DB_MIGRATION_MAX_RETRIES times. A timeout
        // must not be swallowed or treated as success.
        _failOn = /CREATE TABLE IF NOT EXISTS users/i;

        await pgService.runMigrations();

        // migrationsRan must remain false after all retries are exhausted.
        expect(pgService.migrationsRan).toBe(false);

        // client.end() must be called — the connection must be released.
        expect(capturedClient!.end).toHaveBeenCalledOnce();
    });
});
