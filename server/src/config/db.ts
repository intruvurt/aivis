// DEPRECATED: Use getPool() from services/postgresql.ts. Kept only for legacy callers.
// All env vars are injected by Railway in production; dotenv/.env never needed here.
import pg from 'pg';

const { Pool } = pg;
const PG_URI = process.env.PG_URI || process.env.DATABASE_URL || '';

// NOTE: This module is DEPRECATED. Use getPool() from services/postgresql.ts instead.
// The pool is lazily created to avoid consuming connections on module import.
let _pool: pg.Pool | null = null;

function getLegacyPool(): pg.Pool {
  if (!_pool) {
    _pool = new Pool({
      connectionString: PG_URI,
      ssl: process.env.PG_SSL === 'true' ? { rejectUnauthorized: false } : false,
      max: 3,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 15_000,
      // NOTE: statement_timeout is intentionally NOT set here. Some managed
      // proxies (PgBouncer, Supavisor, etc.) reject unknown startup parameters
      // and refuse the connection. Apply statement_timeout via SET LOCAL after
      // BEGIN in the migration runner, or via set_config() after checkout for
      // pooled request clients.
    });

    _pool.on('error', (err) => {
      console.error('PostgreSQL legacy pool error (non-fatal)', err.message);
    });
  }
  return _pool;
}

export default getLegacyPool();
