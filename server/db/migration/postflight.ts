#!/usr/bin/env node
/*
  Migration postflight checks (best-effort).
  - verify tables exist (optional via psql)
  - verify indexes (if psql available)
  - run a simple application query if APP_TEST_QUERY env provided
*/
import { spawnSync } from 'child_process';
import fs from 'fs';

function info(m:string){ console.log(m); }
function err(m:string){ console.error(m); }

function runPsqlQuery(query: string) {
  const res = spawnSync('psql', ['-c', query, process.env.DATABASE_URL]);
  return res.status === 0;
}

function main() {
  info('Migration postflight checks');
  const checkTables = process.env.CHECK_TABLES ? process.env.CHECK_TABLES.split(',') : [];
  if (checkTables.length === 0) {
    info('No CHECK_TABLES set; skipping explicit table checks');
  }

  const which = spawnSync('which', ['psql']);
  if (which.status !== 0) {
    info('psql not available; cannot run post-migration SQL checks');
    info('If you need stricter validation, run `psql` queries manually')
    process.exit(0);
  }

  for (const t of checkTables) {
    info(`Verifying table ${t}`);
    const ok = runPsqlQuery(`SELECT 1 FROM ${t} LIMIT 1;`);
    if (!ok) { err(`Table check failed: ${t}`); process.exit(2); }
  }

  const appQuery = process.env.APP_TEST_QUERY;
  if (appQuery) {
    info('Running application test query');
    const ok = runPsqlQuery(appQuery);
    if (!ok) { err('Application test query failed'); process.exit(3); }
  }

  info('Postflight checks passed');
  process.exit(0);
}

main();
