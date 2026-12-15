/**
 * graphRoutes.ts
 *
 * REST endpoints for the graph knowledge layer.
 *
 * GET  /api/graph/resolutions/:scanId       , fetch computed resolutions for a scan
 * POST /api/graph/resolve/:scanId           , manually trigger resolution engine for a scan
 * GET  /api/graph/export/:scanId            , JSON-LD @graph export for a scan
 * GET  /api/graph/relationships/:entity     , semantic relationship edges for an entity
 * POST /api/graph/feedback/:scanId          , manually trigger graph feedback loop
 * GET  /api/graph/visibility-events/:entity , VisibilityEvent ledger for an entity
 * GET  /api/graph/content-pages/:entity     , generated content pages for an entity
 */

import { Router } from 'express';
import type { Request, Response } from 'express';
import { authRequired } from '../middleware/authRequired.js';
import { searchGraphBySimilarity } from '../services/graphRagIndexer.js';
import { runResolution, getResolutionsForScan } from '../services/graphResolutionService.js';
import { buildGraphExport } from '../services/graphExportService.js';
import { getEntityRelationships } from '../services/entityRelationshipEngine.js';
import { getVisibilityEventsForEntity } from '../services/visibilityEventLedger.js';
import { getContentPagesForEntity } from '../services/contentExpansionEngine.js';
import { runGraphFeedbackLoop, isFeedbackLoopActive } from '../services/graphFeedbackLoop.js';
import { sanitizePromptInput } from '../utils/sanitize.js';
import {
  getConflictsForScan,
  getSubjectResolution,
} from '../services/knowledgeGraphRepository.js';
import { getPool, dbConfigured } from '../services/postgresql.js';
import { langsmithEnabled } from '../services/langsmithTrace.js';
import { userCanAccessAudit } from '../services/auditAccess.js';

const router = Router();

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Scan-scoped graph routes take either an audit id or a `scans.id`. A caller
 * may read or change a scan's graph only when they can access the audit it
 * belongs to (owner or workspace member). Before this check any signed-in
 * user could read, export, re-resolve or feed back into another tenant's scan.
 */
export async function userCanAccessScan(scanId: string, userId: string): Promise<boolean> {
  if (!userId || !UUID_RE.test(scanId)) return false;
  if (await userCanAccessAudit(scanId, userId)) return true;
  const { rows } = await getPool().query(`SELECT audit_id FROM scans WHERE id = $1 LIMIT 1`, [scanId]);
  const auditId = rows[0]?.audit_id ? String(rows[0].audit_id) : '';
  return auditId ? userCanAccessAudit(auditId, userId) : false;
}

/**
 * Entity-keyed graph tables (entity_relationships, visibility_events,
 * content_pages, claims) are shared across tenants and only carry scan_id.
 * Keep only rows from scans the caller can access; rows with no scan_id cannot
 * be attributed to an owner and are dropped.
 */
export async function filterRowsByScanAccess<T extends { scan_id?: string | null }>(
  rows: T[],
  userId: string,
): Promise<T[]> {
  if (!userId || rows.length === 0) return [];
  const allowed = new Map<string, boolean>();
  for (const row of rows) {
    const scanId = row.scan_id ? String(row.scan_id) : '';
    if (scanId && !allowed.has(scanId)) {
      allowed.set(scanId, await userCanAccessScan(scanId, userId));
    }
  }
  return rows.filter((row) => Boolean(row.scan_id && allowed.get(String(row.scan_id))));
}

async function denyUnlessScanAccess(req: Request, res: Response, scanId: string): Promise<boolean> {
  const userId = String((req as any).user?.id || '');
  if (!userId) {
    res.status(401).json({ error: 'Unauthorized' });
    return true;
  }
  if (!(await userCanAccessScan(scanId, userId))) {
    res.status(404).json({ error: 'Scan not found' });
    return true;
  }
  return false;
}

/**
 * GET /api/graph/pipeline-status/:auditId
 *
 * Returns the current LangGraph pipeline stage, progress, and a direct
 * LangSmith trace URL for signal/agency/scorefix users.
 * Used by the GraphProvenancePage to show real-time pipeline state.
 */
