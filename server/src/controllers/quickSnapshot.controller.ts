import type { Request, Response } from 'express';
import { sanitizeInput } from '../utils/sanitize.js';
import { runQuickSnapshot } from '../services/quickSnapshot/quickSnapshot.service.js';

export async function quickSnapshotHandler(req: Request, res: Response) {
    const rawUrl = sanitizeInput(String(req.body?.url || ''));
    if (!rawUrl) return res.status(400).json({ error: 'url is required' });

    try {
        const userId = (req as any).user?.id || null;
        const result = await runQuickSnapshot({ url: rawUrl, userId });
        return res.json(result);
    } catch (err: any) {
        const message = err instanceof Error ? err.message : 'Quick snapshot failed';
        if (message === 'unsafe_url') return res.status(400).json({ error: 'unsafe_url' });
        console.error('[quickSnapshot.controller] error', message);
        return res.status(500).json({ error: message });
    }
}

export default {};
