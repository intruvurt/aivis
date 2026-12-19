import type { Request, Response, NextFunction } from 'express';
import { workspaceRequired } from './workspaceRequired.js';

/**
 * Path segments under /api/workspaces that are routes of their own, not a
 * workspace id. `router.use('/:workspaceId', ...)` also matches them (Express
 * fills workspaceId with "sites" or "invites"), so without this list every
 * request to /api/workspaces/sites and /api/workspaces/invites/:token/accept
 * was answered 403 "No accessible workspace" before it reached its handler.
 */
export const NON_WORKSPACE_SEGMENTS = new Set(['sites', 'invites']);

/** Runs workspaceRequired for /:workspaceId routes only. */
export function workspaceParamGuard(req: Request, res: Response, next: NextFunction) {
  const segment = String((req.params as any)?.workspaceId || '').trim().toLowerCase();
  if (NON_WORKSPACE_SEGMENTS.has(segment)) return next();
  return workspaceRequired(req, res, next);
}
