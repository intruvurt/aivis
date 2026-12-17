import { Router } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { requireAnyBillingFeature } from '../middleware/billingEntitlementGate.js';
import { requireTier } from '../middleware/tierGate.js';
import { usageGate } from '../middleware/usageGate.js';
import { incrementUsage } from '../middleware/incrementUsage.js';
import {
  authorityGranularCheck,
  getCitationIdentity,
  generateTestQueries,
  startCitationTest,
  getCitationTest,
  listCitationTests,
  exportCitationTestCsv,
  createQueryPack,
  listQueryPacks,
  getQueryPack,
  updateQueryPack,
  deleteQueryPack,
  executeQueryPack,
  getCitationEvidence,
  curateEvidence,
  getRevCiteSuggestions,
  listCitationPromptLedger,
} from '../controllers/citations.controllers.js';
import { getEntityConsoleHandler } from '../controllers/entityConsole.controller.js';
import { verifyCitationHandler, verifyCitationBatchHandler } from '../controllers/citationVerification.controller.js';
import {
  runNicheRankingHandler,
  getNicheRankingHandler,
  getLatestNicheRankingHandler,
  listNicheRankingsHandler,
  createScheduledJobHandler,
  listScheduledJobsHandler,
  getScheduledJobHandler,
  toggleScheduledJobHandler,
  deleteScheduledJobHandler,
  updateScheduledJobIntervalHandler,
  getMentionTrendHandler,
  getCitationIntelligenceOverviewHandler,
  getCompetitorShareHandler,
  getConsistencyMatrixHandler,
  exportConsistencyMatrixCsvHandler,
  getDropAlertsHandler,
  dismissDropAlertHandler,
  getCoOccurrencesHandler,
  runCoOccurrenceCheckHandler,
  runCitationRankScoreHandler,
  getCitationRankSnapshotHandler,
  getCitationRankHistoryHandler,
  runExistenceMap,
} from '../controllers/citations.controllers.js';

const router = Router();

// All citation routes require authentication
router.use(authRequired);
router.use(workspaceRequired);

const requireAlignmentOrHigher = requireAnyBillingFeature(['competitorRetrievalAnalysis', 'historicalScoreTracking']);

// Citation testing (query generation, running and reading tests) starts at
// Alignment, not Starter (owner rule, 17 Dec 2026). The Alignment free trial is
// further limited to 2 tests per week and 4 in total in startCitationTest.
const requireSignal = requireAnyBillingFeature(['tripleCheckPipeline', 'multiModelConsensus', 'apiAccess']);

// Domain Rating (granular authority/citation/backlink checker): every paid tier.
// Observers (free) and unauthenticated users are blocked. Plan limits still
// apply through usageGate and incrementUsage.
const requirePaidTier = requireTier('starter');
router.post('/authority-check', requirePaidTier, usageGate, incrementUsage, authorityGranularCheck);
router.get('/identity', requireAlignmentOrHigher, getCitationIdentity);

// Prompt Intelligence query generation (Alignment+)
router.post('/generate-queries', requireAlignmentOrHigher, usageGate, incrementUsage, generateTestQueries);

// Start a new citation test (Alignment: 50/mo, trial 2/week and 4 total · Signal: 250/mo · Agency: 1000/mo)
router.post('/test', requireAlignmentOrHigher, usageGate, incrementUsage, startCitationTest);

// Get specific citation test results
router.get('/test/:id', requireAlignmentOrHigher, getCitationTest);

// Export specific citation test results as CSV
router.get('/test/:id/export.csv', requireAlignmentOrHigher, exportCitationTestCsv);

// List all citation tests for user
router.get('/tests', requireAlignmentOrHigher, listCitationTests);

// Entity Console: roll-up of the caller's own tests in the active workspace (Signal+)
router.get('/console', requireSignal, getEntityConsoleHandler);

// List validated prompt runs tied to citation tests and URLs (Signal+)
router.get('/prompt-ledger', requireSignal, listCitationPromptLedger);

// ─────────────────────────────────────────────────────────────────────────────
// QUERY PACK MANAGEMENT (Signal-only)
// ─────────────────────────────────────────────────────────────────────────────

// Create new query pack
router.post('/query-packs', requireSignal, createQueryPack);

// List user's query packs
router.get('/query-packs', requireSignal, listQueryPacks);

// Get specific query pack
router.get('/query-packs/:id', requireSignal, getQueryPack);

// Update query pack
router.put('/query-packs/:id', requireSignal, updateQueryPack);

// Delete query pack
router.delete('/query-packs/:id', requireSignal, deleteQueryPack);

// Execute query pack (starts a new test with saved queries) — counts as a usage event
router.post('/query-packs/:id/execute', requireSignal, usageGate, incrementUsage, executeQueryPack);

// ─────────────────────────────────────────────────────────────────────────────
// CITATION EVIDENCE & REV-CITE (Signal-only)
// ─────────────────────────────────────────────────────────────────────────────

// Get high-confidence evidence for a test (top mentions)
router.get('/test/:testId/evidence', requireSignal, getCitationEvidence);

