#!/usr/bin/env node
/*
  Migration preflight checks (best-effort).
  - DATABASE_URL reachable (TCP)
  - backups exist at server/db/backup/files
  - optional: psql available to query migration version

  Run with: `node server/db/migration/preflight.ts` or `npx ts-node ...`
*/
import { spawnSync } from 'child_process';
import fs from 'fs';
import net from 'net';
import { URL } from 'url';

function info(msg: string) { console.log(msg); }
function err(msg: string) { console.error(msg); }

function checkTcp(host: string, port: number, timeout = 3000): Promise<boolean> {
  return new Promise((resolve) => {
    const s = net.createConnection({ host, port, timeout }, () => { s.end(); resolve(true); });
    s.on('error', () => resolve(false));
    s.on('timeout', () => { s.destroy(); resolve(false); });
  });
}

async function main() {
  info('Migration preflight checks');
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    err('DATABASE_URL not set');
    process.exit(2);
  }

  let host=''; let port=5432;
  try {
    const u = new URL(dbUrl);
    host = u.hostname;
    port = parseInt(u.port || '5432', 10);
  } catch (e) {
    err('Failed to parse DATABASE_URL');
    process.exit(3);
  }

  info(`Checking TCP to ${host}:${port}`);
  const ok = await checkTcp(host, port);
  if (!ok) { err('Database TCP check failed'); process.exit(4); }
  info('Database TCP: OK');

  const backupsDir = 'server/db/backup/files';
  if (!fs.existsSync(backupsDir)) { err(`Backups dir missing: ${backupsDir}`); process.exit(5); }
  const files = fs.readdirSync(backupsDir).filter(f=>f.endsWith('.dump'));
  if (files.length === 0) { err('No backup files found in backup directory'); process.exit(6); }
  info(`Found ${files.length} backup(s). Latest: ${files[files.length-1]}`);

  // Optional: if psql available, show latest migration version from schema_migrations
  const which = spawnSync('which', ['psql']);
  if (which.status === 0) {
    info('psql available: attempting to read migration version (best-effort)');
    const res = spawnSync('psql', ['-c', "SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1;", process.env.DATABASE_URL]);
    if (res.status === 0) {
      console.log(String(res.stdout));
    } else {
      console.log('psql query skipped or failed (ok)');
    }
  } else {
    info('psql not available in PATH; skipping migration table check');
  }

  info('Preflight checks passed');
  process.exit(0);
}

main().catch(e=>{ console.error(e); process.exit(10); });
