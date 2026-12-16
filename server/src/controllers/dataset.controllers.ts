/**
 * Dataset Pipeline Controller
 *
 * Handles HTTP requests for the audit-verified dataset pipeline.
 * All routes require auth + Signal tier or higher.
 */

import type { Request, Response } from 'express';
import { DATASET_VERTICALS } from '@aivis/shared-types/server';
import type { DatasetVertical, DatasetEntryStage, DatasetEntryOrigin } from '@aivis/shared-types';
import {
    ingestEntry,
    annotateEntry,
    synthesizeEntries,
    auditEntry,
    batchAuditEntries,
    markHumanReviewed,
    getEntries,
    getVerticalSummary,
    getAllVerticalSummaries,
    deleteEntry,
    getAuditProof,
    getVisibilityHeatIndex,
    DatasetModelUnavailableError,
    DatasetInputError,
} from '../services/datasetPipeline.js';
import { enqueueVisibilityObservation, getDatasetVisibilityQueue } from '../infra/queues/datasetVisibilityQueue.js';

const VALID_VERTICALS = new Set<string>(Object.keys(DATASET_VERTICALS));
const VALID_STAGES = new Set<string>(['ingested', 'annotated', 'synthesized', 'audited']);
const VALID_ORIGINS = new Set<string>(['real', 'synthetic']);

// dataset_entries.id is a UUID column. A non-UUID :id (e.g. a route-shadow
// collision or a malformed client value) reaches Postgres as `WHERE id = 'x'`
// and throws 22P02 → 500. Reject bad ids at the edge with a clean 400 instead.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function isUuid(v: unknown): v is string {
    return typeof v === 'string' && UUID_RE.test(v);
}

/* ── GET /api/dataset/verticals ───────────────────────────── */
export async function getVerticals(_req: Request, res: Response) {
    return res.json({ success: true, verticals: DATASET_VERTICALS });
}

/* ── GET /api/dataset/summary ─────────────────────────────── */
export async function getSummary(req: Request, res: Response) {
    try {
        const userId = (req as any).user?.id;
        if (!userId) return res.status(401).json({ error: 'Unauthorized' });

        const vertical = String(req.query.vertical || '').trim();
        if (vertical && !VALID_VERTICALS.has(vertical)) {
            return res.status(400).json({ error: 'Invalid vertical' });
        }

        if (vertical) {
            const summary = await getVerticalSummary(userId, vertical as DatasetVertical);
            return res.json({ success: true, summary });
        }

        const summaries = await getAllVerticalSummaries(userId);
        return res.json({ success: true, summaries });
    } catch (err: any) {
        console.error('[DatasetController] getSummary error:', err?.message);
        return res.status(500).json({ error: 'Failed to fetch dataset summary' });
    }
}

/* ── GET /api/dataset/entries ─────────────────────────────── */
export async function listEntries(req: Request, res: Response) {
    try {
        const userId = (req as any).user?.id;
        if (!userId) return res.status(401).json({ error: 'Unauthorized' });

        const vertical = String(req.query.vertical || '').trim() || undefined;
        const stage = String(req.query.stage || '').trim() || undefined;
        const origin = String(req.query.origin || '').trim() || undefined;
        const limit = Math.min(Math.max(1, parseInt(String(req.query.limit || '50'), 10) || 50), 200);
        const offset = Math.max(0, parseInt(String(req.query.offset || '0'), 10) || 0);

        if (vertical && !VALID_VERTICALS.has(vertical)) {
            return res.status(400).json({ error: 'Invalid vertical' });
        }
        if (stage && !VALID_STAGES.has(stage)) {
            return res.status(400).json({ error: 'Invalid stage filter' });
        }
        if (origin && !VALID_ORIGINS.has(origin)) {
            return res.status(400).json({ error: 'Invalid origin filter' });
        }

        const result = await getEntries(userId, {
            vertical: vertical as DatasetVertical,
            stage: stage as DatasetEntryStage,
            origin: origin as DatasetEntryOrigin,
            limit,
            offset,
        });

        return res.json({ success: true, ...result });
    } catch (err: any) {
        console.error('[DatasetController] listEntries error:', err?.message);
        return res.status(500).json({ error: 'Failed to list dataset entries' });
    }
}

