/**
 * llmTrackerRoutes.ts
 *
 * GET /api/llm-tracker?url=<url>
 *
 * Returns LlmTrackerSurface (Live LLM Tracker table) derived strictly from
 * citation_results + visibility_events. Auth required. Server-side only.
 */

import { Router } from 'express';
import type { Request, Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { buildLlmTrackerSurface } from '../services/llmTrackerBuilder.js';
import { isSafeExternalUrl } from '../middleware/securityMiddleware.js';

const router = Router();

router.use(authRequired);

router.get('/', async (req: Request, res: Response) => {
  try {
    const user = (req as any).user;

    const rawUrl = req.query['url'];
    if (!rawUrl || typeof rawUrl !== 'string') {
      return res.status(400).json({ error: 'url query parameter required' });
    }

    const url = rawUrl.trim().slice(0, 2048);
    if (!isSafeExternalUrl(url)) {
      return res.status(400).json({ error: 'Invalid or unsafe URL' });
    }

    const surface = await buildLlmTrackerSurface(user.id, url);
    return res.json(surface);
  } catch (err) {
    console.error('[llm-tracker] build error:', err);
    return res.status(500).json({ error: 'Failed to build LLM tracker surface' });
  }
});

export default router;