// Curate evidence (star/approve for implementation)
router.put('/evidence/:id/curate', requireSignal, curateEvidence);

// Get Rev-Cite suggestions (alternative query phrasings)
router.get('/evidence/:id/rev-cite', requireSignal, getRevCiteSuggestions);

// ─────────────────────────────────────────────────────────────────────────────
// NICHE COMPETITIVE RANKING (Signal-only)
// ─────────────────────────────────────────────────────────────────────────────

// Run a new niche ranking scan — AI call, counts against quota
router.post('/niche-ranking', requireSignal, usageGate, incrementUsage, runNicheRankingHandler);

// List all niche rankings for the user
router.get('/niche-rankings', requireSignal, listNicheRankingsHandler);

// Get the latest ranking for a specific URL (?url=...)
router.get('/niche-ranking/latest', requireSignal, getLatestNicheRankingHandler);

// Get a specific niche ranking by ID
router.get('/niche-ranking/:id', requireSignal, getNicheRankingHandler);

// ─────────────────────────────────────────────────────────────────────────────
// SCHEDULED CITATION RANKING JOBS (Signal-only)
// ─────────────────────────────────────────────────────────────────────────────

// Create a new scheduled ranking job
router.post('/schedule', requireSignal, createScheduledJobHandler);

// List all scheduled jobs for the user
router.get('/schedule', requireSignal, listScheduledJobsHandler);

// Get a specific scheduled job
router.get('/schedule/:id', requireSignal, getScheduledJobHandler);

// Toggle a scheduled job active/inactive
router.patch('/schedule/:id/toggle', requireSignal, toggleScheduledJobHandler);

// Update the run interval for a scheduled job
router.patch('/schedule/:id/interval', requireSignal, updateScheduledJobIntervalHandler);

// Delete a scheduled job
router.delete('/schedule/:id', requireSignal, deleteScheduledJobHandler);


// ─────────────────────────────────────────────────────────────────────────────
// CITATION INTELLIGENCE (Alignment+ / Signal)
// ─────────────────────────────────────────────────────────────────────────────

// Unified tracker + ledger + signals + causal insights (alignment+)
router.get('/intelligence/overview', requireAlignmentOrHigher, getCitationIntelligenceOverviewHandler);

// Mention-rate sparkline history for a URL (alignment+)
router.get('/trend', requireAlignmentOrHigher, getMentionTrendHandler);

// Competitor citation share table (alignment+)
router.get('/competitor-share', requireAlignmentOrHigher, getCompetitorShareHandler);

// Cross-platform consistency matrix (alignment+)
router.get('/consistency-matrix', requireAlignmentOrHigher, getConsistencyMatrixHandler);
router.get('/consistency-matrix/export.csv', requireAlignmentOrHigher, exportConsistencyMatrixCsvHandler);

// Drop alerts -- list and dismiss (signal)
router.get('/drop-alerts', requireSignal, getDropAlertsHandler);
router.post('/drop-alerts/:id/dismiss', requireSignal, dismissDropAlertHandler);

// Unlinked co-occurrence scanning (signal)
router.get('/co-occurrences', requireSignal, getCoOccurrencesHandler);
router.post('/co-occurrences', requireSignal, usageGate, incrementUsage, runCoOccurrenceCheckHandler);

// ─────────────────────────────────────────────────────────────────────────────
// CITATION RANK SCORE (Signal), probabilistic AI model citation coverage
// ─────────────────────────────────────────────────────────────────────────────

// Compute citation rank score across AI models for a set of queries — AI call, metered
router.post('/rank-score', requireSignal, usageGate, incrementUsage, runCitationRankScoreHandler);

// Latest snapshot for a URL
router.get('/rank-score/snapshot', requireSignal, getCitationRankSnapshotHandler);

// Historic trend
router.get('/rank-score/history', requireSignal, getCitationRankHistoryHandler);

// ─────────────────────────────────────────────────────────────────────────────
// EXISTENCE MAPPING, 8-step answer space probe (Alignment+)
// ─────────────────────────────────────────────────────────────────────────────

// Full existence test: identity extract → typed queries → AI probes → ledger → score → actions
router.post('/existence', requireAlignmentOrHigher, usageGate, incrementUsage, runExistenceMap);

// ─────────────────────────────────────────────────────────────────────────────
// CITATION VERIFICATION PIPELINE (Alignment+ / Signal)
// Levels: 1=Existence, 2=Relevance(embedding), 3=Support(LLM-judge), 4=Faithfulness
// ─────────────────────────────────────────────────────────────────────────────

// Verify a single claim+URL pair (alignment+: levels 1–3; signal+: all 4 levels)
router.post('/verify', requireAlignmentOrHigher, usageGate, incrementUsage, verifyCitationHandler);

// Batch verify up to 10 claim+URL pairs (signal+ only, parallel 3-way)
router.post('/verify-batch', requireSignal, usageGate, incrementUsage, verifyCitationBatchHandler);

export { router as citationRoutes };
export default router;
