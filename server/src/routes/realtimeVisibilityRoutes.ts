import { Router, Request, Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { tieredRateLimit } from '../middleware/tieredRateLimiter.js';
import {
  getRealtimeVisibilityRun,
  getVisibilityHistory,
  startRealtimeVisibilityRun,
  isRealtimeEngineAvailable,
} from '../services/realtimeVisibilityEngine.js';

const router = Router();

router.post('/start', authRequired, tieredRateLimit('api_default'), async (req: Request, res: Response) => {
  try {
    if (!isRealtimeEngineAvailable()) {
      return res.status(503).json({ success: false, error: 'Realtime visibility engine is unavailable (Redis not configured)' });
    }
    const domain = String(req.body?.domain || '').trim();
    const brand = String(req.body?.brand || '').trim();
    if (!domain) return res.status(400).json({ success: false, error: 'domain is required' });

    const run = await startRealtimeVisibilityRun({ domain, brand });
    return res.json({ success: true, runId: run.runId, cached: run.cached });
  } catch (err: any) {
    return res.status(400).json({ success: false, error: err?.message || 'Unable to start visibility run' });
  }
});

// CORS preflight
router.options('/stream/:runId', (req: Request, res: Response) => {
  res.setHeader('Access-Control-Allow-Origin', String(req.headers.origin || '*'));
  res.setHeader('Access-Control-Allow-Credentials', 'true');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Access-Control-Max-Age', '3600');
  res.setHeader('Vary', 'Origin');
  res.status(204).end();
});

router.get('/stream/:runId', authRequired, tieredRateLimit('api_default'), async (req: Request, res: Response) => {
  const runId = String(req.params.runId || '').trim();
  if (!runId) {
    res.setHeader('Access-Control-Allow-Origin', String(req.headers.origin || '*'));
    return res.status(400).json({ success: false, error: 'runId is required' });
  }

  // Set up SSE headers and send response
  const origin = String(req.headers.origin || '*');
  const headers = {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-store, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no', /* CRITICAL: Disables Cloudflare buffering */
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '3600',
    'Vary': 'Origin',
  };

  res.writeHead(200, headers);

  const send = async () => {
    const state = await getRealtimeVisibilityRun(runId);
    if (!state) {
      res.write(`data: ${JSON.stringify({ status: 'missing', runId })}\n\n`);
      clearInterval(tick);
      res.end();
      return;
    }

    res.write(`data: ${JSON.stringify(state)}\n\n`);
    if (state.status === 'completed' || state.status === 'failed') {
      clearInterval(tick);
      res.end();
    }
  };

  const tick = setInterval(send, 1000);
  void send();

  req.on('close', () => {
    clearInterval(tick);
  });
});

router.get('/history', authRequired, tieredRateLimit('api_default'), async (req: Request, res: Response) => {
  try {
    const domain = String(req.query.domain || '').trim();
    if (!domain) return res.status(400).json({ success: false, error: 'domain is required' });
    const limit = Number(req.query.limit || 20);
    const rows = await getVisibilityHistory(domain, limit);
    return res.json({ success: true, domain, history: rows });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: err?.message || 'Failed to fetch visibility history' });
  }
});

export default router;
