import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { authRequired } from '../middleware/authRequired.js';
import {
  buildQuerySensors,
  runVisibilityProbe,
  runVisibilityPipeline,
  getTraceEvents,
  getVisibilityProjection,
  ingestExtractionPayload,
} from '../services/visibilityIntelligenceService.js';
import { extractionContractSchema } from '../schemas/visibilityExtractionContractSchema.js';
import { consumeStreamRecords, produceStreamRecord } from '../services/visibilityStreamIngestionService.js';

const router = Router();
router.use(authRequired);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const streamProduceSchema = z.object({
  key: z.string().min(1).max(180).optional(),
  partitionKey: z.string().min(1).max(180).optional(),
  value: z.record(z.unknown()),
  headers: z.record(z.unknown()).optional(),
});

const extractionIngestSchema = z.object({
  trace_id: z.string().uuid(),
  domain: z.string().min(1),
  brand: z.string().min(1),
  cluster: z.string().min(1).max(120),
  extraction: extractionContractSchema,
});

router.post('/query-engine/sensors', async (req: Request, res: Response) => {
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

router.post('/pipeline/run', async (req: Request, res: Response) => {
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

router.post('/probe/run', async (req: Request, res: Response) => {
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

router.post('/ingest/extraction', async (req: Request, res: Response) => {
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

router.post('/stream/topics/:topic/produce', async (req: Request, res: Response) => {
  try {
    const topic = String(req.params.topic || '').trim();
    const parsed = streamProduceSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(422).json({
        error: 'Invalid stream record payload',
        issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }

    const record = await produceStreamRecord({
      topic,
      ...parsed.data,
    });
    return res.status(202).json({ success: true, record });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to produce stream record' });
  }
});

router.get('/stream/topics/:topic/consume', async (req: Request, res: Response) => {
  try {
    const topic = String(req.params.topic || '').trim();
    const result = await consumeStreamRecords({
      topic,
      limit: Number(req.query.limit || 100),
      afterCursor: String(req.query.after_cursor || ''),
      consumerGroup: String(req.query.consumer_group || '').trim() || undefined,
    });
    return res.json({ success: true, ...result });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to consume stream records' });
  }
});

router.get('/ledger/:traceId/events', async (req: Request, res: Response) => {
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

router.get('/ledger/:traceId/projection', async (req: Request, res: Response) => {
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
