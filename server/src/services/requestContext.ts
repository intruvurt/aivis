/**
 * Request-scoped tenant context (for Row-Level Security enforcement).
 *
 * Holds the resolved workspace/user for the duration of a request using
 * AsyncLocalStorage, so DB helpers can apply `SET LOCAL app.current_workspace_id`
 * without threading the workspace id through every call site.
 *
 * Flow:
 *   1. `bindTenantRls` middleware runs FIRST and wraps the rest of the request in
 *      an ALS store (mutable, initially empty).
 *   2. After auth/tenant resolution, `setTenantStore()` writes the workspace/user.
 *   3. `withTenantConnection()` (postgresql.ts) reads the workspace and sets the
 *      transaction-local GUC the RLS policies key off.
 *
 * SAFE BY DEFAULT: if no workspace is bound (background jobs, unauthenticated
 * requests, superuser ops), the GUC is left unset and the defensive RLS policy is
 * permissive — so this changes nothing until enforcement is deliberately enabled
 * (restricted DB role + adopting withTenantConnection on tenant-scoped paths).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import type { Request, Response, NextFunction } from 'express';

export interface TenantStore {
  workspaceId: string | null;
  userId: string | null;
}

export const tenantStorage = new AsyncLocalStorage<TenantStore>();

/** Express middleware: open an ALS store for the request. Mount EARLY (pre-routes). */
export function bindTenantRls(_req: Request, _res: Response, next: NextFunction): void {
  tenantStorage.run({ workspaceId: null, userId: null }, () => next());
}

/** Populate the active request's tenant store (call after auth/tenant resolution). */
export function setTenantStore(workspaceId: string | null | undefined, userId: string | null | undefined): void {
  const store = tenantStorage.getStore();
  if (store) {
    store.workspaceId = workspaceId ?? null;
    store.userId = userId ?? null;
  }
}

/** Current request's workspace id, or null outside a bound request. */
export function getTenantWorkspaceId(): string | null {
  return tenantStorage.getStore()?.workspaceId ?? null;
}

/** Run `fn` with an explicit tenant context (e.g. background jobs acting for a workspace). */
export function runWithTenantContext<T>(ctx: TenantStore, fn: () => T): T {
  return tenantStorage.run({ ...ctx }, fn);
}
