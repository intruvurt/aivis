import { describe, expect, it, vi } from 'vitest';

// Route modules pull in the database pool and auth middleware at import time.
vi.mock('../services/postgresql.js', () => ({ getPool: vi.fn(), tenantQuery: vi.fn() }));

/**
 * A static path registered after a param path at the same depth is never
 * reached (Express matches in order). Found 16 Dec 2026:
 * GET /api/orgs/benchmarks hit /:orgId and 500'd, and
 * GET /api/public/audit/session/latest/replay hit /:id/replay and 500'd.
 */
function routeOrder(router: any): string[] {
  return (router.stack || [])
    .filter((layer: any) => layer.route?.methods?.get)
    .map((layer: any) => String(layer.route.path));
}

describe('static GET routes are registered before param routes that would capture them', () => {
  it('orgRoutes: /benchmarks before /:orgId', async () => {
    const { default: router } = await import('../routes/orgRoutes.js');
    const order = routeOrder(router);
    expect(order.indexOf('/benchmarks')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('/benchmarks')).toBeLessThan(order.indexOf('/:orgId'));
    expect(order.indexOf('/benchmarks/compare')).toBeLessThan(order.indexOf('/:orgId'));
  });

  it('auditTraceSessionRoutes: /:id/replay hands "latest" on to its own handler', async () => {
    const { default: router } = await import('../routes/auditTraceSessionRoutes.js');
    const layer = (router as any).stack.find(
      (l: any) => l.route?.path === '/audit/session/:id/replay'
    );
    expect(layer).toBeTruthy();
    const handler = layer.route.stack[layer.route.stack.length - 1].handle;
    const next = vi.fn();
    const res = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await handler({ params: { id: 'latest' }, query: {} }, res, next);
    expect(next).toHaveBeenCalledOnce();
    expect(res.status).not.toHaveBeenCalled();

    const next2 = vi.fn();
    const res2 = { status: vi.fn().mockReturnThis(), json: vi.fn() };
    await handler({ params: { id: 'not-a-uuid' }, query: {} }, res2, next2);
    expect(next2).not.toHaveBeenCalled();
    expect(res2.status).toHaveBeenCalledWith(404);
  });
});
