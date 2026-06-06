import { Router } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { requireAnyBillingFeature } from '../middleware/billingEntitlementGate.js';
import {
  listCompetitors,
  getCompetitorSuggestions,
  createCompetitor,
  deleteCompetitor,
  getCompetitorComparison,
  generateCompetitorFixes,
  getCompetitorFixStatus,
  scanCompetitor,
  updateCompetitorMonitoring,
  autoDiscoverCompetitors,
  runLiveCompetitorComparison,
} from '../controllers/competitors.controllers.js';

const router = Router();

// All competitor routes require authentication
router.use(authRequired);
router.use(workspaceRequired);

// Entitlement gate: competitor retrieval is Alignment+ in the canonical billing contract.
router.use(requireAnyBillingFeature(['competitorRetrievalAnalysis', 'competitorAnalysis']));

// List all competitors
router.get('/', listCompetitors);

// Niche-based competitor suggestions
router.get('/suggestions', getCompetitorSuggestions);

// Auto-discover competitors from audit history
router.post('/auto-discover', autoDiscoverCompetitors);

// Add a new competitor
router.post('/', createCompetitor);

// Delete a competitor
router.delete('/:id', deleteCompetitor);

// Get comparison analysis (pre-stored competitors)
router.get('/comparison', getCompetitorComparison);

// Live ad-hoc comparison: scan your site + typed competitor URLs on the fly
router.post('/live-comparison', runLiveCompetitorComparison);

// Generate competitor-driven page fixes
router.post('/generate-fix', generateCompetitorFixes);
router.get('/generate-fix/:jobId', getCompetitorFixStatus);

// Trigger scan for a specific competitor
router.patch('/:id/scan', scanCompetitor);

// Update monitoring settings (enable/disable autopilot + frequency)
router.patch('/:id', updateCompetitorMonitoring);

export default router;
