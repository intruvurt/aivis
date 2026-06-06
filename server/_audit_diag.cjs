require('dotenv').config();
const { Pool } = require('pg');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });

(async () => {
  try {
    const recent = await pool.query(
      "SELECT created_at, status FROM audits ORDER BY created_at DESC LIMIT 20"
    );
    console.log('=== 20 most recent audits ===');
    for (const r of recent.rows) console.log(r.created_at.toISOString(), r.status);

    const byStatus = await pool.query(
      "SELECT status, COUNT(*)::int AS n FROM audits GROUP BY status ORDER BY n DESC"
    );
    console.log('\n=== count by status ===');
    for (const r of byStatus.rows) console.log(r.status, r.n);

    const last24 = await pool.query(
      "SELECT COUNT(*)::int AS n FROM audits WHERE created_at > NOW() - INTERVAL '24 hours'"
    );
    console.log('\n=== audits in last 24h ===', last24.rows[0].n);

    const total = await pool.query("SELECT COUNT(*)::int AS n FROM audits");
    console.log('=== total audits ===', total.rows[0].n);

    const empty = await pool.query(
      "SELECT COUNT(*)::int AS completed_total," +
      " COUNT(*) FILTER (WHERE result IS NULL)::int AS result_null," +
      " COUNT(*) FILTER (WHERE result IS NOT NULL AND result::text IN ('{}','null','[]'))::int AS result_empty," +
      " COUNT(*) FILTER (WHERE visibility_score IS NULL)::int AS score_null" +
      " FROM audits WHERE status = 'completed'"
    );
    console.log('\n=== completed-audit integrity ===');
    console.log(empty.rows[0]);

    // Also check citation_results volume (the evidence layer the user worries about)
    const cite = await pool.query(
      "SELECT COUNT(*)::int AS results, COUNT(*) FILTER (WHERE mentioned)::int AS mentioned," +
      " (SELECT COUNT(*)::int FROM citation_tests) AS tests," +
      " (SELECT COUNT(*)::int FROM citation_tests WHERE status='completed') AS tests_completed" +
      " FROM citation_results"
    );
    console.log('\n=== citation evidence volume ===');
    console.log(cite.rows[0]);
  } catch (e) {
    console.error('QUERY ERROR:', e.message);
    process.exitCode = 1;
  } finally {
    await pool.end();
  }
})();
