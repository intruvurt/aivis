import 'dotenv/config';

import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runMigrations, getPool } from '../src/services/postgresql.js';
import { enqueueAuditJob, getAuditJob } from '../src/infra/queues/auditQueue.js';
import { startAuditWorkerLoop } from '../src/workers/auditWorker.js';
import { normalizeTrackedUrl } from '../src/utils/normalizeUrl.js';
import { runScan } from '../src/services/scanOrchestrator.js';
import type { ScanEvent } from '../../shared/types.js';

const REQUIRED_ENV_VARS_FULL = [
  'DATABASE_URL',
  'REDIS_URL',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'EXA_API_KEY',
] as const;

type HarnessMode = 'full' | 'read-only';

const requiredLowercaseEvents = ['cite:add', 'score:update', 'issue:add', 'fix:add'];
const phaseRecords: Array<{ phase: string; status: 'PASS' | 'FAIL'; detail?: string }> = [];

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..', '..');

function fail(message: string): never {
  throw new Error(`[runtime-harness] ${message}`);
}

function assertOrThrow(condition: unknown, message: string): asserts condition {
  if (!condition) {
    fail(message);
  }
}

function emitPhase(phase: string, status: 'PASS' | 'FAIL', detail?: string): void {
  const record = { phase, status, ...(detail ? { detail } : {}) };
  phaseRecords.push(record);
  process.stdout.write(`HARNESS_PHASE ${JSON.stringify(record)}\n`);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

function getRequiredEnv(name: (typeof REQUIRED_ENV_VARS_FULL)[number]): string {
  const value = String(process.env[name] || '').trim();
  if (!value) {
    fail(`missing required env var ${name}`);
  }
  return value;
}

function getHarnessMode(): HarnessMode {
  const modeArg = process.argv.find((entry) => entry.startsWith('--mode='));
  const fromArg = modeArg ? modeArg.split('=')[1] : '';
  const rawMode = String(fromArg || process.env.HARNESS_MODE || 'full').trim().toLowerCase();
  if (rawMode === 'full' || rawMode === 'read-only') {
    return rawMode;
  }
  fail(`invalid harness mode "${rawMode}"; expected "full" or "read-only"`);
}

async function seedHarnessIdentity(targetTier: string): Promise<{ userId: string; workspaceId: string }> {
  const pool = getPool();
  const harnessEmail = String(process.env.HARNESS_USER_EMAIL || 'runtime-harness@aivis.local').trim().toLowerCase();
  const harnessPasswordHash = String(process.env.HARNESS_PASSWORD_HASH || 'runtime-harness-non-login').trim();
  const orgSlug = `harness-${harnessEmail.replace(/[^a-z0-9]+/g, '-')}`.slice(0, 60);

  const userRes = await pool.query<{ id: string }>(
    `INSERT INTO users (email, password_hash, tier, is_verified)
     VALUES ($1, $2, $3, TRUE)
     ON CONFLICT (email)
     DO UPDATE SET
       password_hash = EXCLUDED.password_hash,
       tier = EXCLUDED.tier,
       is_verified = TRUE,
       updated_at = NOW()
     RETURNING id`,
    [harnessEmail, harnessPasswordHash, targetTier],
  );
  const userId = String(userRes.rows[0]?.id || '');
  assertOrThrow(userId, 'failed to seed harness user');

  const orgRes = await pool.query<{ id: string }>(
    `INSERT INTO organizations (name, slug, owner_user_id, is_personal)
     VALUES ($1, $2, $3, TRUE)
     ON CONFLICT (slug)
     DO UPDATE SET
       owner_user_id = EXCLUDED.owner_user_id,
       updated_at = NOW()
     RETURNING id`,
    ['Runtime Harness Org', orgSlug, userId],
  );
  const organizationId = String(orgRes.rows[0]?.id || '');
  assertOrThrow(organizationId, 'failed to seed harness organization');

  const workspaceRes = await pool.query<{ id: string }>(
    `INSERT INTO workspaces (organization_id, name, slug, created_by_user_id, is_default)
     VALUES ($1, 'Runtime Harness Workspace', 'default', $2, TRUE)
     ON CONFLICT (organization_id, slug)
     DO UPDATE SET
       updated_at = NOW(),
       name = EXCLUDED.name
     RETURNING id`,
    [organizationId, userId],
  );
  const workspaceId = String(workspaceRes.rows[0]?.id || '');
  assertOrThrow(workspaceId, 'failed to seed harness workspace');

  await pool.query(
    `INSERT INTO workspace_members (workspace_id, user_id, role)
     VALUES ($1, $2, 'owner')
     ON CONFLICT (workspace_id, user_id)
     DO UPDATE SET role = EXCLUDED.role`,
    [workspaceId, userId],
  );

  return { userId, workspaceId };
}

async function waitForAuditJobCompletion(jobId: string, timeoutMs: number): Promise<NonNullable<Awaited<ReturnType<typeof getAuditJob>>>> {
  const startedAt = Date.now();
  while (Date.now() - startedAt < timeoutMs) {
    const job = await getAuditJob(jobId);
    if (job && (job.state === 'completed' || job.state === 'failed')) {
      return job;
    }
    await sleep(1500);
  }
  fail(`audit queue job ${jobId} did not complete within ${timeoutMs}ms`);
}

async function assertScoreLineage(auditId: string): Promise<void> {
  const pool = getPool();
  const requiredLayers = ['crawl', 'semantic', 'authority', 'citation', 'trust', 'final'];
  for (const layer of requiredLayers) {
    const { rows } = await pool.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count
       FROM audit_score_citation_refs
       WHERE audit_id = $1
         AND layer = $2
         AND cite_ledger_id IS NOT NULL
         AND evidence_hash IS NOT NULL`,
      [auditId, layer],
    );
    const count = Number(rows[0]?.count || '0');
    assertOrThrow(count > 0, `score lineage missing for layer ${layer} on audit ${auditId}`);
  }
}

async function assertLedgerImmutability(auditId: string): Promise<void> {
  const pool = getPool();
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id FROM cite_ledger WHERE audit_run_id = $1 ORDER BY sequence ASC LIMIT 1`,
    [auditId],
  );

  if (rows.length === 0) {
    fail(`no cite_ledger entries were persisted for audit ${auditId}`);
  }

  const ledgerId = String(rows[0].id);
  let updateBlocked = false;
  try {
    await pool.query(`UPDATE cite_ledger SET sequence = sequence WHERE id = $1`, [ledgerId]);
  } catch {
    updateBlocked = true;
  }
  assertOrThrow(updateBlocked, 'cite_ledger UPDATE was not blocked by immutability trigger');

  let deleteBlocked = false;
  try {
    await pool.query(`DELETE FROM cite_ledger WHERE id = $1`, [ledgerId]);
  } catch {
    deleteBlocked = true;
  }
  assertOrThrow(deleteBlocked, 'cite_ledger DELETE was not blocked by immutability trigger');
}

async function assertNoFallbackOrSimulated(auditId: string): Promise<void> {
  const pool = getPool();
  const auditRow = await pool.query<{ result: Record<string, unknown> | null }>(
    `SELECT result FROM audits WHERE id = $1 LIMIT 1`,
    [auditId],
  );
  const resultPayload = (auditRow.rows[0]?.result || {}) as Record<string, unknown>;
  assertOrThrow(resultPayload.cached !== true, `audit ${auditId} used cached fallback path`);
  assertOrThrow(!resultPayload.fallback_mode, `audit ${auditId} used fallback mode ${String(resultPayload.fallback_mode)}`);

  const evidenceRows = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
       FROM audit_evidence_entries
      WHERE audit_id = $1
        AND source_type = 'simulated'`,
    [auditId],
  );
  const simulatedCount = Number(evidenceRows.rows[0]?.count || '0');
  assertOrThrow(simulatedCount === 0, `audit ${auditId} contains simulated evidence entries`);
}

async function assertGraphAndRegistryContracts(auditId: string): Promise<void> {
  const pool = getPool();

  const linkRes = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
       FROM cite_ledger_entity_links
      WHERE audit_run_id = $1`,
    [auditId],
  );
  const linkCount = Number(linkRes.rows[0]?.count || '0');
  assertOrThrow(linkCount > 0, `audit ${auditId} has no cite-to-entity links`);

  const registryRes = await pool.query<{ count: string }>(
    `SELECT COUNT(*)::text AS count
       FROM visibility_registry vr
       INNER JOIN scan_runs sr ON sr.id = vr.scan_id
      WHERE sr.audit_id = $1`,
    [auditId],
  );
  const registryCount = Number(registryRes.rows[0]?.count || '0');
  assertOrThrow(registryCount > 0, `audit ${auditId} has no visibility_registry derivation row`);
}

