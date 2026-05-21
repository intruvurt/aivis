/**
 * workerProgressRoutes.ts
 *
 * API routes for monitoring worker health and progress in real-time.
 */

import type { Request, Response } from 'express';
import { Router } from 'express';
import type { JobType } from 'bullmq';
import {
  getProgressTracker,
  sendWorkerProgressSSE,
  getAllWorkerProgress,
} from '../services/workerProgressSSE.js';
import { getPool } from '../services/postgresql.js';
import { getQueueObservabilitySnapshot, observeQueueDepth } from '../services/queueObservability.js';
import { getAnalyzeCompilerQueue } from '../infra/queues/analyzeCompilerQueue.js';
import { getCiteLedgerQueue } from '../infra/queues/citeLedgerQueue.js';
import { getDatasetVisibilityQueue } from '../infra/queues/datasetVisibilityQueue.js';
import { getTrackingQueue } from '../infra/queues/trackingQueue.js';
import { getRescanQueue } from '../infra/queues/rescanQueue.js';
import { getRawDocumentQueue } from '../infra/queues/rawDocumentQueue.js';
import { getFixQueue } from '../infra/queues/fixQueue.js';
import { getPRQueue } from '../infra/queues/prQueue.js';
import { getCompetitorFixQueue } from '../infra/queues/competitorFixQueue.js';
import { getFrontierQueue } from '../infra/queues/frontierQueue.js';

const router = Router();

// Required by control-plane hardening brief:
// GET /api/workers/live
router.get('/live', async (_req: Request, res: Response) => {
  const tracker = getProgressTracker();
  const live = tracker.getAllMetrics();

  res.json({
    success: true,
    workers: live,
    count: live.length,
    observedAt: new Date().toISOString(),
  });
});

// Required by control-plane hardening brief:
// GET /api/workers/:id/trace
router.get('/:workerId/trace', async (req: Request, res: Response) => {
  const workerId = String(req.params.workerId || '').trim();
  if (!workerId) {
    res.status(400).json({ success: false, error: 'Invalid workerId' });
    return;
  }

  const pool = getPool();
  const { rows } = await pool.query(
    `SELECT trace_id, worker_name, job_type, job_id, status, cost_units, started_at, completed_at
     FROM worker_job_executions
     WHERE worker_name = $1
     ORDER BY started_at DESC
     LIMIT 200`,
    [workerId],
  ).catch(() => ({ rows: [] as any[] }));

  res.json({
    success: true,
    workerId,
    traces: rows,
    count: rows.length,
  });
});

/**
 * GET /api/workers/progress/all
 * Get current status of all registered workers (polling endpoint).
 */
router.get('/all', (_req: Request, res: Response) => {
  getAllWorkerProgress(_req, res);
});

router.get('/queues/health', (_req: Request, res: Response) => {
  const queuePairs: Array<{ name: string; queue: { getJobCounts: (...states: JobType[]) => Promise<Record<string, number>> } | null }> = [
    { name: 'analyze-compiler', queue: getAnalyzeCompilerQueue() },
    { name: 'cite-ledger', queue: getCiteLedgerQueue() },
    { name: 'dataset-visibility', queue: getDatasetVisibilityQueue() },
    { name: 'tracking', queue: getTrackingQueue() },
    { name: 'rescan', queue: getRescanQueue() },
    { name: 'raw-document', queue: getRawDocumentQueue() },
    { name: 'fix', queue: getFixQueue() },
    { name: 'pr', queue: getPRQueue() },
    { name: 'competitor-fix', queue: getCompetitorFixQueue() },
  ];

  Promise.all(
    queuePairs.map(async (item) => {
      if (!item.queue) {
        observeQueueDepth(item.name, null, false);
        return {
          queueName: item.name,
          configured: false,
          counts: null,
        };
      }
      const counts = await item.queue.getJobCounts('waiting', 'active', 'delayed', 'failed', 'completed');
      observeQueueDepth(item.name, counts, true);
      return {
        queueName: item.name,
        configured: true,
        counts,
      };
    })
  )
    .then(async (depth) => {
      const frontierStats = await getFrontierQueue().getStats().catch(() => ({ queueSize: 0, inflight: 0, seen: 0 }));
      observeQueueDepth(
        'frontier',
        {
          waiting: Number(frontierStats.queueSize || 0),
          active: Number(frontierStats.inflight || 0),
          delayed: 0,
          failed: 0,
          completed: Number(frontierStats.seen || 0),
        },
        true,
      );

      const latestSnapshot = getQueueObservabilitySnapshot();
      res.json({
        success: true,
        capturedAt: latestSnapshot.capturedAt,
        queues: latestSnapshot.queues,
        count: latestSnapshot.queues.length,
        depth,
        depthSnapshot: latestSnapshot.depth,
        retryStormQueues: latestSnapshot.retryStormQueues,
        frontier: frontierStats,
      });
    })
    .catch((error) => {
      res.status(500).json({
        success: false,
        error: error instanceof Error ? error.message : String(error),
      });
    });
});

/**
 * GET /api/workers/:workerId/progress
 * Stream real-time progress updates for a specific worker (SSE endpoint).
 *
 * Usage:
 *   const es = new EventSource('/api/workers/scan-worker-1/progress');
 *   es.onmessage = (e) => {
 *     const metrics = JSON.parse(e.data);
 *     console.log('Worker:', metrics);
 *   };
 */
router.get('/:workerId/progress', (req: Request, res: Response) => {
  const workerId = req.params.workerId;
  if (!workerId || typeof workerId !== 'string') {
    res.status(400).json({ error: 'Invalid workerId' });
    return;
  }
  sendWorkerProgressSSE(req, res, workerId);
});

/**
 * GET /api/workers/:workerId/metrics
 * Get current metrics snapshot for a worker (single poll).
 */
router.get('/:workerId/metrics', (req: Request, res: Response) => {
  const workerId = req.params.workerId;
  if (!workerId || typeof workerId !== 'string') {
    res.status(400).json({ error: 'Invalid workerId' });
    return;
  }
  const tracker = getProgressTracker();
  const metrics = tracker.getMetrics(workerId);

  if (!metrics) {
    res.status(404).json({ error: 'Worker not found' });
    return;
  }

  res.json(metrics);
});

/**
 * POST /api/workers/:workerId/reset
 * Reset metrics for a worker (for testing).
 */
router.post('/:workerId/reset', (req: Request, res: Response) => {
  const workerId = req.params.workerId;
  if (!workerId || typeof workerId !== 'string') {
    res.status(400).json({ error: 'Invalid workerId' });
    return;
  }
  const tracker = getProgressTracker();

  tracker.updateMetrics(workerId, {
    messagesProcessed: 0,
    messagesFailed: 0,
    pendingMessages: 0,
  });

  res.json({ status: 'reset', workerId });
});

export default router;
