require('dotenv').config();
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

(async () => {
  try {
    // Does citation_tests really have 0 rows? Any statuses at all?
    const ct = await pool.query(
      "SELECT status, COUNT(*)::int AS n FROM citation_tests GROUP BY status ORDER BY n DESC"
    );
    console.log('=== citation_tests by status ===');
    if (ct.rows.length === 0) console.log('(zero rows)');
    for (const r of ct.rows) console.log(r.status, r.n);

    // Are the 63 citation_results orphaned (test_id not in citation_tests)?
    const orphan = await pool.query(
      "SELECT COUNT(DISTINCT cr.citation_test_id)::int AS distinct_test_ids," +
      " COUNT(*) FILTER (WHERE ct.id IS NULL)::int AS orphan_results," +
      " MIN(cr.created_at) AS earliest, MAX(cr.created_at) AS latest" +
      " FROM citation_results cr LEFT JOIN citation_tests ct ON ct.id = cr.citation_test_id"
    );
    console.log('\n=== citation_results -> citation_tests linkage ===');
    console.log(orphan.rows[0]);

    // The audits status typo: who wrote 'complete'?
    const typo = await pool.query(
      "SELECT id, url, status, created_at FROM audits WHERE status = 'complete' ORDER BY created_at DESC"
    );
    console.log('\n=== audits with status=complete (typo) ===');
    for (const r of typo.rows) console.log(r.created_at.toISOString(), r.id, r.url);

    // Is citation testing even being invoked? check newest citation_results timestamps
    const newest = await pool.query(
      "SELECT created_at, platform, mentioned, position FROM citation_results ORDER BY created_at DESC LIMIT 5"
    );
    console.log('\n=== newest citation_results ===');
    for (const r of newest.rows) console.log(r.created_at.toISOString(), r.platform, 'mentioned='+r.mentioned, 'pos='+r.position);
  } catch (e) {
    console.error('QUERY ERROR:', e.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
