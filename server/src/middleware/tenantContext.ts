/**
 * Tenant Context Middleware
 *
 * Resolves RuntimeContext from the authenticated request.
 * MUST be placed AFTER authRequired in any middleware chain.
 *
 * Sets:
 *   req.tenantId   , isolation root (workspaceId ?? userId)
 *   req.runtimeCtx , full RuntimeContext for downstream services
 *
 * Also bootstraps the tenant_usage_events table on first process call.
 */

import type { Request, Response, NextFunction } from 'express';
import { buildRuntimeContext, ensureTenantUsageTable } from '../services/tenantContext.js';
import { setTenantStore } from '../services/requestContext.js';
import type { CanonicalTier } from '../../../shared/types.js';

// Bootstrap usage table once per process lifetime
let _bootstrapped = false;

function maybeBootstrap(): void {
  if (_bootstrapped) return;
  _bootstrapped = true;
  void ensureTenantUsageTable().catch((err: unknown) => {
    console.warn('[TenantCtx] usage table bootstrap failed (non-fatal):', (err as Error).message);
  });
}

/**
 * Synchronous middleware , does not require await.
 * RuntimeContext construction is pure computation (no I/O).
 */
export function resolveTenantContext(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  maybeBootstrap();

  const userId = req.userId;
  if (!userId) {
    res.status(401).json({ ok: false, error: 'Authentication required before tenant context' });
    return;
  }

  const workspaceId = req.workspace?.id ?? null;
  const tier = (req.tier ?? 'observer') as CanonicalTier;
  const ctx = buildRuntimeContext({ userId, tier, workspaceId });

  req.tenantId = ctx.tenantId;
  req.runtimeCtx = ctx;

  // Publish into the request-scoped store so withTenantConnection() can apply the
  // workspace as a transaction-local GUC for RLS enforcement.
  setTenantStore(workspaceId, userId);

  next();
}
