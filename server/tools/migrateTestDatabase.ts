/**
 * Bring DATABASE_URL to the current schema once, before the DB-backed test
 * suites run. Without this, every test file calls runMigrations() in parallel
 * on a brand-new database and the first boot's bootstrap races the suites.
 * Used by `ci:local` (test-server-db). Refuses to run with NODE_ENV=production.
 */
import { runMigrations, getPool } from '../src/services/postgresql.js';

if (process.env.NODE_ENV === 'production') {
  console.error('[migrateTestDatabase] refusing to run with NODE_ENV=production');
  process.exit(1);
}
if (!String(process.env.DATABASE_URL || '').trim()) {
  console.error('[migrateTestDatabase] DATABASE_URL is not set');
  process.exit(1);
}

try {
  await runMigrations();
  await getPool().end().catch(() => undefined);
  console.log('[migrateTestDatabase] schema ready');
  process.exit(0);
} catch (err) {
  console.error('[migrateTestDatabase] failed:', (err as Error).message);
  process.exit(1);
}
