import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const assertFeatureMock = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock('../services/entitlements.js', () => ({
  assertAnyFeature: vi.fn(async () => undefined),
  assertFeature: assertFeatureMock,
  assertAuditQuota: vi.fn(async () => undefined),
  consumeAuditUsage: vi.fn(async () => ({ usedAudits: 0, auditLimit: 100 })),
  entitlementErrorResponse: vi.fn(() => null),
  getWorkspaceEntitlements: vi.fn(async () => ({ usedAudits: 0, auditLimit: 100 })),
}));

vi.mock('../middleware/authRequired.js', () => ({
  authRequired: (req: any, _res: any, next: any) => {
    req.user = { id: 'user_1', tier: 'starter' };
    next();
  },
}));

describe('billing entitlement workspace isolation', async () => {
  // vitest.config enables the x-test-tier shortcut globally; this suite tests
  // the real workspace-scoped path, so turn the shortcut off here.
  const previousOverride = process.env.ALLOW_TEST_TIER_OVERRIDE;
  beforeAll(() => {
    process.env.ALLOW_TEST_TIER_OVERRIDE = 'false';
  });
  afterAll(() => {
    process.env.ALLOW_TEST_TIER_OVERRIDE = previousOverride;
  });

  const { authRequired } = await import('../middleware/authRequired.js');
  const { requireBillingFeature } = await import('../middleware/billingEntitlementGate.js');

  function createApp(withWorkspace = false) {
    const app = express();
    app.use(express.json());
    app.get(
      '/probe',
      authRequired,
      (req: any, _res: any, next: any) => {
        if (withWorkspace) {
          req.workspace = { id: 'ws_real' };
        }
        next();
      },
      requireBillingFeature('apiAccess'),
      (_req, res) => res.status(200).json({ ok: true }),
    );
    return app;
  }

  it('rejects header-only workspace injection for entitlement checks', async () => {
    assertFeatureMock.mockClear();
    const app = createApp(false);

    const res = await request(app)
      .get('/probe')
      .set('x-workspace-id', 'ws_forged');

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('AUTH_REQUIRED');
    expect(assertFeatureMock).not.toHaveBeenCalled();
  });

  it('accepts resolved workspace context and evaluates entitlements', async () => {
    assertFeatureMock.mockClear();
    const app = createApp(true);

    const res = await request(app).get('/probe');

    expect(res.status).toBe(200);
    expect(assertFeatureMock).toHaveBeenCalledWith('ws_real', 'apiAccess');
  });
});