/* ── POST /api/dataset/ingest ─────────────────────────────── */
export async function ingest(req: Request, res: Response) {
    try {
        const userId = (req as any).user?.id;
        if (!userId) return res.status(401).json({ error: 'Unauthorized' });

        const { vertical, source_url, title, content } = req.body || {};

        if (!vertical || !VALID_VERTICALS.has(vertical)) {
            return res.status(400).json({ error: `vertical is required and must be one of: ${[...VALID_VERTICALS].join(', ')}` });
        }
        // The Studio form says "source URL or content". The server used to
        // demand a URL, so content-only ingests always failed with 400.
        const cleanUrl = typeof source_url === 'string' ? source_url.trim().slice(0, 2000) : '';
        const cleanContent = typeof content === 'string' ? content.trim().slice(0, 50000) : '';
        if (cleanUrl && !/^https?:\/\/\S+\.\S+/i.test(cleanUrl)) {
            return res.status(400).json({ error: 'source_url must be an http(s) URL' });
        }
        if (!cleanUrl && !cleanContent) {
            return res.status(400).json({ error: 'Provide a source URL or content' });
        }
        const cleanTitle = (typeof title === 'string' ? title.trim().slice(0, 500) : '')
            || cleanUrl
            || cleanContent.slice(0, 80);

        const entry = await ingestEntry(userId, vertical, cleanUrl, cleanTitle, cleanContent);
        return res.status(201).json({ success: true, entry });
    } catch (err: any) {
        console.error('[DatasetController] ingest error:', err?.message);
        return res.status(500).json({ error: 'Ingestion failed' });
    }
}

/* ── POST /api/dataset/annotate/:id ──────────────────────── */
export async function annotate(req: Request, res: Response) {
    try {
        const userId = (req as any).user?.id;
        if (!userId) return res.status(401).json({ error: 'Unauthorized' });

        const entryId = req.params.id as string;
        if (!entryId) return res.status(400).json({ error: 'Entry ID required' });
        if (!isUuid(entryId)) return res.status(400).json({ error: 'Invalid entry ID', code: 'INVALID_ENTRY_ID' });

        const entry = await annotateEntry(entryId, userId);
        return res.json({ success: true, entry });
    } catch (err: any) {
        console.error('[DatasetController] annotate error:', err?.message);
        if (err.message === 'Entry not found') return res.status(404).json({ error: 'Entry not found' });
        if (err instanceof DatasetInputError) return res.status(400).json({ error: err.message, code: 'ENTRY_HAS_NO_CONTENT' });
        if (err instanceof DatasetModelUnavailableError) return res.status(503).json({ error: err.message, code: 'MODEL_UNAVAILABLE', retryable: true });
        return res.status(500).json({ error: 'Annotation failed' });
    }
}

/* ── POST /api/dataset/synthesize ────────────────────────── */
export async function synthesize(req: Request, res: Response) {
    try {
        const userId = (req as any).user?.id;
        if (!userId) return res.status(401).json({ error: 'Unauthorized' });

        const { vertical, count, seed_entry_ids } = req.body || {};

        if (!vertical || !VALID_VERTICALS.has(vertical)) {
            return res.status(400).json({ error: 'vertical is required' });
        }
        const entryCount = Math.min(Math.max(1, parseInt(String(count || '10'), 10) || 10), 20);
        const seeds = Array.isArray(seed_entry_ids)
            ? seed_entry_ids.filter((id): id is string => typeof id === 'string').slice(0, 5)
            : undefined;

        const entries = await synthesizeEntries(userId, vertical, entryCount, seeds);
        return res.status(201).json({ success: true, entries, generated: entries.length });
    } catch (err: any) {
        console.error('[DatasetController] synthesize error:', err?.message);
        if (err instanceof DatasetModelUnavailableError) return res.status(503).json({ error: err.message, code: 'MODEL_UNAVAILABLE', retryable: true });
        return res.status(500).json({ error: 'Synthesis failed' });
    }
}

