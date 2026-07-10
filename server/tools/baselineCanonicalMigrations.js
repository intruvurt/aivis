import 'dotenv/config';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getPool } from '../src/services/postgresql.js';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migrationsDir = path.resolve(__dirname, '..', 'src', 'migrations');
function parseVersion(name) {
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
    const result = [];
    for (const entry of entries) {
        if (!entry.isFile())
            continue;
        const version = parseVersion(entry.name);
        if (version == null)
            continue;
        const sql = await readFile(path.join(migrationsDir, entry.name), 'utf8');
        result.push({ version, fileName: entry.name, checksum: sha256(sql) });
    }
    result.sort((a, b) => a.version - b.version);
    return result;
}
async function main() {
    const fromArg = process.argv.find((arg) => arg.startsWith('--from='));
    const fromVersion = fromArg ? Number(fromArg.slice('--from='.length)) : 1;
    if (!Number.isFinite(fromVersion) || fromVersion < 1) {
        throw new Error('Invalid --from value');
    }
    const migrations = await loadMigrations();
    const pool = getPool();
    const client = await pool.connect();
    try {
        await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version BIGINT PRIMARY KEY,
        file_name TEXT NOT NULL,
        checksum_sha256 TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      )
    `);
        const appliedRes = await client.query('SELECT version::text AS version, checksum_sha256 FROM schema_migrations');
        const applied = new Map();
        for (const row of appliedRes.rows) {
            applied.set(Number(row.version), String(row.checksum_sha256 || ''));
        }
        let inserted = 0;
        for (const migration of migrations) {
            if (migration.version < fromVersion)
                continue;
            const existing = applied.get(migration.version);
            if (existing) {
                if (existing !== migration.checksum) {
                    throw new Error(`Checksum mismatch for already-registered migration v${migration.version} (${migration.fileName})`);
                }
                continue;
            }
            await client.query('INSERT INTO schema_migrations(version, file_name, checksum_sha256) VALUES ($1, $2, $3)', [migration.version, migration.fileName, migration.checksum]);
            inserted += 1;
            console.log(`[baseline:canonical] registered ${migration.fileName}`);
        }
        console.log(`[baseline:canonical] complete inserted=${inserted} from_version=${fromVersion}`);
    }
    finally {
        client.release();
        await pool.end();
    }
}
main().catch((error) => {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[baseline:canonical] FAIL: ${message}`);
    process.exit(1);
});
//# sourceMappingURL=baselineCanonicalMigrations.js.map