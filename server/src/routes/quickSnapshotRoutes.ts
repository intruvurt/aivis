import { Router } from 'express';
import { quickSnapshotHandler } from '../controllers/quickSnapshot.controller.js';
import { authOptional } from '../middleware/authOptional.js';

const router = Router();

// Public endpoint: auth optional
// NOTE: do NOT attach incrementUsage middleware here because the
// quickSnapshot service performs a reservation/commit/release itself
// (reserveUsage/commitUsage/releaseUsage) to ensure a single canonical
// usage event per scan (scan_id is used as requestId). Attaching
// incrementUsage here would create a second reservation when
// USAGE_LEDGER_RESERVATION is enabled.
router.post('/', authOptional, quickSnapshotHandler);

export default router;
