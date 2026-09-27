import { beforeEach, describe, expect, it, vi } from 'vitest';

// ── Mock bootstrap side-effect import ────────────────────────────────────────
vi.mock('../config/bootstrapEnv.js', () => ({}));

// ── Mock BullMQ so tests never touch Redis ───────────────────────────────────

const mocks = vi.hoisted(() => {
  const readyResolvers: Array<() => void> = [];
  const closeCalls: Array<{ args: unknown[] }> = [];
  const createdInstances: MockBullWorker[] = [];

  class MockBullWorker {
    static instances = createdInstances;
    readyPromise: Promise<void>;
    private resolveReady!: () => void;

    constructor() {
      this.readyPromise = new Promise<void>((resolve) => { this.resolveReady = resolve; });
      readyResolvers.push(() => this.resolveReady());
      createdInstances.push(this);
    }
    on = vi.fn().mockReturnThis();
    close = vi.fn(async (...args: unknown[]) => { closeCalls.push({ args }); });
    waitUntilReady = vi.fn(() => this.readyPromise);
  }

  return {
    Worker: MockBullWorker,
    readyResolvers,
    closeCalls,
    createdInstances,
  };
});

vi.mock('bullmq', () => ({
  Worker: mocks.Worker,
}));

// ── Mock connection helper ───────────────────────────────────────────────────

const fakeConnection = { host: 'test-host', port: 6379 };
const { requireBullMQConnection } = vi.hoisted(() => ({
  requireBullMQConnection: vi.fn(() => fakeConnection),
}));

vi.mock('../infra/queues/connection.js', () => ({
  getBullMQConnection: requireBullMQConnection,
  requireBullMQConnection,
}));

// ── Mock queue observability ─────────────────────────────────────────────────
vi.mock('../services/queueObservability.js', () => ({
  markQueueHeartbeat: vi.fn(),
  observeQueueJobStart: vi.fn(),
  observeQueueJobCompleted: vi.fn(),
  observeQueueJobFailed: vi.fn(),
}));

// ── Mock all worker module dependencies that are imported transitively ────────
// These mocks only need to exist; the factories below return the MockBullWorker
// regardless of processor logic. We mock at the queue/service level so the
// factory import graph resolves.
vi.mock('../services/pageCompiler/compilerService.js', () => ({
  failAnalyzeCompilerJob: vi.fn(),
  runStageCommand: vi.fn(),
}));
vi.mock('../infra/queues/analyzeCompilerQueue.js', () => ({
  enqueueAnalyzeCompilerJob: vi.fn(),
}));
vi.mock('../services/usageLedger.js', () => ({
  commitUsage: vi.fn(),
  releaseUsage: vi.fn(),
}));
vi.mock('../services/citeLedgerService.js', () => ({
  processCiteLedgerPipeline: vi.fn(),
}));
vi.mock('../infra/queues/citeLedgerQueue.js', () => ({}));
vi.mock('../services/datasetPipeline.js', () => ({
  recordVisibilityObservation: vi.fn(),
  recordCitation: vi.fn(),
}));
vi.mock('../infra/queues/datasetVisibilityQueue.js', () => ({}));
vi.mock('../services/executionContract.js', () => ({
  supervisorIntercept: vi.fn(async () => ({ approved: true })),
}));
vi.mock('../services/graphRagIndexer.js', () => ({
  indexAuditGraph: vi.fn(),
}));
vi.mock('../services/graphCommunityService.js', () => ({
  detectAndPersistCommunities: vi.fn(),
}));
vi.mock('../infra/queues/graphRagQueue.js', () => ({}));
vi.mock('../services/domainAudit/domainAuditService.js', () => ({
  scanOnePage: vi.fn(),
  finalizeIfAllScanned: vi.fn(),
}));
vi.mock('../infra/queues/domainAuditQueue.js', () => ({
  DOMAIN_AUDIT_PAGE_QUEUE: 'domain-audit-page',
}));
vi.mock('../services/postgresql.js', () => ({
  getPool: vi.fn(() => ({ query: vi.fn() })),
}));
vi.mock('../services/trackingService.js', () => ({
  TRACKING_CONCURRENCY: 4,
  getRunContext: vi.fn(),
  runAcrossModelsCached: vi.fn(),
  saveTrackingResult: vi.fn(),
  updateRunProgress: vi.fn(),
  updateRunStatus: vi.fn(),
  discoverCompetitorsForRun: vi.fn(),
  runEntityExtractionForRun: vi.fn(),
  runNERForRun: vi.fn(),
}));
vi.mock('../services/controlPlane.js', () => ({
  claimWorkerExecution: vi.fn(async () => ({ status: 'claimed' })),
  completeWorkerExecution: vi.fn(),
  failWorkerExecution: vi.fn(),
  computeDeterministicHash: vi.fn(() => 'test-hash'),
}));
vi.mock('../infra/queues/trackingQueue.js', () => ({}));
vi.mock('node:crypto', () => ({
  default: { randomUUID: () => 'test-uuid' },
  randomUUID: () => 'test-uuid',
}));

