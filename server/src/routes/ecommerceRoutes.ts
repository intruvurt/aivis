import { Router } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { meetsMinimumTier } from '../../../shared/types.js';
import type { CanonicalTier, LegacyTier } from '../../../shared/types.js';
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

router.post('/connect', async (req: any, res) => {
  const userId = req.user?.id as string;
  const payload = req.body || {};
  const row = await connectStore(userId, payload);
  res.status(201).json({ success: true, connection: row });
});

router.post('/catalog/ingest', async (req: any, res) => {
  const userId = req.user?.id as string;
  const { connectionId, products } = req.body || {};
  const ingested = await ingestCatalog(userId, String(connectionId || ''), Array.isArray(products) ? products : []);
  res.status(201).json({ success: true, ingested });
});

router.get('/products', async (req: any, res) => {
  const userId = req.user?.id as string;
  const connectionId = String(req.query.connectionId || '');
  const items = await listProducts(userId, connectionId || undefined);
  res.json({ success: true, products: items });
});

router.post('/products/:id/optimize', async (req: any, res) => {
  const userId = req.user?.id as string;
  const productId = req.params.id as string;
  const out = await createOptimization(userId, productId, req.body || {});
  res.status(201).json({ success: true, optimization: out });
});

router.post('/products/:id/publish', async (req: any, res) => {
  const userId = req.user?.id as string;
  const productId = req.params.id as string;
  const out = await publishOptimization(userId, productId, req.body || {});
  res.status(201).json({ success: true, publish: out });
});

export default router;