router.get('/pipeline-status/:auditId', authRequired, async (req: Request, res: Response) => {
  const auditId = Array.isArray(req.params.auditId) ? req.params.auditId[0] : req.params.auditId;
  if (!auditId) return res.status(400).json({ error: 'auditId required' });
  try {
    const userId = String((req as any).user?.id || '');
    if (!userId) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const canAccess = await userCanAccessAudit(auditId, userId);
    if (!canAccess) {
      return res.status(404).json({ error: 'Audit not found' });
    }

    const pool = getPool();
    const { rows } = await pool.query(
      `SELECT
         id,
         status,
         result->>'pipeline_stage'     AS pipeline_stage,
         (result->>'pipeline_progress')::int AS pipeline_progress,
         result->>'pipeline_meta'      AS pipeline_meta,
         result->'stage_timings'       AS stage_timings,
         result->>'langgraph_run'      AS langgraph_run,
         (result->>'graph_nodes')::int AS graph_nodes,
         (result->>'graph_edges')::int AS graph_edges,
         result->>'ai_insight'         AS ai_insight,
         visibility_score,
         created_at,
         updated_at
       FROM audits
       WHERE id = $1
       LIMIT 1`,
      [auditId],
    );
    if (!rows[0]) return res.status(404).json({ error: 'Audit not found' });

    const r = rows[0];
    const langsmithProject = process.env.LANGCHAIN_PROJECT || 'aivis';
    const langsmithUrl = langsmithEnabled
      ? `https://smith.langchain.com/o/default/projects/p/${encodeURIComponent(langsmithProject)}/runs?filter=eq(name,"audit:score")&tags=${encodeURIComponent(String(auditId))}`
      : null;

    return res.json({
      auditId,
      status: r.status,
      pipelineStage: r.pipeline_stage ?? null,
      pipelineProgress: r.pipeline_progress ?? null,
      isLangGraphRun: r.langgraph_run === 'true',
      langsmithEnabled,
      langsmithUrl,
      graphNodes: r.graph_nodes ?? 0,
      graphEdges: r.graph_edges ?? 0,
      aiInsight: r.ai_insight ?? null,
      visibilityScore: r.visibility_score ?? null,
      stageTimings: r.stage_timings ? JSON.parse(r.stage_timings as string) : {},
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    });
  } catch (err: any) {
    console.error('[graphRoutes] pipeline-status error:', err?.message);
    return res.status(500).json({ error: 'Failed to fetch pipeline status' });
  }
});

/**
 * GET /api/graph/resolutions/:scanId
 *
 * Returns the computed resolution candidates for every cluster in a scan.
 * Ordered by predicate → probability DESC.
 */
router.get(
  '/resolutions/:scanId',
  authRequired,
  async (req: Request, res: Response): Promise<void> => {
    const { scanId } = req.params as { scanId: string };

    if (!scanId || typeof scanId !== 'string') {
      res.status(400).json({ error: 'Invalid scanId' });
      return;
    }

    try {
      if (await denyUnlessScanAccess(req, res, scanId)) return;
      const resolutions = await getResolutionsForScan(scanId);
      res.json({ scanId, resolutions, count: resolutions.length });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Resolution read failed';
      console.error('[graphRoutes] GET resolutions failed:', msg);
      res.status(500).json({ error: 'Failed to fetch resolutions' });
    }
  },
);

/**
 * POST /api/graph/resolve/:scanId
 *
 * Manually runs (or re-runs) the resolution engine for a scan.
 * Idempotent, deletes and rewrites resolution rows.
 */
router.post(
  '/resolve/:scanId',
  authRequired,
  async (req: Request, res: Response): Promise<void> => {
    const { scanId } = req.params as { scanId: string };

    if (!scanId || typeof scanId !== 'string') {
      res.status(400).json({ error: 'Invalid scanId' });
      return;
    }

    try {
      if (await denyUnlessScanAccess(req, res, scanId)) return;
      const result = await runResolution({ scanId });
      res.json(result);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Resolution failed';
      console.error('[graphRoutes] POST resolve failed:', msg);
      res.status(500).json({ error: 'Resolution run failed' });
    }
  },
);