function assertStreamContracts(events: ScanEvent[]): void {
  const hasCiteAdd = events.some((event) => event.type === 'cite:add');
  const hasScoreUpdate = events.some((event) => event.type === 'score:update');
  const hasProgress = events.some((event) => event.type === 'scan:progress');

  assertOrThrow(hasCiteAdd, 'stream contract violation: cite:add event missing');
  assertOrThrow(hasScoreUpdate, 'stream contract violation: score:update event missing');
  assertOrThrow(hasProgress, 'stream contract violation: scan:progress event missing');

  for (const event of events) {
    if (event.type === 'score:update') {
      assertOrThrow(Array.isArray(event.citeRefs) && event.citeRefs.length > 0, 'score:update missing citeRefs');
      assertOrThrow(Array.isArray(event.refs.crawl) && event.refs.crawl.length > 0, 'score:update missing crawl refs');
      assertOrThrow(Array.isArray(event.refs.semantic) && event.refs.semantic.length > 0, 'score:update missing semantic refs');
      assertOrThrow(Array.isArray(event.refs.authority) && event.refs.authority.length > 0, 'score:update missing authority refs');
    }
    if (event.type === 'cite:add') {
      const sourceType = String((event.cite as { source_type?: unknown }).source_type || '').toLowerCase();
      assertOrThrow(sourceType !== 'simulated', 'stream contract violation: simulated cite source emitted');
    }
  }
}

