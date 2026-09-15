/**
 * migrationIntegration.test.ts
 *
 * Real-PostgreSQL integration tests for advisory lock behaviour, transactional
 * DDL rollback, and two-runner concurrency serialisation.
 *
 * REQUIRES a disposable PostgreSQL instance.  These tests are skipped
 * automatically when MIGRATION_TEST_DATABASE_URL is not set, so they never
 * block the fast unit suite in CI environments that lack a database.
 *
 * Set this variable to a connection string pointing at a test-only database
 * that these tests are allowed to create and drop tables in freely.
 *
 *   MIGRATION_TEST_DATABASE_URL=postgres://user:pass@localhost:5432/aivis_test
 *
 * The test database must already exist; this suite does not create it.
 */

import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import pg from 'pg';

const TEST_DB_URL = process.env.MIGRATION_TEST_DATABASE_URL;
const LOCK_KEY = 0x41495649; // 'AIVI' in ASCII — same value as runMigrations()

// ---------------------------------------------------------------------------
// Deferred-promise helper (avoids setTimeout races)
// ---------------------------------------------------------------------------

function deferred<T = void>() {
    let resolve!: (value: T | PromiseLike<T>) => void;
    let reject!: (reason?: unknown) => void;
    const promise = new Promise<T>((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

// ---------------------------------------------------------------------------
// Client factory
// ---------------------------------------------------------------------------

async function connect(url: string): Promise<pg.Client> {
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    return client;
}

// ---------------------------------------------------------------------------
// Test suite
// ---------------------------------------------------------------------------

describe.skipIf(!TEST_DB_URL)(
    'Migration integration — requires MIGRATION_TEST_DATABASE_URL',
    () => {
        let db: pg.Client;

        beforeAll(async () => {
            db = await connect(TEST_DB_URL!);
        });

        afterAll(async () => {
            await db.end().catch(() => undefined);
        });

        beforeEach(async () => {
            // Clean up any leftover test tables between tests
            await db.query(`DROP TABLE IF EXISTS migration_integ_probe`);
        });

        // -----------------------------------------------------------------------
        // Test 1: advisory lock blocks a second concurrent connection
        // -----------------------------------------------------------------------
        it(
            'pg_advisory_xact_lock blocks runner B while runner A holds the transaction',
            async () => {
                const runnerA = await connect(TEST_DB_URL!);
                const runnerB = await connect(TEST_DB_URL!);
                const observer = await connect(TEST_DB_URL!);

                try {
                    // Runner A acquires the lock
                    await runnerA.query('BEGIN');
                    await runnerA.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);

                    // Confirm the lock is visible in pg_locks from the observer connection
                    const lockRes = await observer.query<{ count: string }>(
                        `SELECT COUNT(*)::int AS count
               FROM pg_locks
              WHERE locktype = 'advisory'
                AND objid = $1
                AND granted = true`,
                        [LOCK_KEY],
                    );
                    expect(Number(lockRes.rows[0].count)).toBeGreaterThan(0);

                    // Runner B starts its lock attempt — it must block
                    const bAcquired = deferred<boolean>();
                    let bReachedLock = false;

                    const bTask = (async () => {
                        await runnerB.query('BEGIN');
                        bReachedLock = true;
                        // This will block until A commits
                        await runnerB.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
                        bAcquired.resolve(true);
                        await runnerB.query('COMMIT');
                    })();

                    // Give runner B a moment to reach the lock call
                    await new Promise(r => setTimeout(r, 300));
                    expect(bReachedLock).toBe(true);

                    // B should NOT have acquired the lock yet
                    const bLockRes = await observer.query<{ count: string }>(
                        `SELECT COUNT(*)::int AS count
               FROM pg_locks
              WHERE locktype = 'advisory'
                AND objid = $1
                AND granted = true`,
                        [LOCK_KEY],
                    );
                    // Only A's lock is granted (count = 1); B is waiting
                    expect(Number(bLockRes.rows[0].count)).toBe(1);

                    // Release A — B should now proceed
                    await runnerA.query('COMMIT');

                    const gotLock = await Promise.race([
                        bAcquired.promise,
                        new Promise<boolean>(r => setTimeout(() => r(false), 5000)),
                    ]);
                    expect(gotLock).toBe(true);

                    await bTask; // clean up
                } finally {
                    await runnerA.end().catch(() => undefined);
                    await runnerB.end().catch(() => undefined);
                    await observer.end().catch(() => undefined);
                }
            },
            30_000,
        );

        // -----------------------------------------------------------------------
        // Test 2: ROLLBACK undoes transactional DDL
        // -----------------------------------------------------------------------
        it('DDL inside a rolled-back transaction does not persist to the database', async () => {
            const client = await connect(TEST_DB_URL!);
            try {
                await client.query('BEGIN');
                await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
                await client.query(
                    `CREATE TABLE migration_integ_probe (
             id UUID PRIMARY KEY DEFAULT gen_random_uuid()
           )`,
                );

                // Verify table exists within the transaction
                const inTx = await client.query(
                    `SELECT to_regclass('public.migration_integ_probe')`,
                );
                expect(inTx.rows[0].to_regclass).toBe('migration_integ_probe');

                // Roll back
                await client.query('ROLLBACK');

                // Table must not exist after rollback (use db not client — already committed nothing)
                const afterRollback = await db.query(
                    `SELECT to_regclass('public.migration_integ_probe')`,
                );
                expect(afterRollback.rows[0].to_regclass).toBeNull();
            } finally {
                await client.end().catch(() => undefined);
            }
        });

        // -----------------------------------------------------------------------
        // Test 3: advisory lock auto-releases at COMMIT
        // -----------------------------------------------------------------------
        it('advisory lock is gone from pg_locks after COMMIT', async () => {
            const client = await connect(TEST_DB_URL!);
            try {
                await client.query('BEGIN');
                await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);

                // Lock is held
                const before = await db.query<{ count: string }>(
                    `SELECT COUNT(*)::int AS count
             FROM pg_locks
            WHERE locktype = 'advisory'
              AND objid = $1
              AND granted = true`,
                    [LOCK_KEY],
                );
                expect(Number(before.rows[0].count)).toBeGreaterThan(0);

                await client.query('COMMIT');

                // Lock must be released
                const after = await db.query<{ count: string }>(
                    `SELECT COUNT(*)::int AS count
             FROM pg_locks
            WHERE locktype = 'advisory'
              AND objid = $1
              AND granted = true`,
                    [LOCK_KEY],
                );
                expect(Number(after.rows[0].count)).toBe(0);
            } finally {
                await client.end().catch(() => undefined);
            }
        });

        // -----------------------------------------------------------------------
        // Test 4: advisory lock auto-releases at ROLLBACK
        // -----------------------------------------------------------------------
        it('advisory lock is gone from pg_locks after ROLLBACK', async () => {
            const client = await connect(TEST_DB_URL!);
            try {
                await client.query('BEGIN');
                await client.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);

                await client.query('ROLLBACK');

                const after = await db.query<{ count: string }>(
                    `SELECT COUNT(*)::int AS count
             FROM pg_locks
            WHERE locktype = 'advisory'
              AND objid = $1
              AND granted = true`,
                    [LOCK_KEY],
                );
                expect(Number(after.rows[0].count)).toBe(0);
            } finally {
                await client.end().catch(() => undefined);
            }
        });

        // -----------------------------------------------------------------------
        // Test 5: runner B rechecks state after acquiring lock following A's commit
        // -----------------------------------------------------------------------
        it(
            'runner B sees committed state from runner A after acquiring the lock',
            async () => {
                const runnerA = await connect(TEST_DB_URL!);
                const runnerB = await connect(TEST_DB_URL!);

                try {
                    // A creates a sentinel table inside the lock
                    await runnerA.query('BEGIN');
                    await runnerA.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
                    await runnerA.query(
                        `CREATE TABLE IF NOT EXISTS migration_integ_probe (
               id UUID PRIMARY KEY DEFAULT gen_random_uuid()
             )`,
                    );
                    await runnerA.query('COMMIT');

                    // B acquires the lock and must see the table
                    await runnerB.query('BEGIN');
                    await runnerB.query('SELECT pg_advisory_xact_lock($1)', [LOCK_KEY]);
                    const res = await runnerB.query(
                        `SELECT to_regclass('public.migration_integ_probe')`,
                    );
                    expect(res.rows[0].to_regclass).toBe('migration_integ_probe');
                    await runnerB.query('COMMIT');
                } finally {
                    await runnerA.end().catch(() => undefined);
                    await runnerB.end().catch(() => undefined);
                    // Clean up
                    await db.query(`DROP TABLE IF EXISTS migration_integ_probe`);
                }
            },
            30_000,
        );
    },
);
