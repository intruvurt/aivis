import { Router, type Request, type Response } from 'express';
import { PublicMetricsService } from '../services/publicMetricsService.js';
import { addClient } from '../services/sseHub.js';

const router = Router();

// Public snapshot (no auth)
router.get('/agent-status', async (req: Request, res: Response) => {
    try {
        const snapshot = await PublicMetricsService.getSnapshot();
        // Enforce privacy: do not include any sensitive fields (already omitted)
        res.set('Cache-Control', 'public, s-maxage=5, stale-while-revalidate=10');
        return res.json({ ok: true, snapshot });
    } catch (err: any) {
        console.error('[PublicMetrics] GET /agent-status failed:', err?.message || err);
        return res.status(500).json({ ok: false, error: 'Failed to load metrics' });
    }
});

// SSE stream for live deltas (global public stream)
router.get('/agent-stream', (req: Request, res: Response) => {
    // SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // Use a shared public client id (anonymous) so multiple visitors join same channel
    const anonId = `public-anon`;
    const remove = addClient(anonId, res);

    // Send initial connect message
    res.write(`data: ${JSON.stringify({ type: 'CONNECTED', ts: new Date().toISOString() })}\n\n`);

    req.on('close', () => remove());
});

export default router;