/**
 * GET /api/graph/export/:scanId
 *
 * Returns a JSON-LD @graph document for all entities, relationships,
 * visibility events, and content pages tied to a scan.
 * Used by LLM crawlers and structured data consumers.
 */
router.get(
  '/export/:scanId',
  authRequired,
  async (req: Request, res: Response): Promise<void> => {
    const { scanId } = req.params as { scanId: string };

    if (!scanId || typeof scanId !== 'string' || scanId.length > 100) {
      res.status(400).json({ error: 'Invalid scanId' });
      return;
    }

    try {
      if (await denyUnlessScanAccess(req, res, scanId)) return;
      const graph = await buildGraphExport(scanId);
      res.setHeader('Content-Type', 'application/ld+json');
      res.json(graph);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Graph export failed';
      console.error('[graphRoutes] GET export failed:', msg);
      res.status(500).json({ error: 'Graph export failed' });
    }
  },
);

/**
 * GET /api/graph/relationships/:entity
 *
 * Returns semantic relationship edges for a canonical entity name.
 * Optional ?types= query param filters by relationship type(s).
 */
router.get(
  '/relationships/:entity',
  authRequired,
  async (req: Request, res: Response): Promise<void> => {
    const entity = sanitizePromptInput(String(req.params.entity || '')).slice(0, 300);
    if (!entity) {
      res.status(400).json({ error: 'Invalid entity' });
      return;
    }

    const rawTypes = req.query.types;
    const types = rawTypes
      ? String(rawTypes).split(',').map((t) => t.trim()).filter(Boolean)
      : undefined;

    try {
      const userId = String((req as any).user?.id || '');
      const relationships = await filterRowsByScanAccess(
        await getEntityRelationships(entity, types as any),
        userId,
      );
      res.json({ entity, relationships, count: relationships.length });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Relationship fetch failed';
      console.error('[graphRoutes] GET relationships failed:', msg);
      res.status(500).json({ error: 'Relationship fetch failed' });
    }
  },
);

/**
 * GET /api/graph/visibility-events/:entity
 *
 * Returns VisibilityEvent ledger entries for an entity.
 * Optional ?limit= controls result count (max 500).
 */
router.get(
  '/visibility-events/:entity',
  authRequired,
  async (req: Request, res: Response): Promise<void> => {
    const entity = sanitizePromptInput(String(req.params.entity || '')).slice(0, 300);
    if (!entity) {
      res.status(400).json({ error: 'Invalid entity' });
      return;
    }

    const rawLimit = parseInt(String(req.query.limit || '100'), 10);
    const limit = isNaN(rawLimit) ? 100 : Math.min(Math.max(1, rawLimit), 500);

    try {
      const userId = String((req as any).user?.id || '');
      const events = await filterRowsByScanAccess(
        await getVisibilityEventsForEntity(entity, limit),
        userId,
      );
      res.json({ entity, events, count: events.length });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Visibility events fetch failed';
      console.error('[graphRoutes] GET visibility-events failed:', msg);
      res.status(500).json({ error: 'Visibility events fetch failed' });
    }
  },
);

/**
 * GET /api/graph/content-pages/:entity
 *
 * Returns all auto-generated content pages for an entity.
 */
router.get(
  '/content-pages/:entity',
  authRequired,
  async (req: Request, res: Response): Promise<void> => {
    const entity = sanitizePromptInput(String(req.params.entity || '')).slice(0, 300);
    if (!entity) {
      res.status(400).json({ error: 'Invalid entity' });
      return;
    }

    try {
      const userId = String((req as any).user?.id || '');
      const pages = await filterRowsByScanAccess(await getContentPagesForEntity(entity), userId);
      res.json({ entity, pages, count: pages.length });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Content pages fetch failed';
      console.error('[graphRoutes] GET content-pages failed:', msg);
      res.status(500).json({ error: 'Content pages fetch failed' });
    }
  },
);

