import { Router, type Request, type Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { getExecutionTraceById, listExecutionTraces } from '../services/executionContract.js';

const router = Router();

router.use(authRequired);

router.get('/', async (req: Request, res: Response) => {
  const limit = Math.max(1, Math.min(Number(req.query.limit || 100), 200));
  const traces = await listExecutionTraces(limit, String((req as any).user?.id || ''));
  res.json({ success: true, traces, count: traces.length });
});

router.get('/:id', async (req: Request, res: Response) => {
  const traceId = String(req.params.id || '').trim();
  if (!traceId) {
    res.status(400).json({ success: false, error: 'trace id required' });
    return;
  }

  const trace = await getExecutionTraceById(traceId, String((req as any).user?.id || ''));
  if (!trace) {
    res.status(404).json({ success: false, error: 'trace not found' });
    return;
  }

  res.json({ success: true, trace });
});

export default router;