async function assertReadOnlySchemaContracts(): Promise<void> {
  const serverOrchestratorPath = path.join(repoRoot, 'server', 'src', 'services', 'scanOrchestrator.ts');
  const clientContextPath = path.join(repoRoot, 'client', 'src', 'context', 'ScanContext.tsx');
  const clientStreamHookPath = path.join(repoRoot, 'client', 'src', 'hooks', 'useCiteLedgerStream.ts');

  const [orchestratorSource, contextSource, hookSource] = await Promise.all([
    readFile(serverOrchestratorPath, 'utf8'),
    readFile(clientContextPath, 'utf8'),
    readFile(clientStreamHookPath, 'utf8'),
  ]);

  for (const eventType of requiredLowercaseEvents) {
    assertOrThrow(
      orchestratorSource.includes(`type: '${eventType}'`) || orchestratorSource.includes(`type: "${eventType}"`),
      `read-only stream contract violation: server emitter missing ${eventType}`,
    );
    assertOrThrow(
      contextSource.includes(`'${eventType}'`) || contextSource.includes(`"${eventType}"`),
      `read-only stream contract violation: ScanContext missing ${eventType}`,
    );
  }

  assertOrThrow(
    hookSource.includes('/api/analyze/timeline/') && hookSource.includes('/stream'),
    'read-only stream contract violation: useCiteLedgerStream does not target timeline SSE endpoint',
  );

  assertOrThrow(
    hookSource.includes('score:update') && hookSource.includes('citeRefs') && hookSource.includes('refs'),
    'read-only stream contract violation: useCiteLedgerStream missing score lineage guards',
  );
}

async function runReadOnlyHarness(): Promise<void> {
  emitPhase('readonly:init', 'PASS', 'started read-only verification mode');
  console.log('[runtime-harness] read-only mode: validating stream and contract schema...');
  await assertReadOnlySchemaContracts();
  emitPhase('readonly:static-contracts', 'PASS', 'stream and schema contracts present in source');

  const runLiveScan = String(process.env.HARNESS_READONLY_LIVE_SCAN || '0').trim() === '1';
  if (runLiveScan) {
    const targetUrl = String(process.env.HARNESS_TARGET_URL || 'https://example.com').trim();
    console.log('[runtime-harness] read-only mode: optional live stream contract run enabled...');
    const streamEvents: ScanEvent[] = [];
    await runScan(targetUrl, (event) => {
      streamEvents.push(event);
    }, { scanId: `runtime_harness_readonly_stream_${randomUUID()}` });
    assertStreamContracts(streamEvents);
    emitPhase('readonly:live-stream', 'PASS', `validated ${streamEvents.length} stream events`);
  }

  emitPhase('readonly:complete', 'PASS', 'read-only verification completed');
  console.log('[runtime-harness] PASS — read-only stream/contract checks validated');
}

