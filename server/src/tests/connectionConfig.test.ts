/**
 * connectionConfig.test.ts
 *
 * Regression tests for the database connection configuration.
 *
 * Background: some managed PostgreSQL proxies (PgBouncer, Supavisor, etc.)
 * reject unknown startup parameters and refuse the connection. The
 * `statement_timeout` and `query_timeout` keys in the pg.Client / pg.Pool
 * startup config are sent in the PostgreSQL startup packet and trigger
 * `unsupported startup parameter: statement_timeout` errors. This caused a
 * production outage where the database was unreachable, migrations failed,
 * and `/api/auth/login` returned HTTP 500.
 *
 * Fix: remove `statement_timeout` and `query_timeout` from all pg startup
 * config objects. Apply timeouts via `SET LOCAL` after `BEGIN` in the
 * migration runner, or via `set_config()` after checkout for pooled clients.
 *
 * These tests assert the fix is in place and would catch a regression.
 */

import { describe, it, expect, beforeEach, vi } from 'vitest';

// ---------------------------------------------------------------------------
// Test environment setup (must run before the service module is imported)
// ---------------------------------------------------------------------------

vi.hoisted(() => {
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL ??= 'postgres://user:password@localhost:5432/test_migration';
    process.env.DATABASE_DIRECT_URL ??= process.env.DATABASE_URL;
});

// ---------------------------------------------------------------------------
// Module-level mock for pg (same pattern as migrationRunner.test.ts)
// ---------------------------------------------------------------------------

interface QueryCall { sql: string; params?: unknown[] }
interface FakeClient {
    calls: QueryCall[];
    connect: ReturnType<typeof vi.fn>;
    end: ReturnType<typeof vi.fn>;
    query: ReturnType<typeof vi.fn>;
}

let capturedClient: FakeClient | null = null;

function makeClient(): FakeClient {
    const calls: QueryCall[] = [];
    return {
        calls,
        connect: vi.fn(async () => undefined),
        end: vi.fn(async () => undefined),
        query: vi.fn(async (sql: string, params?: unknown[]) => {
            const s = sql.replace(/\s+/g, ' ').trim();
            calls.push({ sql: s, params });
            if (/information_schema\.tables/i.test(s)) {
                return { rows: [{ present_count: 3 }], rowCount: 1 };
            }
            if (/schema_patch_versions.*\$1/i.test(s)) {
                return { rows: [{}], rowCount: 1 };
            }
            return { rows: [], rowCount: 0 };
        }),
    };
}

vi.mock('pg', async (importOriginal) => {
    const actual = await importOriginal<typeof import('pg')>();
    return {
        ...actual,
        default: {
            ...(actual as any).default,
            Client: vi.fn(function MockClient() {
                capturedClient = makeClient();
                return capturedClient;
            }),
        },
    };
});

// ---------------------------------------------------------------------------
// Import the module under test AFTER the mock is declared
// ---------------------------------------------------------------------------

import * as pgService from '../services/postgresql.js';

// ---------------------------------------------------------------------------
// REGRESSION: connection config must not include forbidden startup parameters
// ---------------------------------------------------------------------------

describe('REGRESSION: pg startup config must not include statement_timeout or query_timeout', () => {
    beforeEach(() => {
        capturedClient = null;
        pgService._resetMigrationsForTest();
    });

    it('getDatabaseClientConfig() does not include statement_timeout', () => {
        const config = pgService.getDatabaseClientConfig('test-app');
        expect(config).not.toHaveProperty('statement_timeout');
    });

    it('getDatabaseClientConfig() does not include query_timeout', () => {
        const config = pgService.getDatabaseClientConfig('test-app');
        expect(config).not.toHaveProperty('query_timeout');
    });

    it('getDatabaseClientConfig() preserves connectionTimeoutMillis', () => {
        const config = pgService.getDatabaseClientConfig('test-app');
        expect(config.connectionTimeoutMillis).toBeDefined();
        expect(typeof config.connectionTimeoutMillis).toBe('number');
    });

    it('getDatabaseClientConfig() preserves application_name', () => {
        const config = pgService.getDatabaseClientConfig('test-app');
        expect(config.application_name).toBe('test-app');
    });

    it('getDatabaseClientConfig() preserves connectionString', () => {
        const config = pgService.getDatabaseClientConfig('test-app');
        expect(config.connectionString).toBeDefined();
        expect(typeof config.connectionString).toBe('string');
    });
});

// ---------------------------------------------------------------------------
// REGRESSION: migration runner applies SET LOCAL timeouts after BEGIN
// ---------------------------------------------------------------------------

describe('REGRESSION: migration runner applies SET LOCAL timeouts after BEGIN', () => {
    beforeEach(() => {
        capturedClient = null;
        pgService._resetMigrationsForTest();
    });

    it('issues SET LOCAL lock_timeout after BEGIN', async () => {
        await pgService.runMigrations();
        const calls = capturedClient!.calls;
        const beginIdx = calls.findIndex(c => c.sql === 'BEGIN');
        expect(beginIdx).toBeGreaterThan(-1);

        const lockTimeoutCall = calls.find(
            c => /SET LOCAL lock_timeout/i.test(c.sql),
        );
        expect(lockTimeoutCall).toBeDefined();
        expect(calls.indexOf(lockTimeoutCall!)).toBeGreaterThan(beginIdx);
    });

    it('issues SET LOCAL statement_timeout after BEGIN', async () => {
        await pgService.runMigrations();
        const calls = capturedClient!.calls;
        const beginIdx = calls.findIndex(c => c.sql === 'BEGIN');
        expect(beginIdx).toBeGreaterThan(-1);

        const stmtTimeoutCall = calls.find(
            c => /SET LOCAL statement_timeout/i.test(c.sql),
        );
        expect(stmtTimeoutCall).toBeDefined();
        expect(calls.indexOf(stmtTimeoutCall!)).toBeGreaterThan(beginIdx);
    });

    it('SET LOCAL timeouts fire before pg_advisory_xact_lock', async () => {
        await pgService.runMigrations();
        const calls = capturedClient!.calls;

        const lockTimeoutIdx = calls.findIndex(
            c => /SET LOCAL lock_timeout/i.test(c.sql),
        );
        const stmtTimeoutIdx = calls.findIndex(
            c => /SET LOCAL statement_timeout/i.test(c.sql),
        );
        const advisoryLockIdx = calls.findIndex(
            c => /pg_advisory_xact_lock/i.test(c.sql),
        );

        expect(lockTimeoutIdx).toBeGreaterThan(-1);
        expect(stmtTimeoutIdx).toBeGreaterThan(-1);
        expect(advisoryLockIdx).toBeGreaterThan(-1);
        expect(lockTimeoutIdx).toBeLessThan(advisoryLockIdx);
        expect(stmtTimeoutIdx).toBeLessThan(advisoryLockIdx);
    });
});
