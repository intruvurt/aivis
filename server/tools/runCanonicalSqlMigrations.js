import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPool } from '../src/services/postgresql.js';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migrationsDir = path.resolve(__dirname, '..', 'src', 'migrations');
async function ensureMigrationTable(client) {
    await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version BIGINT PRIMARY KEY,
      file_name TEXT NOT NULL,
      checksum_sha256 TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}
function parseMigrationFileName(name) {
    if (/\.retired\.sql$/i.test(name))
        return null;
    const match = name.match(/^(\d+)_.*\.sql$/i);
    if (!match)
        return null;
    return Number(match[1]);
}
function sha256(input) {
    return createHash('sha256').update(input, 'utf8').digest('hex');
}
async function loadMigrations() {
    const entries = await readdir(migrationsDir, { withFileTypes: true });
    const migrations = [];
    const seenVersions = new Set();
    for (const entry of entries) {
        if (!entry.isFile())
            continue;
        const version = parseMigrationFileName(entry.name);
        if (version === null)
            continue;
        if (seenVersions.has(version)) {
            throw new Error(`Duplicate migration version detected: ${version}`);
        }
        seenVersions.add(version);
        migrations.push({
            version,
            fileName: entry.name,
            absolutePath: path.join(migrationsDir, entry.name),
        });
    }
    migrations.sort((a, b) => a.version - b.version);
    return migrations;
}
async function main() {
    const dryRun = process.argv.includes('--dry-run');
    const offline = process.argv.includes('--offline') || String(process.env.CANONICAL_MIGRATION_OFFLINE || '').toLowerCase() === 'true';
    const migrations = await loadMigrations();
    if (dryRun && offline) {
        for (const migration of migrations) {
            console.log(`[db:migrate:canonical] DRY-RUN (offline) would apply ${migration.fileName}`);
        }
        console.log(`[db:migrate:canonical] planned ${migrations.length} migration(s) in offline mode; DB history checks skipped.`);
        return;
    }
    const pool = getPool();
    const client = await pool.connect();
    try {
        await ensureMigrationTable(client);
        const appliedRes = await client.query('SELECT version::text AS version, checksum_sha256 FROM schema_migrations');
        const appliedMap = new Map();
        for (const row of appliedRes.rows) {
            appliedMap.set(Number(row.version), String(row.checksum_sha256 || ''));
        }
        const maxAppliedVersion = Math.max(0, ...appliedMap.keys());
        const outOfOrderCandidates = migrations.filter((migration) => !appliedMap.has(migration.version) && migration.version < maxAppliedVersion);
        if (outOfOrderCandidates.length > 0) {
            const detail = outOfOrderCandidates
                .map((migration) => `${migration.fileName} (v${migration.version})`)
                .join(', ');
            throw new Error(`Out-of-order migration(s) detected beneath already-applied max version ${maxAppliedVersion}: ${detail}`);
        }
        let appliedCount = 0;
        for (const migration of migrations) {
            const sql = await readFile(migration.absolutePath, 'utf8');
            const checksum = sha256(sql);
            const existingChecksum = appliedMap.get(migration.version);
            if (existingChecksum) {
                if (existingChecksum !== checksum) {
                    throw new Error(`Checksum mismatch for migration ${migration.fileName} (version ${migration.version}). ` +
                        'Refusing to continue to protect canonical DB history.');
                }
                continue;
            }
            if (dryRun) {
                console.log(`[db:migrate:canonical] DRY-RUN would apply ${migration.fileName}`);
                appliedCount += 1;
                continue;
            }
            console.log(`[db:migrate:canonical] applying ${migration.fileName}`);
            await client.query('BEGIN');
            try {
                await client.query(sql);
                await client.query('INSERT INTO schema_migrations(version, file_name, checksum_sha256) VALUES ($1, $2, $3)', [migration.version, migration.fileName, checksum]);
                await client.query('COMMIT');
            }
            catch (error) {
                await client.query('ROLLBACK').catch(() => undefined);
                throw error;
            }
            appliedCount += 1;
        }
        console.log(`[db:migrate:canonical] ${dryRun ? 'planned' : 'applied'} ${appliedCount} migration(s); ` +
            `${migrations.length - appliedCount} already present.`);
    }
    finally {
        client.release();
    }
}
main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[db:migrate:canonical] FAIL: ${message}`);
    process.exit(1);
});
//# sourceMappingURL=runCanonicalSqlMigrations.js.map