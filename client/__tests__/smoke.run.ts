#!/usr/bin/env tsx
/**
 * AiVIS Cite Ledger E2E Smoke Runner
 * Orchestrates all Railway-backed smoke test suites.
 *
 * Usage:
 *   npx tsx smoke.run.ts                    # all suites
 *   npx tsx smoke.run.ts --suite scans      # one suite
 *   npx tsx smoke.run.ts --suite api,mcp    # multiple
 *
 * Exit codes:
 *   0 = all passed
 *   1 = one or more failed
 *   2 = environment misconfigured
 */

import { runScanSmoke } from './scan.smoke.js';
import { runExportSmoke } from './export.smoke.js';
import { runAPISmoke, runMCPSmoke } from './api-mcp.smoke.js';
import { runStripeSmoke } from './stripe.smoke.js';

// ─── Env Validation ───────────────────────────────────────────────────────────

function validateEnv(): void {
  const required = [
    'AIVIS_API_URL',
    'AIVIS_TEST_EMAIL',
    'AIVIS_TEST_PASSWORD',
    'AIVIS_TEST_API_KEY',
  ];
  const missing = required.filter((k) => !process.env[k]);

  if (missing.length > 0) {
    console.error('\n❌ Missing required environment variables:');
    for (const k of missing) console.error(`   ${k}`);
    console.error('\nSet these in .env.smoke or Railway test environment\n');
    process.exit(2);
  }

  const url = process.env.AIVIS_API_URL!;
  if (!url.startsWith('https://') && !url.startsWith('http://localhost')) {
    console.error(`\n❌ AIVIS_API_URL must be https://, got: ${url}`);
    process.exit(2);
  }

  // Refuse to run Stripe smoke against live keys
  const stripeKey = process.env.STRIPE_TEST_SECRET;
  if (stripeKey && stripeKey.startsWith('sk_live_')) {
    console.error(
      '\n❌ STRIPE_TEST_SECRET is a live key, smoke tests refuse to run against production Stripe'
    );
    process.exit(2);
  }
}

// ─── Suite Registry ───────────────────────────────────────────────────────────

const SUITES: Record<string, () => Promise<void>> = {
  scans: runScanSmoke,
  exports: runExportSmoke,
  api: runAPISmoke,
  mcp: runMCPSmoke,
  stripe: runStripeSmoke,
};

// ─── CLI Args ─────────────────────────────────────────────────────────────────

function getSelectedSuites(): string[] {
  const suiteArg = process.argv.find((a) => a.startsWith('--suite='));
  if (suiteArg) {
    return suiteArg
      .replace('--suite=', '')
      .split(',')
      .map((s) => s.trim());
  }
  const idx = process.argv.indexOf('--suite');
  if (idx !== -1 && process.argv[idx + 1]) {
    return process.argv[idx + 1].split(',').map((s) => s.trim());
  }
  return Object.keys(SUITES); // all
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  validateEnv();

  const selected = getSelectedSuites();
  const unknown = selected.filter((s) => !SUITES[s]);
  if (unknown.length > 0) {
    console.error(`\n❌ Unknown suites: ${unknown.join(', ')}`);
    console.error(`   Available: ${Object.keys(SUITES).join(', ')}`);
    process.exit(2);
  }

  console.log('\n══════════════════════════════════════════════════════════');
  console.log('  AiVIS Cite Ledger E2E Smoke Tests, Railway-Backed');
  console.log(`  Target: ${process.env.AIVIS_API_URL}`);
  console.log(`  Suites: ${selected.join(', ')}`);
  console.log(`  Time:   ${new Date().toISOString()}`);
  console.log('══════════════════════════════════════════════════════════\n');

  const totalPassed = 0;
  let totalFailed = 0;
  const results: Record<string, 'passed' | 'failed' | 'error'> = {};

  for (const suiteName of selected) {
    try {
      await SUITES[suiteName]();
      results[suiteName] = 'passed';
    } catch (err) {
      console.error(`\n  💥 Suite '${suiteName}' threw unexpectedly:`, err);
      results[suiteName] = 'error';
      totalFailed++;
    }
  }

  // ── Final Summary
  console.log('\n══════════════════════════════════════════════════════════');
  console.log('  Final Smoke Report');
  console.log('══════════════════════════════════════════════════════════');

  for (const [suite, result] of Object.entries(results)) {
    const icon = result === 'passed' ? '✅' : result === 'failed' ? '❌' : '💥';
    console.log(`  ${icon}  ${suite}`);
  }

  console.log('──────────────────────────────────────────────────────────');
  const allPassed = Object.values(results).every((r) => r === 'passed');
  console.log(
    allPassed
      ? '  ✅ ALL SUITES PASSED, production-safe to deploy'
      : '  ❌ FAILURES DETECTED, do not deploy until resolved'
  );
  console.log('══════════════════════════════════════════════════════════\n');

  process.exit(allPassed ? 0 : 1);
}

main().catch((err) => {
  console.error('Fatal smoke runner error:', err);
  process.exit(1);
});
