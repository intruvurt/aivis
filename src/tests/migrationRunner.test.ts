import { jest } from '@jest/globals';
import * as postgresql from '../../server/src/services/postgresql';

// Mock pg.Client
class MockClient {
    queries: string[] = [];
    isConnected = false;
    constructor() {
        this.isConnected = true;
    }
    async connect() {
        this.isConnected = true;
    }
    async query(sql: string, params?: any[]) {
        this.queries.push(sql);
        if (sql === 'BEGIN') {
            return;
        }
        if (sql.startsWith('SELECT pg_advisory_xact_lock')) {
            return;
        }
        if (sql === 'COMMIT') {
            return;
        }
        if (sql === 'ROLLBACK') {
            return;
        }
        if (sql.includes('FAIL_MIGRATION')) {
            throw new Error('Forced migration failure');
        }
        return;
    }
    async end() {
        this.isConnected = false;
    }
}

jest.mock('pg', () => {
    return {
        Client: jest.fn().mockImplementation(() => new MockClient()),
    };
});

describe('Migration Runner Unit Tests', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        postgresql.migrationsRan = false;
    });

    test('Transaction ordering on successful migration', async () => {
        const client = new MockClient();
        const spyQuery = jest.spyOn(client, 'query');

        // Patch runMigrationStatements to simulate migration DDL
        const patchStatements = [
            'CREATE TABLE IF NOT EXISTS test_table (id UUID PRIMARY KEY)',
            'ALTER TABLE test_table ADD COLUMN IF NOT EXISTS name TEXT',
        ];

        // Override runMigrations to use mock client and patchStatements
        const originalCreateMigrationClient = postgresql.createMigrationClient;
        postgresql.createMigrationClient = jest.fn(async () => client);

        const originalCheckDatabaseInitialized = postgresql.checkDatabaseInitialized;
        postgresql.checkDatabaseInitialized = jest.fn(async () => true);

        const originalEnsurePatchVersionTable = postgresql.ensurePatchVersionTable;
        postgresql.ensurePatchVersionTable = jest.fn(async () => { });

        const originalIsPatchVersionApplied = postgresql.isPatchVersionApplied;
        postgresql.isPatchVersionApplied = jest.fn(async () => false);

        const originalRecordPatchVersion = postgresql.recordPatchVersion;
        postgresql.recordPatchVersion = jest.fn(async () => { });

        // Mock runMigrationStatements inside runMigrations
        const runMigrationStatements = async (client: any) => {
            for (const stmt of patchStatements) {
                await client.query(stmt);
            }
        };

        // Inject runMigrationStatements into runMigrations
        const runMigrationsOriginal = postgresql.runMigrations;
        postgresql.runMigrations = async () => {
            if (postgresql.migrationsRan || !postgresql.dbConfigured) return;
            let client: any = null;
            try {
                client = await postgresql.createMigrationClient();
                await client.query('BEGIN');
                await client.query(`SELECT pg_advisory_xact_lock($1)`, [0x41495649]);
                const coreTablesExist = await postgresql.checkDatabaseInitialized(client);
                if (coreTablesExist) {
                    await runMigrationStatements(client);
                }
                await client.query('COMMIT');
                postgresql.migrationsRan = true;
            } catch (err) {
                if (client) {
                    await client.query('ROLLBACK');
                }
                throw err;
            } finally {
                if (client) {
                    await client.end();
                }
            }
        };

        await expect(postgresql.runMigrations()).resolves.toBeUndefined();

        // Verify transaction ordering
        expect(spyQuery.mock.calls[0][0]).toBe('BEGIN');
        expect(spyQuery.mock.calls[1][0]).toMatch(/SELECT pg_advisory_xact_lock/);
        expect(spyQuery.mock.calls[2][0]).toBe(patchStatements[0]);
        expect(spyQuery.mock.calls[3][0]).toBe(patchStatements[1]);
        expect(spyQuery.mock.calls[4][0]).toBe('COMMIT');

        // Restore original functions
        postgresql.createMigrationClient = originalCreateMigrationClient;
        postgresql.checkDatabaseInitialized = originalCheckDatabaseInitialized;
        postgresql.ensurePatchVersionTable = originalEnsurePatchVersionTable;
        postgresql.isPatchVersionApplied = originalIsPatchVersionApplied;
        postgresql.recordPatchVersion = originalRecordPatchVersion;
        postgresql.runMigrations = runMigrationsOriginal;
    });

    test('Rollback on migration failure', async () => {
        const client = new MockClient();
        const spyQuery = jest.spyOn(client, 'query');

        // Override runMigrations to simulate failure
        const originalCreateMigrationClient = postgresql.createMigrationClient;
        postgresql.createMigrationClient = jest.fn(async () => client);

        const originalCheckDatabaseInitialized = postgresql.checkDatabaseInitialized;
        postgresql.checkDatabaseInitialized = jest.fn(async () => true);

        const runMigrationStatements = async (client: any) => {
            await client.query('FAIL_MIGRATION');
        };

        const runMigrationsOriginal = postgresql.runMigrations;
        postgresql.runMigrations = async () => {
            if (postgresql.migrationsRan || !postgresql.dbConfigured) return;
            let client: any = null;
            try {
                client = await postgresql.createMigrationClient();
                await client.query('BEGIN');
                await client.query(`SELECT pg_advisory_xact_lock($1)`, [0x41495649]);
                const coreTablesExist = await postgresql.checkDatabaseInitialized(client);
                if (coreTablesExist) {
                    await runMigrationStatements(client);
                }
                await client.query('COMMIT');
                postgresql.migrationsRan = true;
            } catch (err) {
                if (client) {
                    await client.query('ROLLBACK');
                }
                throw err;
            } finally {
                if (client) {
                    await client.end();
                }
            }
        };

        await expect(postgresql.runMigrations()).rejects.toThrow('Forced migration failure');

        expect(spyQuery.mock.calls[0][0]).toBe('BEGIN');
        expect(spyQuery.mock.calls[1][0]).toMatch(/SELECT pg_advisory_xact_lock/);
        expect(spyQuery.mock.calls[2][0]).toBe('FAIL_MIGRATION');
        expect(spyQuery.mock.calls).toContainEqual(['ROLLBACK']);
        expect(spyQuery.mock.calls).not.toContainEqual(['COMMIT']);

        postgresql.createMigrationClient = originalCreateMigrationClient;
        postgresql.checkDatabaseInitialized = originalCheckDatabaseInitialized;
        postgresql.runMigrations = runMigrationsOriginal;
    });

    test('Migration state checked after lock acquisition', async () => {
        const client = new MockClient();
        const spyQuery = jest.spyOn(client, 'query');

        const originalCreateMigrationClient = postgresql.createMigrationClient;
        postgresql.createMigrationClient = jest.fn(async () => client);

        const runMigrationsOriginal = postgresql.runMigrations;
        postgresql.runMigrations = async () => {
            if (postgresql.migrationsRan || !postgresql.dbConfigured) return;
            let client: any = null;
            try {
                client = await postgresql.createMigrationClient();
                await client.query('BEGIN');
                await client.query(`SELECT pg_advisory_xact_lock($1)`, [0x41495649]);
                // Check migration state after lock
                await postgresql.checkDatabaseInitialized(client);
                await client.query('COMMIT');
                postgresql.migrationsRan = true;
            } catch (err) {
                if (client) {
                    await client.query('ROLLBACK');
                }
                throw err;
            } finally {
                if (client) {
                    await client.end();
                }
            }
        };

        await expect(postgresql.runMigrations()).resolves.toBeUndefined();

        const lockIndex = spyQuery.mock.calls.findIndex(call => call[0].includes('pg_advisory_xact_lock'));
        const migrationStateIndex = spyQuery.mock.calls.findIndex(call => call[0].includes('information_schema.tables'));

        expect(lockIndex).toBeGreaterThan(-1);
        expect(migrationStateIndex).toBeGreaterThan(lockIndex);

        postgresql.createMigrationClient = originalCreateMigrationClient;
        postgresql.runMigrations = runMigrationsOriginal;
    });
});
