import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'net';

const workspaceRequiredMock = vi.hoisted(() =>
  vi.fn((_req: any, res: any) => res.status(403).json({ code: 'WORKSPACE_ACCESS_DENIED' })),
);
vi.mock('../middleware/workspaceRequired.js', () => ({ workspaceRequired: workspaceRequiredMock }));

const { workspaceParamGuard } = await import('../middleware/workspaceParamGuard.js');

async function hit(path: string, method: 'GET' | 'POST' = 'GET') {
  const router = express.Router();
  router.use('/:workspaceId', workspaceParamGuard);
  router.get('/sites', (_req, res) => res.json({ route: 'sites' }));
  router.post('/invites/:token/accept', (_req, res) => res.json({ route: 'accept' }));
  router.get('/:workspaceId/site-profile', (_req, res) => res.json({ route: 'site-profile' }));
  const app = express();
  app.use('/api/workspaces', router);
  const server = app.listen(0);
  try {
    const { port } = server.address() as AddressInfo;
    const r = await fetch(`http://127.0.0.1:${port}${path}`, { method });
    return { status: r.status, body: await r.json() };
  } finally {
    server.close();
  }
}

describe('workspaceParamGuard', () => {
  it('lets /sites reach its own handler instead of treating "sites" as a workspace id', async () => {
    workspaceRequiredMock.mockClear();
    const r = await hit('/api/workspaces/sites');
    expect(r).toEqual({ status: 200, body: { route: 'sites' } });
    expect(workspaceRequiredMock).not.toHaveBeenCalled();
  });

  it('lets invite acceptance through', async () => {
    const r = await hit('/api/workspaces/invites/tok123/accept', 'POST');
    expect(r).toEqual({ status: 200, body: { route: 'accept' } });
  });

  it('still checks membership for a real workspace id', async () => {
    workspaceRequiredMock.mockClear();
    const r = await hit('/api/workspaces/11111111-1111-4111-8111-111111111111/site-profile');
    expect(r.status).toBe(403);
    expect(workspaceRequiredMock).toHaveBeenCalledTimes(1);
  });
});
