import { Router } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { meetsMinimumTier } from '@aivis/shared-types/server';
import type { CanonicalTier, LegacyTier } from '@aivis/shared-types';
import {
  connectStore,
  ingestCatalog,
  listProducts,
  createOptimization,
  publishOptimization,
} from '../services/ecommerceService.js';

const router = Router();
router.use(authRequired);

const requireAlignmentOrHigher = (req: any, res: any, next: any) => {
  const tier = (req.user?.tier || 'observer') as CanonicalTier | LegacyTier;
  if (!meetsMinimumTier(tier, 'alignment')) {
    return res.status(403).json({ error: 'E-commerce integration requires Alignment tier or higher.' });
  }
  next();
};

router.use(requireAlignmentOrHigher);

// ecommerceService throws plain Errors for bad input and missing rows. Without
// this they reached the default handler as 500 INTERNAL_ERROR.
const CLIENT_ERROR = /^(Unsupported platform|storeUrl must be|connectionId required|scan_id required|optimization_id required)/;
const NOT_FOUND = /not found$/i;
const handle =
  (fn: (req: any, res: any) => Promise<unknown>) =>
  async (req: any, res: any, next: any) => {
    try {
      await fn(req, res);
    } catch (err: any) {
      const message = String(err?.message || '');
      if (CLIENT_ERROR.test(message)) return res.status(400).json({ success: false, error: message, code: 'INVALID_INPUT' });
      if (NOT_FOUND.test(message)) return res.status(404).json({ success: false, error: message, code: 'NOT_FOUND' });
      return next(err);
    }
  };

router.post('/connect', handle(async (req: any, res) => {
  const userId = req.user?.id as string;
  const payload = req.body || {};
  const row = await connectStore(userId, payload);
  res.status(201).json({ success: true, connection: row });
}));

router.post('/catalog/ingest', handle(async (req: any, res) => {
  const userId = req.user?.id as string;
  const { connectionId, products } = req.body || {};
  const ingested = await ingestCatalog(userId, String(connectionId || ''), Array.isArray(products) ? products : []);
  res.status(201).json({ success: true, ingested });
}));

router.get('/products', handle(async (req: any, res) => {
  const userId = req.user?.id as string;
  const connectionId = String(req.query.connectionId || '');
  const items = await listProducts(userId, connectionId || undefined);
  res.json({ success: true, products: items });
}));

router.post('/products/:id/optimize', handle(async (req: any, res) => {
  const userId = req.user?.id as string;
  const productId = req.params.id as string;
  const out = await createOptimization(userId, productId, req.body || {});
  res.status(201).json({ success: true, optimization: out });
}));

router.post('/products/:id/publish', handle(async (req: any, res) => {
  const userId = req.user?.id as string;
  const productId = req.params.id as string;
  const out = await publishOptimization(userId, productId, req.body || {});
  res.status(201).json({ success: true, publish: out });
}));

export default router;