/* ── POST /api/dataset/audit/:id ─────────────────────────── */
export async function audit(req: Request, res: Response) {
    try {
        const userId = (req as any).user?.id;
        if (!userId) return res.status(401).json({ error: 'Unauthorized' });

        const entryId = req.params.id as string;
        if (!entryId) return res.status(400).json({ error: 'Entry ID required' });
        if (!isUuid(entryId)) return res.status(400).json({ error: 'Invalid entry ID', code: 'INVALID_ENTRY_ID' });

        const proof = await auditEntry(entryId, userId);
        return res.json({ success: true, proof });
    } catch (err: any) {
        console.error('[DatasetController] audit error:', err?.message);
        if (err.message === 'Entry not found') return res.status(404).json({ error: 'Entry not found' });
        return res.status(500).json({ error: 'Audit failed' });
    }
}

/* ── POST /api/dataset/audit/batch ───────────────────────── */
export async function auditBatch(req: Request, res: Response) {
    try {
        const userId = (req as any).user?.id;
        if (!userId) return res.status(401).json({ error: 'Unauthorized' });

        const { entry_ids } = req.body || {};
        if (!Array.isArray(entry_ids) || entry_ids.length === 0) {
            return res.status(400).json({ error: 'entry_ids array is required' });
        }

        const ids = entry_ids.filter((id): id is string => typeof id === 'string').slice(0, 100);
        const proofs = await batchAuditEntries(ids, userId);
        return res.json({ success: true, proofs, audited: proofs.length });
    } catch (err: any) {
        console.error('[DatasetController] auditBatch error:', err?.message);
        return res.status(500).json({ error: 'Batch audit failed' });
    }
}

/* ── PATCH /api/dataset/review/:id ───────────────────────── */
export async function review(req: Request, res: Response) {
    try {
        const userId = (req as any).user?.id;
        if (!userId) return res.status(401).json({ error: 'Unauthorized' });

        const entryId = req.params.id as string;
        if (!entryId) return res.status(400).json({ error: 'Entry ID required' });
        if (!isUuid(entryId)) return res.status(400).json({ error: 'Invalid entry ID', code: 'INVALID_ENTRY_ID' });

        const { ground_truth } = req.body || {};
        const gt = (typeof ground_truth === 'object' && ground_truth !== null) ? ground_truth : undefined;

        const entry = await markHumanReviewed(entryId, userId, gt);
        return res.json({ success: true, entry });
    } catch (err: any) {
        console.error('[DatasetController] review error:', err?.message);
        if (err.message === 'Entry not found') return res.status(404).json({ error: 'Entry not found' });
        return res.status(500).json({ error: 'Review failed' });
    }
}

/* ── GET /api/dataset/proof/:id ──────────────────────────── */
export async function getProof(req: Request, res: Response) {
    try {
        const userId = (req as any).user?.id;
        if (!userId) return res.status(401).json({ error: 'Unauthorized' });

        const entryId = req.params.id as string;
        if (!entryId) return res.status(400).json({ error: 'Entry ID required' });
        if (!isUuid(entryId)) return res.status(400).json({ error: 'Invalid entry ID', code: 'INVALID_ENTRY_ID' });

        const proof = await getAuditProof(entryId, userId);
        if (!proof) return res.status(404).json({ error: 'Audit proof not found' });
        return res.json({ success: true, proof });
    } catch (err: any) {
        console.error('[DatasetController] getProof error:', err?.message);
        return res.status(500).json({ error: 'Failed to fetch proof' });
    }
}

/* ── DELETE /api/dataset/entries/:id ─────────────────────── */
export async function removeEntry(req: Request, res: Response) {
    try {
        const userId = (req as any).user?.id;
        if (!userId) return res.status(401).json({ error: 'Unauthorized' });

        const entryId = req.params.id as string;
        if (!entryId) return res.status(400).json({ error: 'Entry ID required' });
        if (!isUuid(entryId)) return res.status(400).json({ error: 'Invalid entry ID', code: 'INVALID_ENTRY_ID' });

        const deleted = await deleteEntry(entryId, userId);
        if (!deleted) return res.status(404).json({ error: 'Entry not found' });
        return res.json({ success: true });
    } catch (err: any) {
        console.error('[DatasetController] removeEntry error:', err?.message);
        return res.status(500).json({ error: 'Delete failed' });
    }
}
/* ── GET /api/dataset/visibility/heat ─────────────────────────── */
export async function getHeatIndex(req: Request, res: Response) {
    try {
        const userId = (req as any).user?.id;
        if (!userId) return res.status(401).json({ error: 'Unauthorized' });

        const vertical = String(req.query.vertical || '').trim() as DatasetVertical | '';
        const heat = await getVisibilityHeatIndex(
            userId,
            vertical && VALID_VERTICALS.has(vertical) ? vertical as DatasetVertical : undefined,
        );
        return res.json({ success: true, heat, count: heat.length });
    } catch (err: any) {
        console.error('[DatasetController] getHeatIndex error:', err?.message);
        return res.status(500).json({ error: 'Heat index unavailable' });
    }
}

