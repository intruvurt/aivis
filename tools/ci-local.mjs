#!/usr/bin/env node
/**
 * Local CI runner: runs the same checks as .github/workflows/ci.yml on this
 * machine, for when GitHub Actions is unavailable.
 *
 * Usage:
 *   npm run ci:local                 # run every check, print a summary
 *   npm run ci:local -- --install    # run a root `npm ci` (workspaces) first
 *   npm run ci:local -- --bail       # stop at the first failing check
 *   npm run ci:local -- --only lint,typecheck
 *   npm run ci:local -- --skip test-server,build
 *   npm run ci:local -- --list       # list check names and exit
 *   TEST_DATABASE_URL=postgres://… npm run ci:local -- --only test-server-db
 *
 * test-server-db reruns the server suite with DATABASE_URL pointed at a
 * disposable Postgres (pgvector optional), so the DB-gated integration tests
 * (tenant isolation, ledger triggers, paid jobs, public links…) actually run.
 * Without TEST_DATABASE_URL it is reported as SKIPPED, never as PASS.
 *
 * Each check has a timeout; a check that exceeds it is killed and marked
 * TIMEOUT. Exit code is 0 only when every selected check passed.
 *
 * Not mirrored: the diff-based telemetry-contract and content-doc-qa jobs,
 * production-verification (needs DATABASE_URL, main-only) and the
 * continue-on-error npm audit job.
 */
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIN = 60_000;

// The repo is an npm workspace (client, server, shared, workers/*) with a
// single root package-lock.json; server/ has no lockfile of its own, so
// `npm --prefix server ci` cannot work. Install from the root instead.
// CYPRESS_INSTALL_BINARY=0 skips the ~500 MB Cypress download, which no
// check here needs.
const INSTALL = [
  { name: 'install', cmd: 'npm ci --no-audit --fund false', timeout: 20 * MIN, env: { CYPRESS_INSTALL_BINARY: '0' } },
];

// Order: build shared types first, then cheap static checks, then tests and
// the full build.
const CHECKS = [
  // shared/dist is needed by deps-integrity, typecheck and the server tests.
  { name: 'build-shared', cmd: 'npm --prefix shared run build', timeout: 10 * MIN },
  { name: 'schema-integrity', cmd: 'node ./tools/validate-schema-integrity.mjs', timeout: 5 * MIN },
  { name: 'evidence-invariants', cmd: 'node ./tools/validate-evidence-invariants.mjs', timeout: 5 * MIN },
  { name: 'generated-routes', cmd: 'node ./tools/validate-generated-routes.mjs', timeout: 5 * MIN },
  { name: 'secret-scan', cmd: 'node tools/secret-scan.mjs --all --strict-allowlist', timeout: 10 * MIN },
  { name: 'route-exposure-audit', cmd: 'npm --prefix client run audit:routes', timeout: 5 * MIN },
  { name: 'route-manifest-audit', cmd: 'npm --prefix client run analyze:routes', timeout: 5 * MIN },
  { name: 'deps-integrity', cmd: 'npm run deps:integrity', timeout: 5 * MIN },
  { name: 'deps-peer-audit', cmd: 'npm run deps:peer-audit', timeout: 5 * MIN },
  { name: 'scoring-authority', cmd: 'npm --prefix server run check:scoring-authority', timeout: 5 * MIN },
  { name: 'migration-dry-run', cmd: 'npm --prefix server run db:migrate:canonical:dry', timeout: 10 * MIN, env: { CANONICAL_MIGRATION_OFFLINE: 'true' } },
  { name: 'format', cmd: 'npm run quality:format:check', timeout: 15 * MIN },
  { name: 'lint', cmd: 'npm run quality:lint:errors', timeout: 20 * MIN },
  { name: 'no-placeholders', cmd: 'npm run lint:no-placeholders', timeout: 5 * MIN },
  { name: 'typecheck', cmd: 'npm run quality:typecheck', timeout: 20 * MIN },
  { name: 'test-client', cmd: 'npm --prefix client test -- --run', timeout: 20 * MIN },
  { name: 'test-server', cmd: 'npm --prefix server test', timeout: 20 * MIN },
  // REDIS_URL is cleared: the DB suites mock queues, and a live Redis URL makes
  // ioredis-mocked modules fail with "Redis is not a constructor".
  {
    name: 'test-server-db',
    // Migrate once first so parallel test files do not race the first boot.
    cmd: 'npm --prefix server run db:migrate:test && npm --prefix server test',
    timeout: 30 * MIN,
    requiresEnv: 'TEST_DATABASE_URL',
    env: () => ({ DATABASE_URL: process.env.TEST_DATABASE_URL, REDIS_URL: '' }),
  },
  { name: 'build-client', cmd: 'npm --prefix client run build', timeout: 30 * MIN, env: { VITE_API_URL: 'https://api.aivis.biz' } },
  { name: 'build-server', cmd: 'npm --prefix server run build:server', timeout: 30 * MIN },
  // Loads compiled adapters from server/dist, so it must follow build-server.
  { name: 'retrieval-contract', cmd: 'npm --prefix server run --if-present retrieval:contract', timeout: 10 * MIN },
];

