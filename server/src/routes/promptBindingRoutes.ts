import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { authRequired } from '../middleware/authRequired.js';
import { listScanPrompts, bindPromptForOwner, listOwnerScans } from '../services/promptBinding.js';
import { PromptAttributionError } from '../services/promptAttributionProducer.js';

const router = Router();

const bindSchema = z.object({ brandId: z.string().min(1).max(253) });

router.get('/scans', authRequired, async (req: Request, res: Response) => {
  try {
    const userId = String((req as any).user?.id || '');
    const scans = await listOwnerScans(userId);
    res.json({ success: true, scans });
  } catch (err) {
    console.error('[promptBinding] scans error:', (err as Error)?.message);
    res.status(500).json({ success: false, error: 'Internal server error.' });
  }
});

router.get('/scans/:scanId/prompts', authRequired, async (req: Request, res: Response) => {
  try {
    const userId = String((req as any).user?.id || '');
    const rows = await listScanPrompts(userId, String(req.params.scanId));
    res.json({ success: true, prompts: rows });
  } catch (err) {
    console.error('[promptBinding] list error:', (err as Error)?.message);
    res.status(500).json({ success: false, error: 'Internal server error.' });
  }
});

router.post('/prompts/:scanQueryId/bind', authRequired, async (req: Request, res: Response) => {
  const parsed = bindSchema.safeParse(req.body || {});
  if (!parsed.success) return void res.status(400).json({ success: false, error: 'Brand is required.' });
  try {
    const userId = String((req as any).user?.id || '');
    await bindPromptForOwner(userId, String(req.params.scanQueryId), parsed.data.brandId);
    res.json({ success: true });
  } catch (err) {
    if (err instanceof PromptAttributionError) {
      const notFound = /not available/.test(err.message);
      return void res.status(notFound ? 404 : 409).json({ success: false, error: err.message });
    }
    console.error('[promptBinding] bind error:', (err as Error)?.message);
    res.status(500).json({ success: false, error: 'Internal server error.' });
  }
});

export default router;