/**
 * POST /api/graph/feedback/:scanId
 *
 * Manually triggers (or re-triggers) the graph expansion feedback loop
 * for a completed scan. Idempotent, re-entrant calls for the same
 * scan_id are rejected with 409.
 *
 * Body (all optional):
 *   entity          string    , primary entity name
 *   evidence_url    string    , source URL
 *   competitors     string[]  , competitor names
 *   topics          string[]  , topic clusters
 *   failure_topics  string[]  , topics where entity is absent
 */
router.post(
  '/feedback/:scanId',
  authRequired,
  async (req: Request, res: Response): Promise<void> => {
    const { scanId } = req.params as { scanId: string };

    if (!scanId || typeof scanId !== 'string' || scanId.length > 100) {
      res.status(400).json({ error: 'Invalid scanId' });
      return;
    }

    if (await denyUnlessScanAccess(req, res, scanId)) return;

    if (isFeedbackLoopActive(scanId)) {
      res.status(409).json({ error: 'Feedback loop already running for this scan_id' });
      return;
    }

    const entity = sanitizePromptInput(String(req.body?.entity || '')).slice(0, 300);
    const evidence_url = String(req.body?.evidence_url || '').slice(0, 2000);
    const competitors: string[] = Array.isArray(req.body?.competitors)
      ? req.body.competitors.map((c: unknown) => sanitizePromptInput(String(c)).slice(0, 200)).filter(Boolean)
      : [];
    const topics: string[] = Array.isArray(req.body?.topics)
      ? req.body.topics.map((t: unknown) => String(t).slice(0, 200)).filter(Boolean)
      : [];
    const failure_topics: string[] = Array.isArray(req.body?.failure_topics)
      ? req.body.failure_topics.map((t: unknown) => String(t).slice(0, 200)).filter(Boolean)
      : [];

    if (!entity) {
      res.status(400).json({ error: 'entity is required' });
      return;
    }

    try {
      // Run async, return 202 immediately and let caller poll
      const resultPromise = runGraphFeedbackLoop({
        scan_id: scanId,
        entity,
        evidence_url,
        competitors,
        topics,
        failure_topics,
      });

      // For small feedback runs, await with a 10s timeout and return inline
      const INLINE_TIMEOUT_MS = 10_000;
      const timeoutPromise = new Promise<null>((resolve) =>
        setTimeout(() => resolve(null), INLINE_TIMEOUT_MS),
      );

      const winner = await Promise.race([resultPromise, timeoutPromise]);

      if (winner) {
        res.json({ scan_id: scanId, status: 'complete', result: winner });
      } else {
        // Still running, return 202
        res.status(202).json({
          scan_id: scanId,
          status: 'running',
          message: 'Graph feedback loop is running. Check /api/graph/content-pages/:entity for results.',
        });
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Feedback loop failed';
      console.error('[graphRoutes] POST feedback failed:', msg);
      res.status(500).json({ error: 'Feedback loop failed' });
    }
  },
);

/**
 * GET /api/graph/conflicts/:scanId
 *
 * Returns claims from a scan whose confidence falls below the conflict floor (0.5).
 * Ordered by confidence ASC so the weakest signals appear first.
 * Useful for manual triage and fix-plan targeting.
 */
router.get(
  '/conflicts/:scanId',
  authRequired,
  async (req: Request, res: Response): Promise<void> => {
    const { scanId } = req.params as { scanId: string };

    if (!scanId || typeof scanId !== 'string' || scanId.length > 100) {
      res.status(400).json({ error: 'Invalid scanId' });
      return;
    }

    try {
      if (await denyUnlessScanAccess(req, res, scanId)) return;
      const conflicts = await getConflictsForScan(scanId);
      res.json({ scanId, conflicts, count: conflicts.length });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Conflict fetch failed';
      console.error('[graphRoutes] GET conflicts failed:', msg);
      res.status(500).json({ error: 'Failed to fetch conflicts' });
    }
  },
);

/**
 * GET /api/graph/subject-resolution/:subjectId
 *
 * Returns the full resolution state for a subject + predicate pair.
 * Required query param: ?predicate=<predicate>
 *
 * Returns 404 when no cluster exists for the given key.
 */
router.get(
  '/subject-resolution/:subjectId',
  authRequired,
  async (req: Request, res: Response): Promise<void> => {
    const { subjectId } = req.params as { subjectId: string };
    const predicate = sanitizePromptInput(String(req.query.predicate || '')).slice(0, 200);

    if (!subjectId || typeof subjectId !== 'string' || subjectId.length > 100) {
      res.status(400).json({ error: 'Invalid subjectId' });
      return;
    }
    if (!predicate) {
      res.status(400).json({ error: 'predicate query parameter is required' });
      return;
    }

    try {
      // claim_clusters aggregate claims across scans; only answer for a subject
      // the caller has at least one contributing scan for.
      const userId = String((req as any).user?.id || '');
      const contributing = await getPool().query<{ scan_id: string | null }>(
        `SELECT DISTINCT scan_id FROM claims WHERE subject_id = $1 AND scan_id IS NOT NULL LIMIT 50`,
        [subjectId],
      );
      const visible = await filterRowsByScanAccess(contributing.rows, userId);
      if (visible.length === 0) {
        res.status(404).json({ error: 'No cluster found for subject + predicate' });
        return;
      }
      const resolution = await getSubjectResolution(subjectId, predicate);
      if (!resolution) {
        res.status(404).json({ error: 'No cluster found for subject + predicate' });
        return;
      }
      res.json(resolution);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Resolution fetch failed';
      console.error('[graphRoutes] GET subject-resolution failed:', msg);
      res.status(500).json({ error: 'Failed to fetch subject resolution' });
    }
  },
);

/**
 * GET /api/graph/audit/:auditId
 *
 * The evidence-bound GraphRAG provenance graph for one audit: every extracted
 * entity node + relationship edge, each resolved to its citation_ledger receipt
 * (evidence_hash + raw_evidence + extracted_signal). This is the user-facing
 * payoff of the Cite Ledger. Ownership-gated. Returns an empty graph (never mock
 * data) when the indexer has not run for the audit.
 */
router.get(
  '/audit/:auditId',
  authRequired,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const auditId = String((req.params as { auditId: string }).auditId || '').trim();
      const userId = String((req as any).user?.id || '');
      if (!auditId) {
        res.status(400).json({ success: false, error: 'auditId required' });
        return;
      }
      if (!dbConfigured) {
        res.json({ success: true, data: { auditId, nodes: [], edges: [], summary: { nodeCount: 0, edgeCount: 0, citeCount: 0, typeCounts: {}, indexed: false } } });
        return;
      }

      const pool = getPool();
      const canAccess = await userCanAccessAudit(auditId, userId);
      if (!canAccess) {
        res.status(404).json({ success: false, error: 'Audit not found' });
        return;
      }

      const { rows: nodeRows } = await pool.query(
        `SELECT gn.id::text AS id, gn.node_type, gn.label, gn.properties,
                cl.id::text AS cite_id, cl.source_type, cl.raw_evidence,
                cl.extracted_signal, cl.evidence_hash AS cite_hash
           FROM graph_nodes gn
           JOIN citation_ledger cl ON cl.id = gn.cite_ledger_id
           JOIN scan_runs sr ON sr.id = cl.scan_id
          WHERE sr.audit_id = $1 OR sr.id = $1
          ORDER BY gn.node_type, gn.label
          LIMIT 500`,
        [auditId],
      ).catch(() => ({ rows: [] as any[] }));

      const { rows: edgeRows } = await pool.query(
        `SELECT ge.source_node_id::text AS source, ge.target_node_id::text AS target,
                ge.edge_type, ge.weight, ge.evidence_hash
           FROM graph_edges ge
           JOIN citation_ledger cl ON cl.id = ge.cite_ledger_id
           JOIN scan_runs sr ON sr.id = cl.scan_id
          WHERE sr.audit_id = $1 OR sr.id = $1
          LIMIT 1000`,
        [auditId],
      ).catch(() => ({ rows: [] as any[] }));

      const nodes = (nodeRows as any[]).map((r) => ({
        id: r.id,
        type: String(r.node_type),
        label: String(r.label),
        properties: r.properties || {},
        cite: {
          id: r.cite_id,
          source_type: r.source_type,
          evidence_hash: r.cite_hash,
          raw_evidence: String(r.raw_evidence || '').slice(0, 600),
          extracted_signal: r.extracted_signal ?? null,
        },
      }));
      const edges = (edgeRows as any[]).map((r) => ({
        source: String(r.source),
        target: String(r.target),
        type: String(r.edge_type),
        weight: Number(r.weight || 1),
        evidence_hash: r.evidence_hash || null,
      }));

      // Communities (Leiden/label-propagation clusters) for this audit.
      const { rows: commRows } = await pool.query(
        `SELECT gc.id::text AS id, gc.community_key, gc.summary, gc.node_count, gc.evidence_hashes,
                array_agg(gcm.node_id::text) AS member_node_ids
           FROM graph_communities gc
           JOIN graph_community_membership gcm ON gcm.community_id = gc.id
          WHERE gc.community_key LIKE $1
          GROUP BY gc.id
          ORDER BY gc.node_count DESC
          LIMIT 50`,
        [`${auditId}:%`],
      ).catch(() => ({ rows: [] as any[] }));

      const communities = (commRows as any[]).map((r) => ({
        id: r.id,
        summary: r.summary || null,
        nodeCount: Number(r.node_count || 0),
        evidenceHashes: Array.isArray(r.evidence_hashes) ? r.evidence_hashes : [],
        memberNodeIds: Array.isArray(r.member_node_ids) ? r.member_node_ids.map(String) : [],
      }));

      const typeCounts: Record<string, number> = {};
      for (const n of nodes) typeCounts[n.type] = (typeCounts[n.type] || 0) + 1;
      const citeCount = new Set(nodes.map((n) => n.cite.id)).size;

      res.json({
        success: true,
        data: {
          auditId,
          nodes,
          edges,
          communities,
          summary: { nodeCount: nodes.length, edgeCount: edges.length, citeCount, communityCount: communities.length, typeCounts, indexed: nodes.length > 0 },
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Graph fetch failed';
      console.error('[graphRoutes] GET audit provenance failed:', msg);
      res.status(500).json({ success: false, error: 'Failed to load provenance graph' });
    }
  },
);

/**
 * GET /api/graph/search?q=...&auditId=...&limit=10
 *
 * Semantic vector retrieval over the cite-bound knowledge graph. Embeds the query
 * and returns the nearest graph nodes by cosine similarity, each resolved to its
 * citation_ledger receipt. This is the retrieval half of Native Postgres GraphRAG
 * (vector search over graph_nodes.embedding), optionally scoped to one audit.
 */
router.get(
  '/search',
  authRequired,
  async (req: Request, res: Response): Promise<void> => {
    try {
      const q = String((req.query.q || req.query.query || '')).trim();
      const auditId = String(req.query.auditId || '').trim() || undefined;
      const limit = Math.min(50, Math.max(1, Number(req.query.limit || 10)));
      if (!q) {
        res.status(400).json({ success: false, error: 'q (query) required' });
        return;
      }
      if (!dbConfigured) {
        res.json({ success: true, data: { query: q, hits: [] } });
        return;
      }
      // graph_nodes holds every tenant's audit graph. An unscoped search would
      // return other customers' entities, so the search must name an audit the
      // caller can access.
      if (!auditId) {
        res.status(400).json({ success: false, error: 'auditId required' });
        return;
      }
      if (await denyUnlessScanAccess(req, res, auditId)) return;
      const hits = await searchGraphBySimilarity(q, { auditId, limit });
      res.json({ success: true, data: { query: q, auditId: auditId || null, count: hits.length, hits } });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Graph search failed';
      console.error('[graphRoutes] GET /search failed:', msg);
      res.status(500).json({ success: false, error: 'Graph semantic search failed' });
    }
  },
);

export default router;
