import { Router } from 'express';
import { quickSnapshotHandler } from '../controllers/quickSnapshot.controller.js';
import { incrementUsage } from '../middleware/incrementUsage.js';
import { authOptional } from '../middleware/authOptional.js';

const router = Router();

// Public endpoint: auth optional
router.post('/', authOptional, incrementUsage, quickSnapshotHandler);

export default router;
