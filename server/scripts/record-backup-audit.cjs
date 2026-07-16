#!/usr/bin/env node
// record-backup-audit.cjs
// Usage: node record-backup-audit.cjs <backup_type> <storage_location> <checksum> <size_bytes> <status>

const { Client } = require("pg");

async function main() {
  const [, , backup_type, storage_location, checksum, size_bytes, status] =
    process.argv;
  if (!backup_type || !storage_location || !checksum) {
    console.error(
      "Usage: node record-backup-audit.cjs <backup_type> <storage_location> <checksum> <size_bytes> <status>",
    );
    process.exit(2);
  }

  const connection = process.env.DATABASE_URL;
  if (!connection) {
    console.error("DATABASE_URL required for recording audit log");
    process.exit(3);
  }

  const client = new Client({ connectionString: connection });
  try {
    await client.connect();
    const q = `INSERT INTO backup_audit_log (backup_type, storage_location, checksum, size_bytes, status) VALUES ($1, $2, $3, $4, $5)`;
    await client.query(q, [
      backup_type,
      storage_location,
      checksum,
      size_bytes || null,
      status || "created",
    ]);
    console.log("Recorded backup audit log");
    await client.end();
    process.exit(0);
  } catch (e) {
    console.error("Failed to record backup audit log:", e.message || e);
    try {
      await client.end();
    } catch (err) {}
    process.exit(4);
  }
}

main();
