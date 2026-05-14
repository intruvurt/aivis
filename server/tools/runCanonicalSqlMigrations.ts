import 'dotenv/config';

import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PoolClient } from 'pg';
import { getPool } from '../src/services/postgresql.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const migrationsDir = path.resolve(__dirname, '..', 'src', 'migrations');

type MigrationFile = {
  version: number;
  fileName: string;
  absolutePath: string;
};

async function ensureMigrationTable(client: PoolClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version BIGINT PRIMARY KEY,
      file_name TEXT NOT NULL,
      checksum_sha256 TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
}

function parseMigrationFileName(name: string): number | null {
  if (/\.retired\.sql$/i.test(name)) return null;
  const match = name.match(/^(\d+)_.*\.sql$/i);
  if (!match) return null;
  return Number(match[1]);
}

function sha256(input: string): string {
  return createHash('sha256').update(input, 'utf8').digest('hex');
}

async function loadMigrations(): Promise<MigrationFile[]> {
  const entries = await readdir(migrationsDir, { withFileTypes: true });
  const migrations: MigrationFile[] = [];

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const version = parseMigrationFileName(entry.name);
    if (version === null) continue;
    migrations.push({
      version,
      fileName: entry.name,
      absolutePath: path.join(migrationsDir, entry.name),
    });
  }

  migrations.sort((a, b) => a.version - b.version);
  return migrations;
}

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  const pool = getPool();
  const client = await pool.connect();

  try {
    await ensureMigrationTable(client);

    const appliedRes = await client.query<{ version: string; checksum_sha256: string }>(
      'SELECT version::text AS version, checksum_sha256 FROM schema_migrations',
    );
    const appliedMap = new Map<number, string>();
    for (const row of appliedRes.rows) {
      appliedMap.set(Number(row.version), String(row.checksum_sha256 || ''));
    }

    const migrations = await loadMigrations();
    let appliedCount = 0;

    for (const migration of migrations) {
      const sql = await readFile(migration.absolutePath, 'utf8');
      const checksum = sha256(sql);
      const existingChecksum = appliedMap.get(migration.version);

      if (existingChecksum) {
        if (existingChecksum !== checksum) {
          throw new Error(
            `Checksum mismatch for migration ${migration.fileName} (version ${migration.version}). ` +
            'Refusing to continue to protect canonical DB history.',
          );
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
        await client.query(
          'INSERT INTO schema_migrations(version, file_name, checksum_sha256) VALUES ($1, $2, $3)',
          [migration.version, migration.fileName, checksum],
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => undefined);
        throw error;
      }

      appliedCount += 1;
    }

    console.log(
      `[db:migrate:canonical] ${dryRun ? 'planned' : 'applied'} ${appliedCount} migration(s); ` +
      `${migrations.length - appliedCount} already present.`,
    );
  } finally {
    client.release();
  }
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[db:migrate:canonical] FAIL: ${message}`);
  process.exit(1);
});
