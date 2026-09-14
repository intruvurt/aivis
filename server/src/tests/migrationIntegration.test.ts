import { exec } from 'child_process';
import { promisify } from 'util';
import pg from 'pg';

import pg from 'pg';

const MIGRATION_LOCK_KEY = 0x41495649;

async function createMigrationRunner() {
    const client = new pg.Client({
        connectionString: process.env.DATABASE_DIRECT_URL || process.env.DATABASE_URL,
    });
    await client.connect();
    return client;
}

async function acquireLock(client: pg.Client) {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY]);
}

async function releaseLock(client: pg.Client) {
    await client.query('COMMIT');
    await client.end();
}

describe('Migration Integration Tests', () => {
    jest.setTimeout(60000); // 60 seconds timeout

    test('Two-runner concurrency test', async () => {
        const runnerA = await createMigrationRunner();
        const runnerB = await createMigrationRunner();

        await acquireLock(runnerA);

        let runnerBBlocked = false;
        const runnerBPromise = (async () => {
            try {
                await acquireLock(runnerB);
            } catch (e) {
                // ignore errors
            }
            runnerBBlocked = true;
            await releaseLock(runnerB);
        })();

        // Wait briefly to ensure runnerB is blocked
        await new Promise((resolve) => setTimeout(resolve, 2000));

        expect(runnerBBlocked).toBe(false); // runnerB should be blocked

        // Release runnerA lock
        await releaseLock(runnerA);

        // Wait for runnerB to proceed
        await runnerBPromise;

        expect(runnerBBlocked).toBe(true); // runnerB should have acquired lock after runnerA
    });

    test('Rollback integrity test', async () => {
        const client = await createMigrationRunner();

        await client.query('BEGIN');
        await client.query('SELECT pg_advisory_xact_lock($1)', [MIGRATION_LOCK_KEY]);

        // Create test table
        await client.query('CREATE TABLE IF NOT EXISTS migration_test_table (id UUID PRIMARY KEY)');

        // Force failure
        let errorThrown = false;
        try {
            await client.query('SELECT fail_migration()');
        } catch (err) {
            errorThrown = true;
        }

        await client.query('ROLLBACK');

        expect(errorThrown).toBe(true);

        // Verify table does not exist
        const res = await client.query(`SELECT to_regclass('public.migration_test_table')`);
        expect(res.rows[0].to_regclass).toBeNull();

        await client.end();
    });

});