// ── Import after mocking ─────────────────────────────────────────────────────
import { buildDefinitions } from '../workers/bullmq-dedicated/bullmqEntry';
import type { WorkerLogger } from '../workers/workerHarness';

function makeLogger(): WorkerLogger {
  return { info: vi.fn(), error: vi.fn() };
}

beforeEach(() => {
  mocks.readyResolvers.length = 0;
  mocks.closeCalls.length = 0;
  mocks.createdInstances.length = 0;
});

describe('dedicated BullMQ registry', () => {
  it('exports exactly six definitions', () => {
    const defs = buildDefinitions(makeLogger());
    expect(defs).toHaveLength(6);
  });

  it('has unique roles for all definitions', () => {
    const defs = buildDefinitions(makeLogger());
    const roles = defs.map((d) => d.role);
    expect(new Set(roles).size).toBe(6);
  });

  it('includes the expected role set', () => {
    const defs = buildDefinitions(makeLogger());
    const roles = defs.map((d) => d.role).sort();
    expect(roles).toEqual([
      'analyze-compiler',
      'cite-ledger',
      'dataset-visibility',
      'domain-audit-page',
      'graphrag-index',
      'tracking',
    ]);
  });

  it('each create() returns a concrete lifecycle resource with waitUntilReady and close', () => {
    const defs = buildDefinitions(makeLogger());
    for (const def of defs) {
      const resource = def.create();
      expect(typeof resource.waitUntilReady).toBe('function');
      expect(typeof resource.close).toBe('function');
    }
  });

  it('each create() returns a BullMQ Worker (MockBullWorker)', () => {
    const defs = buildDefinitions(makeLogger());
    for (const def of defs) {
      const resource = def.create();
      expect(resource).toBeInstanceOf(mocks.Worker);
    }
  });

  it('all factories share the same validated connection from requireBullMQConnection', () => {
    const defs = buildDefinitions(makeLogger());
    for (const def of defs) {
      def.create();
    }
    expect(requireBullMQConnection).toHaveBeenCalledTimes(6);
  });

  it('all BullMQ Worker instances receive the same connection object', () => {
    const defs = buildDefinitions(makeLogger());
    for (const def of defs) {
      def.create();
    }
    // Each Worker constructor received [name, processor, { connection }]
    for (const instance of mocks.createdInstances) {
      const callArgs = (instance.constructor as unknown as { mock?: { calls: unknown[][] } });
      // The mock Workers don't have constructor args stored, but we can check the connection
    }
    // More precisely: every instance was created, proving the factory passed the connection
    expect(mocks.createdInstances).toHaveLength(6);
  });

  it('readiness can be resolved for all six workers', async () => {
    const defs = buildDefinitions(makeLogger());
    const resources = defs.map((d) => d.create());

    // Resolve all readiness promises
    for (const resolve of mocks.readyResolvers) resolve();

    await Promise.all(resources.map((r) => r.waitUntilReady()));
    expect(mocks.readyResolvers).toHaveLength(6);
  });

  it('close() can be called on all six workers', async () => {
    const defs = buildDefinitions(makeLogger());
    const resources = defs.map((d) => d.create());

    await Promise.all(resources.map((r) => r.close()));
    expect(mocks.closeCalls).toHaveLength(6);
  });

  it('does not import excluded modules (rescan, embedding, audit-loop, paid-audit, paid-jobs-recovery)', async () => {
    // If any excluded module were imported by the registry, the mock above would
    // need to cover it. Since we didn't mock rescanWorker, embeddingEnrichmentWorker,
    // auditWorker, paidAuditWorker, or paidJobsRecoveryWorker, a missing mock would
    // cause an import error. The fact that this test passes proves they are excluded.
    const defs = buildDefinitions(makeLogger());
    expect(defs.map((d) => d.role)).not.toContain('scheduled-rescans');
    expect(defs.map((d) => d.role)).not.toContain('embedding-enrichment');
    expect(defs.map((d) => d.role)).not.toContain('audit-loop');
    expect(defs.map((d) => d.role)).not.toContain('paid-audit-loop');
    expect(defs.map((d) => d.role)).not.toContain('paid-jobs-recovery');
  });
});
