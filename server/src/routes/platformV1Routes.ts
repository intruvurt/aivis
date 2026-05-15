import { Router, type Request, type Response, type NextFunction } from 'express';

import authRoutes from './authRoutes.js';
import paymentRoutes from './paymentRoutes.js';
import citeLedgerRoutes from './citeLedgerRoutes.js';
import auditQueueRoutes from './auditQueueRoutes.js';
import { authRequired } from '../middleware/authRequired.js';
import { getMe, updateProfile } from '../controllers/authControllerFixed.js';
import { clearSessionCookie } from '../lib/authSession.js';

const router = Router();

const auditAliasRouter = Router();
auditAliasRouter.use((req: Request, _res: Response, next: NextFunction) => {
  req.url = `/audit${req.url}`;
  next();
});
auditAliasRouter.use(auditQueueRoutes);

router.use('/auth', authRoutes);
router.use('/payments', paymentRoutes);
router.use('/cite-ledger', citeLedgerRoutes);
router.use('/audit', auditAliasRouter);

router.get('/user/me', authRequired, getMe);
router.get('/user/profile', authRequired, getMe);
router.put('/user/profile', authRequired, updateProfile);
router.post('/user/logout', (_req, res) => {
  clearSessionCookie(res);
  return res.status(200).json({ success: true });
});

router.all('/user/refresh', (req, res) => {
  return res.redirect(307, '/api/user/refresh');
});

router.all(/^\/admin(?:\/(.*))?$/, (req, res) => {
  const tail = String((req.params as Record<string, string | undefined>)['0'] || '');
  const target = tail ? `/api/admin/${tail}` : '/api/admin';
  return res.redirect(307, target);
});

export default router;
