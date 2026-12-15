/**
 * Route-by-route ownership review (PR-P2-12 follow-up, Dec 2026).
 *
 * Production connects as a role that bypasses RLS, so tenant isolation is
 * enforced only by these application checks. Each test mounts the real router
 * with a header-driven stand-in for authRequired and proves that a second
 * tenant gets 404 while the owner still gets data.
 *
 * Needs DATABASE_URL (real Postgres); skipped otherwise. A skip is not a pass.
 */
import { describe, expect, it, vi, beforeAll, afterAll } from 'vitest';
import express from 'express';
import request from 'supertest';
import { randomUUID } from 'node:crypto';

vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (req: any, res: any, next: any) => {
    const id = String(req.headers['x-test-user'] || '');
    if (!id) return res.status(401).json({ error: 'unauthenticated' });
    req.user = { id, tier: 'agency' };
    req.userId = id;
    return next();
  },
}));
vi.mock('../middleware/workspaceRequired.js', () => ({
  workspaceRequired: (_req: any, _res: any, next: any) => next(),
}));

const HAS_DB = Boolean(String(process.env.DATABASE_URL || '').trim());

describe.skipIf(!HAS_DB)('tenant route ownership on real Postgres', () => {
  const owner = randomUUID();
  const outsider = randomUUID();
  const auditId = randomUUID();
  const scanRunId = randomUUID();
  const queryId = randomUUID();
  const traceId = `trace_${randomUUID()}`;
  const ledgerTraceId = `req_${Date.now()}_${randomUUID().slice(0, 8)}`;
  let pool: any;

  beforeAll(async () => {
    const pg = await import('../services/postgresql.js');
    await pg.runMigrations();
    pool = pg.getPool();
    await pool.query(
      `INSERT INTO users (id, email, password_hash, tier, is_verified)
       VALUES ($1, $2, 'x', 'agency', TRUE), ($3, $4, 'x', 'agency', TRUE)`,
      [owner, `owner-${owner}@example.test`, outsider, `outsider-${outsider}@example.test`],
    );
    await pool.query(`INSERT INTO audits (id, user_id, url) VALUES ($1, $2, 'https://example.com')`, [auditId, owner]);
    await pool.query(
      `INSERT INTO brag_trail (audit_run_id, recommendation_id, ground_output) VALUES ($1, 'rec-1', '{"x":1}'::jsonb)`,
      [auditId],
    );
    await pool.query(
      `INSERT INTO scan_runs (id, audit_id, url, domain) VALUES ($1, $2, 'https://example.com', 'example.com')`,
      [scanRunId, auditId],
    );
    await pool.query(`INSERT INTO scan_queries (id, scan_id, query) VALUES ($1, $2, 'best widget')`, [
      queryId,
      scanRunId,
    ]);
    // Make sure execution_traces exists before inserting into it.
    const { listExecutionTraces } = await import('../services/executionContract.js');
    await listExecutionTraces(1, owner);
    await pool.query(
      `INSERT INTO execution_traces (trace_id, user_id, action, source, outcome, supervisor_verdict, approved,
                                     cost_score, trust_score, latency_ms)
       VALUES ($1, $2, 'analyze', 'test', 'ok', 'approve', TRUE, 0, 1, 5)`,
      [traceId, owner],
    );
    const { appendLedgerEvent } = await import('../services/ledgerService.js');
    await appendLedgerEvent({ traceId: ledgerTraceId, eventType: 'audit.started', payload: { url: 'https://private.example' } });
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query(`DELETE FROM audit_ledger_events WHERE trace_id = $1`, [ledgerTraceId]).catch(() => undefined);
    await pool.query(`DELETE FROM execution_traces WHERE trace_id = $1`, [traceId]).catch(() => undefined);
    await pool.query(`DELETE FROM scan_runs WHERE id = $1`, [scanRunId]).catch(() => undefined);
    await pool.query(`DELETE FROM brag_trail WHERE audit_run_id = $1`, [auditId]).catch(() => undefined);
    await pool.query(`DELETE FROM audits WHERE id = $1`, [auditId]).catch(() => undefined);
    await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[owner, outsider]]).catch(() => undefined);
  });

  it('GET /api/brag/:auditId: owner sees the trail, another tenant gets 404', async () => {
    const { default: bragRoutes } = await import('../routes/bragRoutes.js');
    const app = express().use(express.json()).use('/api/brag', bragRoutes);
    const mine = await request(app).get(`/api/brag/${auditId}`).set('x-test-user', owner);
    expect(mine.status).toBe(200);
    expect(mine.body.data.findings.length).toBe(1);
    const theirs = await request(app).get(`/api/brag/${auditId}`).set('x-test-user', outsider);
    expect(theirs.status).toBe(404);
  });

  it('GET /api/traces lists and returns only the caller\'s execution traces', async () => {
    const { default: traceRoutes } = await import('../routes/traceRoutes.js');
    const app = express().use('/api/traces', traceRoutes);
    const ownerList = await request(app).get('/api/traces').set('x-test-user', owner);
    expect(ownerList.body.traces.map((t: any) => t.trace_id)).toContain(traceId);
    const outsiderList = await request(app).get('/api/traces').set('x-test-user', outsider);
    expect(outsiderList.body.traces.map((t: any) => t.trace_id)).not.toContain(traceId);
    expect((await request(app).get(`/api/traces/${traceId}`).set('x-test-user', owner)).status).toBe(200);
    expect((await request(app).get(`/api/traces/${traceId}`).set('x-test-user', outsider)).status).toBe(404);
  });

  it('GET /query/:queryId/insights: another tenant gets 404', async () => {
    const { queryScanRoutes } = await import('../routes/queryScanRoutes.js');
    const app = express().use(express.json()).use('/api', queryScanRoutes);
    const mine = await request(app).get(`/api/query/${queryId}/insights`).set('x-test-user', owner);
    expect(mine.status).toBe(200);
    const theirs = await request(app).get(`/api/query/${queryId}/insights`).set('x-test-user', outsider);
    expect(theirs.status).toBe(404);
  });

  it('public ledger routes do not serve a private audit trace', async () => {
    const { default: publicTrace } = await import('../routes/auditTraceSessionRoutes.js');
    const app = express().use('/api/public', publicTrace);
    for (const suffix of ['events', 'projection', 'verify']) {
      const res = await request(app).get(`/api/public/audit/ledger/${ledgerTraceId}/${suffix}`);
      expect(res.status, suffix).toBe(404);
    }
  });

  it('visibility-intelligence ledger requires access to the scan', async () => {
    const mod = await import('../routes/visibilityIntelligenceRoutes.js');
    const router = mod.default;
    const app = express().use(express.json()).use('/api/visibility-intelligence', router);
    const mine = await request(app)
      .get(`/api/visibility-intelligence/ledger/${auditId}/events`)
      .set('x-test-user', owner);
    expect(mine.status).toBe(200);
    for (const suffix of ['events', 'projection']) {
      const res = await request(app)
        .get(`/api/visibility-intelligence/ledger/${auditId}/${suffix}`)
        .set('x-test-user', outsider);
      expect(res.status, suffix).toBe(404);
    }
  });
});
