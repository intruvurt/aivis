require('dotenv').config();
const { Pool } = require('pg');

(async () => {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
  });

  const client = await pool.connect();
  try {
    const disabled = await client.query(`
      SELECT count(*)::int AS c
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind = 'r'
        AND c.relname NOT IN ('schema_migrations','spatial_ref_sys')
        AND c.relrowsecurity = false
    `);

    const noPolicy = await client.query(`
      SELECT count(*)::int AS c
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind = 'r'
        AND c.relname NOT IN ('schema_migrations','spatial_ref_sys')
        AND c.relrowsecurity = true
        AND NOT EXISTS (
          SELECT 1
          FROM pg_policies p
          WHERE p.schemaname = n.nspname
            AND p.tablename = c.relname
        )
    `);

    console.log(`RLS_DISABLED_IN_PUBLIC_COUNT=${disabled.rows[0].c}`);
    console.log(`RLS_ENABLED_NO_POLICY_COUNT=${noPolicy.rows[0].c}`);
  } finally {
    client.release();
    await pool.end();
  }
})().catch((err) => {
  console.error(err && err.message ? err.message : String(err));
  process.exit(1);
});
