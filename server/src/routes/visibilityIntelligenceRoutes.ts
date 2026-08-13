import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { authRequired } from '../middleware/authRequired.js';
import { tieredRateLimit } from '../middleware/tieredRateLimiter.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { requireFeature } from '../middleware/featureGate.js';
import {
  buildQuerySensors,
  runVisibilityProbe,
  runVisibilityPipeline,
  getTraceEvents,
  getVisibilityProjection,
  ingestExtractionPayload,
  getUserVisibilityDashboard,
  getUserQueryBenchmarks,
  getPlatformBenchmarks,
  getPlatformIndustryInsights,
} from '../services/visibilityIntelligenceService.js';
import { extractionContractSchema } from '../schemas/visibilityExtractionContractSchema.js';
import { consumeStreamRecords, produceStreamRecord } from '../services/visibilityStreamIngestionService.js';
import { buildVisibilityGraphForDomain } from '../services/visibilityGraphService.js';
import { STREAM_TOPICS, processFullStreamingTick, produceQueryEvent } from '../services/visibilityStreamPipelineService.js';

const router = Router();
router.use(authRequired);
type StreamTopic = (typeof STREAM_TOPICS)[keyof typeof STREAM_TOPICS];

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const streamProduceSchema = z.object({
  key: z.string().min(1).max(180).optional(),
  partitionKey: z.string().min(1).max(180).optional(),
  value: z.record(z.string(), z.unknown()),
  headers: z.record(z.string(), z.unknown()).optional(),
});

const extractionIngestSchema = z.object({
  trace_id: z.string().uuid(),
  domain: z.string().min(1),
  brand: z.string().min(1),
  cluster: z.string().min(1).max(120),
  extraction: extractionContractSchema,
});

const queryEventProduceSchema = z.object({
  text: z.string().min(1),
  cluster: z.string().min(1).max(120).default('general_intent'),
  domain: z.string().min(1),
  brand: z.string().min(1),
  competitorDomains: z.array(z.string().min(1)).optional(),
});

const PRODUCE_TOPIC_ALLOWLIST = new Set<StreamTopic>(Object.values(STREAM_TOPICS));

function getTenantScope(req: Request): string {
  return String((req as any).user?.tenantId || (req as any).user?.id || '').trim();
}

function getActorId(req: Request): string {
  return String((req as any).user?.id || '').trim();
}