function parseArgs(argv) {
  const opts = { install: false, bail: false, list: false, only: null, skip: new Set() };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const val = () => (a.includes('=') ? a.split('=')[1] : argv[++i]) ?? '';
    if (a === '--install') opts.install = true;
    else if (a === '--bail') opts.bail = true;
    else if (a === '--list') opts.list = true;
    else if (a.startsWith('--only')) opts.only = new Set(val().split(',').filter(Boolean));
    else if (a.startsWith('--skip')) val().split(',').filter(Boolean).forEach((s) => opts.skip.add(s));
    else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return opts;
}

function killTree(child) {
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' });
  } else {
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {
      child.kill('SIGKILL');
    }
  }
}

function run(step) {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(step.cmd, {
      cwd: ROOT,
      shell: true,
      stdio: 'inherit',
      detached: process.platform !== 'win32',
      env: { ...process.env, CI: 'true', ...(step.env ?? {}) },
    });
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      console.error(`\n[ci-local] ${step.name} exceeded ${step.timeout / MIN} min, killing it`);
      killTree(child);
    }, step.timeout);
    child.on('exit', (code) => {
      clearTimeout(timer);
      const secs = Math.round((Date.now() - started) / 1000);
      resolve({ name: step.name, status: timedOut ? 'TIMEOUT' : code === 0 ? 'PASS' : 'FAIL', secs });
    });
  });
}

const opts = parseArgs(process.argv.slice(2));
const known = new Set(CHECKS.map((c) => c.name));
for (const n of [...(opts.only ?? []), ...opts.skip]) {
  if (!known.has(n)) {
    console.error(`Unknown check: ${n}. Use --list to see names.`);
    process.exit(2);
  }
}
if (opts.list) {
  CHECKS.forEach((c) => console.log(c.name));
  process.exit(0);
}

const steps = [
  ...(opts.install ? INSTALL : []),
  ...CHECKS.filter((c) => (!opts.only || opts.only.has(c.name)) && !opts.skip.has(c.name)),
];

const results = [];
for (const step of steps) {
  if (step.requiresEnv && !String(process.env[step.requiresEnv] || '').trim()) {
    console.log(`\n[ci-local] SKIPPED ${step.name}: set ${step.requiresEnv} to run it`);
    results.push({ name: step.name, status: 'SKIPPED', secs: 0 });
    continue;
  }
  console.log(`\n[ci-local] ▶ ${step.name}: ${step.cmd}`);
  const r = await run({ ...step, env: typeof step.env === 'function' ? step.env() : step.env });
  results.push(r);
  console.log(`[ci-local] ${r.status} ${step.name} (${r.secs}s)`);
  if (r.status !== 'PASS' && (opts.bail || step.name === 'install')) break;
}

console.log('\n[ci-local] Summary');
for (const r of results) console.log(`  ${r.status.padEnd(7)} ${r.name} (${r.secs}s)`);
const notRun = steps.length - results.length;
if (notRun) console.log(`  (${notRun} not run)`);
const skipped = results.filter((r) => r.status === 'SKIPPED');
const ok = results.length === steps.length && results.every((r) => r.status === 'PASS' || r.status === 'SKIPPED');
const skipNote = skipped.length ? ` ${skipped.length} skipped (not run, not passed): ${skipped.map((r) => r.name).join(', ')}.` : '';
console.log(ok ? `\n[ci-local] All run checks passed.${skipNote}` : `\n[ci-local] Some checks did not pass.${skipNote}`);
process.exit(ok ? 0 : 1);
