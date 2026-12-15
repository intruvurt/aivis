import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

/**
 * Regression guard for "table only exists on a fresh database".
 *
 * The first-time schema block in postgresql.ts runs only on an empty database.
 * Production logs "Database already initialized" and skips it, so a table that
 * is created ONLY there never reaches prod (Competitors page 500s, Dec 2026:
 * competitor_change_events / competitor_alert_rules, then 19 more).
 *
 * Every table created in the bootstrap block must also be created somewhere
 * that runs on existing databases (an incremental patch, an ensure*Tables
 * helper, a service bootstrap), unless it is in LEGACY_IN_PROD: tables that
 * predate the prod database and were confirmed present in its catalog on
 * 15 Dec 2026.
 */
const LEGACY_IN_PROD = new Set([
  'admin_runtime_settings', 'api_keys', 'api_page_validations', 'api_usage_daily', 'assistant_usage',
  'audit_fixpacks', 'authority_check_cache', 'brag_trail', 'bulk_fix_jobs', 'citation_competitor_share',
  'citation_cooccurrences', 'citation_drop_alerts', 'citation_evidences', 'citation_mention_trends',
  'citation_niche_rankings', 'citation_prompt_ledger', 'citation_results', 'citation_tests',
  'competitor_tracking', 'credit_usage_ledger', 'dataset_audit_proofs', 'deploy_hook_endpoints',
  'deploy_verification_jobs', 'fixpack_assets', 'fixpacks', 'industry_benchmarks', 'license_activations',
  'license_verifications', 'licenses', 'mcp_export_tokens', 'mention_kpi_snapshots', 'ner_run_entities',
  'newsletter_dispatches', 'newsletter_editions', 'notification_reads', 'notifications',
  'payment_state_mutations', 'query_pack_executions', 'query_packs', 'rate_limit_events',
  'report_delivery_targets', 'scan_pack_credits', 'scan_pack_transactions',
  'scheduled_platform_notifications', 'scheduled_rescans', 'security_audit_log', 'seo_crawl_pages',
  'seo_crawls', 'serp_snapshots', 'tier_credit_bonus_grants', 'tool_usage_monthly', 'trial_email_log',
  'user_branding', 'user_consents', 'user_milestones', 'user_notification_preferences',
  'verification_runs', 'webhooks', 'widget_embed_tokens',
]);

const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, '..');
const pgFile = path.join(srcRoot, 'services', 'postgresql.ts');
const CREATE_TABLE = /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+(?:public\.)?"?([a-zA-Z0-9_]+)"?\s*\(/gi;

function tablesIn(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of text.matchAll(CREATE_TABLE)) out.add(m[1].toLowerCase());
  return out;
}

function walk(dir: string, files: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (!['tests', '__tests__', 'node_modules'].includes(e.name)) walk(p, files);
    } else if (/\.(ts|js|sql)$/.test(e.name) && !/\.test\./.test(e.name)) {
      files.push(p);
    }
  }
  return files;
}

describe('bootstrap-only tables', () => {
  const source = fs.readFileSync(pgFile, 'utf8');
  const start = source.indexOf('Running database migrations (non-transactional)');
  const end = source.indexOf("applyStatementsUntilStable(client, _ddl, 'Bootstrap')");

  it('finds the first-time schema block', () => {
    expect(start).toBeGreaterThan(0);
    expect(end).toBeGreaterThan(start);
  });

  it('creates every bootstrap table on existing databases too', () => {
    const bootstrap = tablesIn(source.slice(start, end));
    const elsewhere = tablesIn(source.slice(0, start) + source.slice(end));
    for (const file of walk(srcRoot)) {
      if (file === pgFile) continue;
      for (const t of tablesIn(fs.readFileSync(file, 'utf8'))) elsewhere.add(t);
    }
    const missing = [...bootstrap].filter((t) => !elsewhere.has(t) && !LEGACY_IN_PROD.has(t)).sort();
    expect(missing).toEqual([]);
  });

  it('covers the 21 tables that were missing from prod', () => {
    const afterBootstrap = source.slice(0, start);
    for (const t of [
      'competitor_change_events', 'competitor_alert_rules', 'email_deliveries', 'fix_learning_ledger',
      'fix_job_locks', 'quota_events', 'citation_verification_results', 'domain_audit_runs',
      'domain_audit_pages', 'solana_payments', 'visibility_simulations', 'dataset_visibility_links',
      'ecommerce_connections', 'ecommerce_products', 'ecommerce_product_optimizations',
      'ecommerce_publish_events', 'agent_registrations', 'agent_tokens', 'agent_identities', 'set_events',
      'agent_budget_limits',
    ]) {
      expect(tablesIn(afterBootstrap).has(t), t).toBe(true);
    }
  });
});