router.post('/api/visibility-intelligence/query-engine/sensors', async (req: Request, res: Response) => {
  try {
    const domain = String(req.body?.domain || '').trim();
    const brand = String(req.body?.brand || '').trim();
    const seedQueries = Array.isArray(req.body?.queries)
      ? req.body.queries.map((q: unknown) => String(q || '').trim()).filter(Boolean)
      : [];
    const competitorDomains = Array.isArray(req.body?.competitorDomains)
      ? req.body.competitorDomains.map((d: unknown) => String(d || '').trim()).filter(Boolean)
      : [];

    if (!domain) {
      return res.status(400).json({ error: 'domain is required' });
    }

    const sensors = buildQuerySensors({
      domain,
      brand,
      seedQueries,
      competitorDomains,
      maxQueries: Number(req.body?.maxQueries || 50),
    });

    return res.json({
      domain,
      query_count: sensors.length,
      queries: sensors,
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to build query sensors' });
  }
});

router.post('/api/visibility-intelligence/pipeline/run', tieredRateLimit('api_default'), async (req: Request, res: Response) => {
  try {
    const domain = String(req.body?.domain || '').trim();
    const brand = String(req.body?.brand || '').trim();
    const seedQueries = Array.isArray(req.body?.queries)
      ? req.body.queries.map((q: unknown) => String(q || '').trim()).filter(Boolean)
      : [];
    const competitorDomains = Array.isArray(req.body?.competitorDomains)
      ? req.body.competitorDomains.map((d: unknown) => String(d || '').trim()).filter(Boolean)
      : [];

    if (!domain) {
      return res.status(400).json({ error: 'domain is required' });
    }

    const result = await runVisibilityPipeline({
      domain,
      brand,
      seedQueries,
      competitorDomains,
      maxQueries: Number(req.body?.maxQueries || 10),
      actorUserId: String((req as any).user?.id || ''),
    });

    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Pipeline run failed' });
  }
});

router.post('/api/visibility-intelligence/probe/run', tieredRateLimit('api_default'), async (req: Request, res: Response) => {
  try {
    const domain = String(req.body?.domain || '').trim();
    const brand = String(req.body?.brand || '').trim();
    const query = String(req.body?.query || '').trim();
    const competitorDomains = Array.isArray(req.body?.competitorDomains)
      ? req.body.competitorDomains.map((d: unknown) => String(d || '').trim()).filter(Boolean)
      : [];

    if (!domain || !query) {
      return res.status(400).json({ error: 'domain and query are required' });
    }

    const result = await runVisibilityProbe({
      domain,
      brand,
      query,
      competitorDomains,
      actorUserId: String((req as any).user?.id || ''),
    });

    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Probe run failed' });
  }
});

router.post('/api/visibility-intelligence/ingest/extraction', tieredRateLimit('api_default'), async (req: Request, res: Response) => {
  try {
    const parsed = extractionIngestSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(422).json({
        error: 'Extraction payload failed schema validation',
        issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }

    const result = await ingestExtractionPayload({
      ...parsed.data,
      actorUserId: String((req as any).user?.id || ''),
    });

    return res.status(202).json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to ingest extraction payload' });
  }
});

router.post('/api/visibility-intelligence/stream/topics/:topic/produce', async (req: Request, res: Response) => {
  try {
    const topicParam = String(req.params.topic || '').trim();
    if (!PRODUCE_TOPIC_ALLOWLIST.has(topicParam as StreamTopic)) {
      return res.status(403).json({ error: 'Topic not allowed for produce' });
    }
    const topic = topicParam as StreamTopic;

    const tenantScope = getTenantScope(req);
    const actorId = getActorId(req);
    if (!tenantScope || !actorId) {
      return res.status(401).json({ error: 'Missing tenant or actor context' });
    }

    const idempotencyKey = String(req.headers['x-idempotency-key'] || '').trim();
    if (!idempotencyKey) {
      return res.status(400).json({ error: 'x-idempotency-key header is required' });
    }

    const parsed = streamProduceSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(422).json({
        error: 'Invalid stream record payload',
        issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }

    const record = await produceStreamRecord({
      topic,
      tenantScope,
      actorId,
      idempotencyKey,
      ...parsed.data,
    });
    return res.status(202).json({ success: true, record });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to produce stream record' });
  }
});

router.get('/api/visibility-intelligence/stream/topics', async (_req: Request, res: Response) => {
  return res.json({
    success: true,
    topics: Object.values(STREAM_TOPICS),
  });
});

router.post('/api/visibility-intelligence/stream/pipeline/query', async (req: Request, res: Response) => {
  try {
    const tenantScope = getTenantScope(req);
    const actorId = getActorId(req);
    if (!tenantScope || !actorId) {
      return res.status(401).json({ error: 'Missing tenant or actor context' });
    }

    const idempotencyKey = String(req.headers['x-idempotency-key'] || '').trim();
    if (!idempotencyKey) {
      return res.status(400).json({ error: 'x-idempotency-key header is required' });
    }

    const parsed = queryEventProduceSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(422).json({
        error: 'Invalid QueryEvent payload',
        issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }

    const event = await produceQueryEvent({
      ...parsed.data,
      tenantScope,
      actorId,
      idempotencyKey,
    });
    return res.status(202).json({ success: true, topic: STREAM_TOPICS.queriesRaw, event });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to produce QueryEvent' });
  }
});

router.post('/api/visibility-intelligence/stream/pipeline/tick', async (req: Request, res: Response) => {
  try {
    const tenantScope = getTenantScope(req);
    const actorId = getActorId(req);
    if (!tenantScope || !actorId) {
      return res.status(401).json({ error: 'Missing tenant or actor context' });
    }

    const maxPerStage = Math.max(1, Math.min(Number(req.body?.maxPerStage || 100), 1000));
    const result = await processFullStreamingTick({ tenantScope, actorId }, maxPerStage);
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Streaming pipeline tick failed' });
  }
});

router.get('/api/visibility-intelligence/stream/topics/:topic/consume', async (req: Request, res: Response) => {
  try {
    const topicParam = String(req.params.topic || '').trim();
    if (!PRODUCE_TOPIC_ALLOWLIST.has(topicParam as StreamTopic)) {
      return res.status(403).json({ error: 'Topic not allowed for consume' });
    }
    const topic = topicParam as StreamTopic;
    const tenantScope = getTenantScope(req);
    if (!tenantScope) {
      return res.status(401).json({ error: 'Missing tenant context' });
    }

    const requestedConsumerGroup = String(req.query.consumer_group || '').trim();
    const scopedConsumerGroup = requestedConsumerGroup ? `${tenantScope}:${requestedConsumerGroup}` : undefined;

    const result = await consumeStreamRecords({
      topic,
      tenantScope,
      limit: Number(req.query.limit || 100),
      afterCursor: String(req.query.after_cursor || ''),
      consumerGroup: scopedConsumerGroup,
    });
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to consume stream records' });
  }
});

router.get('/api/visibility-intelligence/graph/domain/:domain', async (req: Request, res: Response) => {
  try {
    const domain = String(req.params.domain || '').trim();
    if (!domain) {
      return res.status(400).json({ error: 'domain is required' });
    }

    const graph = await buildVisibilityGraphForDomain({
      domain,
      days: Number(req.query.days || 30),
    });

    return res.json({ success: true, ...graph });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to build visibility graph' });
  }
});

router.get('/api/visibility-intelligence/ledger/:traceId/events', async (req: Request, res: Response) => {
  try {
    const traceId = String(req.params.traceId || '').trim();
    if (!UUID_RE.test(traceId)) {
      return res.status(400).json({ error: 'Invalid traceId format' });
    }

    const limit = Math.min(Math.max(Number(req.query.limit || 500), 1), 5000);
    const events = await getTraceEvents(traceId, limit);

    return res.json({ trace_id: traceId, count: events.length, events });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to fetch trace events' });
  }
});

// GET /api/visibility-intelligence/user/visibility/dashboard
router.get('/api/visibility-intelligence/user/visibility/dashboard', workspaceRequired, async (req: Request, res: Response) => {
  try {
    const workspaceId = req.workspace?.id;
    const userId = (req as any).user?.id;

    if (!workspaceId || !userId) {
      return res.status(400).json({ error: 'Missing workspace or user context' });
    }

    const result = await getUserVisibilityDashboard(workspaceId, userId);
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to fetch user visibility dashboard' });
  }
});

// GET /api/visibility-intelligence/user/query-benchmarks
router.get('/api/visibility-intelligence/user/query-benchmarks', workspaceRequired, async (req: Request, res: Response) => {
  try {
    const workspaceId = req.workspace?.id;
    const userId = (req as any).user?.id;
    const page = Math.max(1, Number(req.query.page || 1));
    const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize || 20)));

    if (!workspaceId || !userId) {
      return res.status(400).json({ error: 'Missing workspace or user context' });
    }

    const result = await getUserQueryBenchmarks(workspaceId, userId, page, pageSize);
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to fetch user query benchmarks' });
  }
});

// GET /api/visibility-intelligence/platform/benchmarks
router.get('/api/visibility-intelligence/platform/benchmarks', async (req: Request, res: Response) => {
  try {
    const industry = String(req.query.industry || '').trim() || null;

    const result = await getPlatformBenchmarks(industry);
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to fetch platform benchmarks' });
  }
});

// GET /api/visibility-intelligence/platform/industry-insights
router.get('/api/visibility-intelligence/platform/industry-insights', async (req: Request, res: Response) => {
  try {
    const industry = String(req.query.industry || '').trim();

    if (!industry) {
      return res.status(400).json({ error: 'industry parameter is required' });
    }

    const result = await getPlatformIndustryInsights(industry);
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to fetch platform industry insights' });
  }
});

router.get('/api/visibility-intelligence/ledger/:traceId/events', async (req: Request, res: Response) => {
  try {
    const traceId = String(req.params.traceId || '').trim();
    if (!UUID_RE.test(traceId)) {
      return res.status(400).json({ error: 'Invalid traceId format' });
    }

    const limit = Math.min(Math.max(Number(req.query.limit || 500), 1), 5000);
    const events = await getTraceEvents(traceId, limit);

    return res.json({ trace_id: traceId, count: events.length, events });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to fetch trace events' });
  }
});

router.get('/api/visibility-intelligence/ledger/:traceId/projection', async (req: Request, res: Response) => {
  try {
    const traceId = String(req.params.traceId || '').trim();
    if (!UUID_RE.test(traceId)) {
      return res.status(400).json({ error: 'Invalid traceId format' });
    }

    const projection = await getVisibilityProjection(traceId);
    return res.json({ trace_id: traceId, projection });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to build projection' });
  }
});

export default router;