/* ── GET /api/dataset/visibility/stream (SSE) ──────────────────── */
export async function streamHeatIndex(req: Request, res: Response) {
    const userId = (req as any).user?.id;
    if (!userId) { res.status(401).end(); return; }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');   // Nginx: disable proxy buffering
    res.flushHeaders();

    const vertical = String(req.query.vertical || '').trim() as DatasetVertical | '';
    const resolvedVertical = vertical && VALID_VERTICALS.has(vertical)
        ? vertical as DatasetVertical
        : undefined;

    const sendFrame = async () => {
        try {
            const heat = await getVisibilityHeatIndex(userId, resolvedVertical);
            res.write(`event: heat\ndata: ${JSON.stringify(heat)}\n\n`);
        } catch {
            res.write(`event: error\ndata: {"msg":"heat index error"}\n\n`);
        }
    };

    // Initial frame immediately
    await sendFrame();

    // Push every 8 seconds, dataset visibility is a slow-moving signal
    const interval = setInterval(sendFrame, 8_000);

    req.on('close', () => {
        clearInterval(interval);
        res.end();
    });
}

/* ── POST /api/dataset/visibility/record (internal service endpoint) ──── */
export async function recordVisibilityObservationEndpoint(req: Request, res: Response) {
    try {
        const body = req.body as Record<string, unknown>;
        const entryId = String(body.entryId || '');
        const userId = String(body.userId || '');
        if (!entryId || !userId) return res.status(400).json({ error: 'entryId and userId required' });

        const visibilityScore = Number(body.visibilityScore) || 0;
        const driftIndex = Number(body.driftIndex) || 0;
        const adwinWindowSize = Number.isFinite(Number(body.adwinWindowSize)) ? Number(body.adwinWindowSize) : undefined;
        const adwinMean = Number.isFinite(Number(body.adwinMean)) ? Number(body.adwinMean) : undefined;
        const lastAdwinDriftAt = body.lastAdwinDriftAt ? String(body.lastAdwinDriftAt) : undefined;
        const driftType = body.driftType === 'abrupt' || body.driftType === 'gradual' || body.driftType === 'none'
            ? body.driftType as 'none' | 'abrupt' | 'gradual'
            : undefined;
        const semanticDriftIndex = Number.isFinite(Number(body.semanticDriftIndex)) ? Number(body.semanticDriftIndex) : undefined;
        const bragConfidence = Number(body.bragConfidence) || 0;
        const querySource = String(body.querySource || '');
        const url = String(body.url || querySource);
        const modelId = body.modelId ? String(body.modelId) : undefined;
        const supervisorRunId = body.supervisorRunId ? String(body.supervisorRunId) : undefined;

        if (!getDatasetVisibilityQueue()) {
            return res.status(503).json({
                error: 'dataset visibility queue unavailable',
                code: 'QUEUE_UNAVAILABLE',
            });
        }

        const citation = body.citation as Record<string, unknown> | undefined;
        await enqueueVisibilityObservation({
            entryId,
            userId,
            visibilityScore,
            driftIndex,
            adwinWindowSize,
            adwinMean,
            lastAdwinDriftAt,
            driftType,
            semanticDriftIndex,
            bragConfidence,
            querySource,
            url,
            modelId,
            supervisorRunId,
            citation: citation && typeof citation === 'object'
                ? {
                    retrievalEventId: String(citation.retrievalEventId || ''),
                    authorityWeight: Number(citation.authorityWeight) || bragConfidence,
                    vertical: citation.vertical ? String(citation.vertical) : undefined,
                }
                : undefined,
        });

        return res.json({ success: true, queued: true });
    } catch (err: any) {
        console.error('[DatasetController] recordVisibilityObservationEndpoint error:', err?.message);
        return res.status(500).json({ error: 'Failed to record visibility observation' });
    }
}