async function runFullHarness(): Promise<void> {
  emitPhase('full:init', 'PASS', 'started full runtime verification mode');
  for (const envName of REQUIRED_ENV_VARS_FULL) {
    getRequiredEnv(envName);
  }
  emitPhase('full:env', 'PASS', 'required environment variables detected');

  const targetUrl = String(process.env.HARNESS_TARGET_URL || 'https://example.com').trim();
  const targetTier = String(process.env.HARNESS_TIER || 'signal').trim().toLowerCase();
  const timeoutMs = Math.max(60_000, Number(process.env.HARNESS_TIMEOUT_MS || 240_000));

  console.log('[runtime-harness] running migrations...');
  await runMigrations();
  emitPhase('full:migrations', 'PASS', 'migrations executed');

  console.log('[runtime-harness] seeding harness user/workspace...');
  const { userId, workspaceId } = await seedHarnessIdentity(targetTier);
  emitPhase('full:identity', 'PASS', 'harness identity seeded');

  console.log('[runtime-harness] starting in-process audit worker loop...');
  startAuditWorkerLoop();
  emitPhase('full:worker', 'PASS', 'worker loop started');

  console.log('[runtime-harness] enqueueing audit queue job...');
  const jobId = await enqueueAuditJob({
    url: targetUrl,
    userId,
    workspaceId,
    priority: 'high',
    tier: targetTier,
    pagesPerScan: 6,
    traceId: `runtime_harness_${randomUUID()}`,
    idempotencyKey: `runtime-harness:${userId}:${normalizeTrackedUrl(targetUrl)}`,
    quotaSource: 'internal-system',
    quotaVerifiedAt: new Date().toISOString(),
  });

  const completedJob = await waitForAuditJobCompletion(jobId, timeoutMs);
  assertOrThrow(completedJob.state === 'completed', `queue job failed: ${completedJob.error || 'unknown error'}`);
  emitPhase('full:queue-job', 'PASS', `queue job ${jobId} completed`);

  const pool = getPool();
  const normalizedUrl = normalizeTrackedUrl(targetUrl);
  const auditRow = await pool.query<{ id: string }>(
    `SELECT id
       FROM audits
      WHERE user_id = $1
        AND workspace_id = $2
        AND normalized_url = $3
      ORDER BY created_at DESC
      LIMIT 1`,
    [userId, workspaceId, normalizedUrl],
  );

  const auditId = String(auditRow.rows[0]?.id || '');
  assertOrThrow(auditId, 'completed queue job did not persist an audit row');
  emitPhase('full:audit-persist', 'PASS', `audit row ${auditId} persisted`);

  console.log(`[runtime-harness] validating persisted contracts for audit ${auditId}...`);
  await assertNoFallbackOrSimulated(auditId);
  emitPhase('full:no-fallback', 'PASS', 'no fallback/simulated output detected');
  await assertScoreLineage(auditId);
  emitPhase('full:score-lineage', 'PASS', 'score lineage refs validated');
  await assertLedgerImmutability(auditId);
  emitPhase('full:ledger-immutability', 'PASS', 'ledger immutability enforced');
  await assertGraphAndRegistryContracts(auditId);
  emitPhase('full:graph-registry', 'PASS', 'graph and registry contracts validated');

  console.log('[runtime-harness] validating streaming event schema with live runScan...');
  const streamEvents: ScanEvent[] = [];
  await runScan(targetUrl, (event) => {
    streamEvents.push(event);
  }, { scanId: `runtime_harness_stream_${randomUUID()}` });
  assertStreamContracts(streamEvents);
  emitPhase('full:stream-contracts', 'PASS', `validated ${streamEvents.length} stream events`);

  emitPhase('full:complete', 'PASS', 'full runtime verification completed');
  console.log('[runtime-harness] PASS — runtime contracts validated end-to-end');
}

async function main(): Promise<void> {
  const mode = getHarnessMode();
  if (mode === 'read-only') {
    await runReadOnlyHarness();
    return;
  }
  await runFullHarness();
}

main()
  .then(() => {
    if (phaseRecords.length === 0) {
      process.stderr.write('HARNESS_FAIL {"reason":"missing_phase_output"}\n');
      process.exit(1);
      return;
    }
    process.stdout.write(`HARNESS_SUMMARY ${JSON.stringify({ status: 'PASS', phaseCount: phaseRecords.length })}\n`);
    process.exit(0);
  })
  .catch((err) => {
    const detail = err instanceof Error ? err.message : String(err);
    emitPhase('harness:error', 'FAIL', detail);
    process.stderr.write(`HARNESS_SUMMARY ${JSON.stringify({ status: 'FAIL', phaseCount: phaseRecords.length, error: detail })}\n`);
    console.error('[runtime-harness] FAIL:', err instanceof Error ? err.message : err);
    process.exit(1);
  });
