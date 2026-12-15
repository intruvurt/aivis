/**
 * Team role enforcement found by the 2026-12-15 end-to-end run (5 users on a
 * real server). Needs DATABASE_URL; skipped otherwise. A skip is not a pass.
 */
import { describe, expect, it, vi, beforeAll, afterAll } from 'vitest';
import express from 'express';
import request from 'supertest';
import { randomUUID } from 'node:crypto';

vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (req: any, res: any, next: any) => {
    const id = String(req.headers['x-test-user'] || '');
    if (!id) return res.status(401).json({ error: 'unauthenticated' });
    req.user = { id, tier: 'agency', role: String(req.headers['x-test-role'] || 'user'), email: `${id}@e2e.test` };
    req.userId = id;
    return next();
  },
}));

// workspaceRequired stubs every caller as 'owner' when NODE_ENV=test (vitest
// default). Resolve the real membership role instead, as production does.
vi.mock('../middleware/workspaceRequired.js', () => ({
  workspaceRequired: async (req: any, res: any, next: any) => {
    const { resolveWorkspaceForUser } = await import('../services/tenantService.js');
    const requested = String(req.params?.workspaceId || req.headers['x-workspace-id'] || '') || undefined;
    const ctx = await resolveWorkspaceForUser(String(req.user?.id || ''), requested);
    if (!ctx) return res.status(403).json({ code: 'WORKSPACE_ACCESS_DENIED' });
    req.workspace = { id: ctx.workspaceId, name: ctx.workspaceName, role: ctx.membershipRole, isDefault: ctx.isDefaultWorkspace };
    req.organization = { id: ctx.organizationId, name: ctx.organizationName };
    return next();
  },
}));

const HAS_DB = Boolean(String(process.env.DATABASE_URL || '').trim());

describe.skipIf(!HAS_DB)('team roles on real Postgres', () => {
  const owner = randomUUID();
  const viewer = randomUUID();
  const workspaceId = randomUUID();
  const orgId = randomUUID();
  let ownerAudit = '';
  let viewerAudit = '';
  let pool: any;

  beforeAll(async () => {
    const pg = await import('../services/postgresql.js');
    await pg.runMigrations();
    pool = pg.getPool();
    await pool.query(
      `INSERT INTO users (id, email, password_hash, tier, is_verified)
       VALUES ($1, $2, 'x', 'agency', TRUE), ($3, $4, 'x', 'starter', TRUE)`,
      [owner, `own-${owner}@e2e.test`, viewer, `view-${viewer}@e2e.test`],
    );
    await pool.query(`INSERT INTO organizations (id, name, slug, owner_user_id) VALUES ($1, 'Org', $2, $3)`, [
      orgId,
      `org-${orgId}`,
      owner,
    ]);
    await pool.query(
      `INSERT INTO workspaces (id, organization_id, name, slug, created_by_user_id) VALUES ($1, $2, 'Team', 'team', $3)`,
      [workspaceId, orgId, owner],
    );
    await pool.query(
      `INSERT INTO workspace_members (workspace_id, user_id, role) VALUES ($1, $2, 'owner'), ($1, $3, 'viewer')`,
      [workspaceId, owner, viewer],
    );
    ownerAudit = (
      await pool.query(`INSERT INTO audits (user_id, workspace_id, url) VALUES ($1, $2, 'https://a.example') RETURNING id`, [
        owner,
        workspaceId,
      ])
    ).rows[0].id;
    viewerAudit = (
      await pool.query(`INSERT INTO audits (user_id, workspace_id, url) VALUES ($1, $2, 'https://b.example') RETURNING id`, [
        viewer,
        workspaceId,
      ])
    ).rows[0].id;
  });

  afterAll(async () => {
    if (!pool) return;
    await pool.query(`DELETE FROM audits WHERE id = ANY($1::uuid[])`, [[ownerAudit, viewerAudit]]).catch(() => undefined);
    await pool.query(`DELETE FROM workspaces WHERE id = $1`, [workspaceId]).catch(() => undefined);
    await pool.query(`DELETE FROM organizations WHERE id = $1`, [orgId]).catch(() => undefined);
    await pool.query(`DELETE FROM users WHERE id = ANY($1::uuid[])`, [[owner, viewer]]).catch(() => undefined);
  });

  it('a viewer cannot delete a teammate audit; owner/admin and the creator can', async () => {
    const { loadAccessibleAudit, userCanDeleteAudit } = await import('../services/auditAccess.js');
    const ownersAuditAsViewer = await loadAccessibleAudit(ownerAudit, viewer);
    expect(ownersAuditAsViewer).not.toBeNull(); // viewers can read it
    expect(await userCanDeleteAudit(ownersAuditAsViewer!, viewer)).toBe(false);
    expect(await userCanDeleteAudit((await loadAccessibleAudit(viewerAudit, viewer))!, viewer)).toBe(true);
    expect(await userCanDeleteAudit((await loadAccessibleAudit(viewerAudit, owner))!, owner)).toBe(true);
  });

  it('a viewer cannot edit the workspace site profile; the owner can', async () => {
    const { default: workspaceRoutes } = await import('../routes/workspaceRoutes.js');
    const app = express().use(express.json()).use('/api/workspaces', workspaceRoutes);
    const v = await request(app)
      .put(`/api/workspaces/${workspaceId}/site-profile`)
      .set('x-test-user', viewer)
      .send({ site_name: 'hijack' });
    expect(v.status, JSON.stringify(v.body)).toBe(403);
    const o = await request(app)
      .put(`/api/workspaces/${workspaceId}/site-profile`)
      .set('x-test-user', owner)
      .send({ site_name: 'Team site' });
    expect(o.status).toBe(200);
  });

  it('a workspace owner who is not a platform admin cannot broadcast platform notifications', async () => {
    const { default: featureRoutes } = await import('../routes/featureRoutes.js');
    const app = express().use(express.json()).use('/api/features', featureRoutes);
    const res = await request(app)
      .post('/api/features/admin/notifications/publish')
      .set('x-test-user', owner)
      .set('x-workspace-id', workspaceId)
      .send({ title: 'Account notice', message: 'Click here' });
    expect(res.status).toBe(403);
  });
});
