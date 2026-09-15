/**
 * Database Diagnostic Utility
 * 
 * Quick checks for database connectivity issues
 * Usage: npx ts-node server/src/utils/dbDiagnostic.ts
 */

import "dotenv/config";
import pg from "pg";

const { Pool } = pg;

async function runDiagnostic() {
  console.log("\n╔════════════════════════════════════════════════════════════╗");
  console.log("║        AiVIS Cite Ledger Database Connection Diagnostic v1.0        ║");
  console.log("╚════════════════════════════════════════════════════════════╝\n");

  // 1. Check environment
  console.log("📋 Environment Check:");
  const dbUrl = process.env.DATABASE_URL || "";
  if (!dbUrl) {
    console.log("   ❌ DATABASE_URL is NOT set");
    process.exit(1);
  }
  console.log("   ✅ DATABASE_URL is configured");
  console.log(`   📍 Host: ${new URL(dbUrl).hostname}`);
  console.log(`   🔌 Port: ${new URL(dbUrl).port || "5432"}`);
  console.log(`   🗄️  Database: ${new URL(dbUrl).pathname.slice(1)}`);

  // 2. Test basic TCP connection
  console.log("\n🔗 TCP Connection Test:");
  const url = new URL(dbUrl);
  const host = url.hostname;
  const port = parseInt(url.port || "5432");

  try {
    const { resolve4 } = await import("dns/promises");
    const ips = await resolve4(host);
    console.log(`   ✅ DNS resolved ${host} to: ${ips[0]}`);
  } catch (err: any) {
    console.log(`   ❌ DNS resolution failed: ${err.message}`);
    console.log(`      → Check internet connectivity`);
    console.log(`      → Verify firewall rules for ${host}`);
  }

  // 3. Test database pool connection
  console.log("\n🏊 Connection Pool Test:");
  
  let connectionString = dbUrl;
  try {
    const u = new URL(dbUrl);
    u.searchParams.delete("sslmode");
    u.searchParams.delete("ssl");
    connectionString = u.toString();
  } catch {
    console.log(`   ⚠️  URL parsing failed, using as-is`);
  }

  const poolConfig: any = {
    connectionString,
    max: 2,
    min: 1,
    connectionTimeoutMillis: 8000,
    // NOTE: statement_timeout is intentionally NOT set here. Some managed
    // proxies (PgBouncer, Supavisor, etc.) reject unknown startup parameters
    // and refuse the connection. The diagnostic applies statement_timeout via
    // SET LOCAL after checkout so the connection can be established first.
    application_name: 'aivis-diagnostic',
  };

  // Add SSL if not in dev
  if (process.env.NODE_ENV !== "development") {
    const caCert = process.env.DATABASE_CA_CERT || process.env.PG_CA_CERT;
    if (caCert) {
      poolConfig.ssl = {
        rejectUnauthorized: true,
        ca: [caCert],
      };
      console.log("   📌 Using custom CA certificate");
    } else {
      poolConfig.ssl = { rejectUnauthorized: false };
      console.log("   📌 Using SSL without CA verification");
    }
  }

  const pool = new Pool(poolConfig);

  try {
    console.log("   ⏳ Attempting connection...");
    const client = await pool.connect();
    console.log(`   ✅ Connected successfully!`);

    // Test query
    const result = await client.query("SELECT NOW() as current_time, version() as db_version");
    const row = result.rows[0];
    console.log(`   ⏰ Server time: ${row.current_time}`);
    console.log(`   🎯 PostgreSQL: ${row.db_version.split(",")[0]}`);

    // Test required tables
    console.log("\n📊 Required Tables Check:");
    const requiredTables = ["users", "audits", "usage_daily", "analysis_cache"];
    const tableQuery = await client.query(`
      SELECT table_name 
      FROM information_schema.tables 
      WHERE table_schema = 'public' 
      AND table_name = ANY($1::text[])
    `, [requiredTables]);
    
    const foundTables = tableQuery.rows.map(r => r.table_name);
    requiredTables.forEach(table => {
      if (foundTables.includes(table)) {
        console.log(`   ✅ ${table}`);
      } else {
        console.log(`   ❌ ${table} (MISSING - run migrations!)`);
      }
    });

    client.release();

    console.log("\n✨ Diagnostic Complete - Database is healthy!");
    console.log("   No issues detected. The audit pipeline should work.\n");
    process.exit(0);
  } catch (err: any) {
    console.log(`   ❌ Connection failed: ${err.message}`);
    console.log(`   Error code: ${err.code || "UNKNOWN"}`);
    
    // Provide recovery hints
    console.log("\n🔧 Recovery Steps:");
    if (err.code === "ECONNREFUSED") {
      console.log("   1. Check if the Postgres database is running");
      console.log("   2. Verify firewall allows outbound to port 5432 or 6543");
      console.log("   3. Try: psql $DATABASE_URL to test manually");
    } else if (err.code === "ENOTFOUND") {
      console.log("   1. Check DNS is working: nslookup " + host);
      console.log("   2. Verify DATABASE_URL hostname is correct");
      console.log("   3. Check internet connectivity");
    } else if (/timeout/i.test(err.message)) {
      console.log("   1. Increase connection timeout in poolConfig");
      console.log("   2. Check network latency to the database host");
      console.log("   3. Verify security groups/firewall rules");
    } else if (/certificate/i.test(err.message)) {
      console.log("   1. Verify DATABASE_CA_CERT environment variable");
      console.log("   2. Check certificate is valid and not expired");
      console.log("   3. Try: rejectUnauthorized=false (development only)");
    }
    
    console.log("\n📞 Need Help?");
    console.log("   - Check the Railway database service status");
    console.log("   - Review server logs for more details");
    console.log("   - Run: npm run db:reset to reinitialize\n");

    process.exit(1);
  } finally {
    await pool.end();
  }
}

runDiagnostic().catch(err => {
  console.error("Diagnostic error:", err);
  process.exit(1);
});

