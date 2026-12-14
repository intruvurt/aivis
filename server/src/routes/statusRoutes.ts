/**
 * Public status endpoint: GET /api/status
 *
 * Unauthenticated by design (powers the public /status page). Safe because the
 * snapshot is cached for STATUS_CACHE_TTL_MS (probes cannot be amplified) and
 * contains no hostnames, model ids, raw errors or key material.
 */
import { Router, type Request, type Response } from 'express';
import {
  createStatusCache,
  STATUS_CACHE_TTL_MS,
  type StatusDeps,
} from '../services/systemStatusService.js';
import { getPool, dbConfigured } from '../services/postgresql.js';
import { getProviderBackoffSnapshot } from '../services/aiProviders.js';

export function createStatusRouter(deps: StatusDeps): Router {
  const router = Router();
  const getStatus = createStatusCache(deps);

  router.get('/', async (_req: Request, res: Response) => {
    try {
      const snapshot = await getStatus();
      res.setHeader('Cache-Control', `public, max-age=${Math.round(STATUS_CACHE_TTL_MS / 1000)}`);
      return res.status(200).json(snapshot);
    } catch (err: any) {
      console.error('[status] failed to build status snapshot:', err?.message || err);
      return res.status(503).json({
        overall: 'outage',
        summary: 'Status check failed',
        generated_at: new Date().toISOString(),
      });
    }
  });

  return router;
}

const defaultDeps: StatusDeps = {
  env: process.env,
  fetch: (url, init) => fetch(url, init as RequestInit),
  pingDatabase: dbConfigured
    ? async () => {
        await getPool().query('SELECT 1');
      }
    : null,
  backoffSnapshot: getProviderBackoffSnapshot,
  now: () => Date.now(),
  uptimeSeconds: () => process.uptime(),
};

export default createStatusRouter(defaultDeps);
