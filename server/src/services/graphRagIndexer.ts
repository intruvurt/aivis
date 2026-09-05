/**
 * graphRagIndexer.ts, native Postgres GraphRAG indexing (evidence-bound).
 *
 * For a completed audit, extracts a knowledge graph (nodes + edges) STRICTLY
 * from that audit's cite-ledger rows and persists it into the graph_* tables.
 *
 * Hard-bind guarantee: every node/edge is written with cite_ledger_id (FK ->
 * citation_ledger.id) and evidence_hash. Any extracted element whose
 * evidence_id does not resolve to a real cite row for this audit is REJECTED,
 * never inserted, so the graph can never contain unprovenanced data.
 *
 * High-class tiers (signal/agency/scorefix) run extraction on the real
 * first-party Anthropic API (ANTHROPIC_API_KEY) when available; all other tiers
 * use the OpenRouter chain. Embeddings + Leiden community detection are layered
 * in subsequent increments.
 */

import { getPool } from './postgresql.js';
import { renderPrompt } from './promptRegistry.js';
import { callAIProvider, aiModels, isHighClassTier } from './aiProviders.js';
import { embedText } from './embeddingService.js';
import {
  anthropicNativePrompt,
  hasNativeAnthropic,
  nativeAnthropicModelId,
} from '../config/aiProviders.js';

const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
const MAX_CITE_ROWS = 200;

const ALLOWED_NODE_TYPES = new Set(['brand', 'entity', 'page', 'topic', 'claim']);
const ALLOWED_EDGE_TYPES = new Set([
  'mentions',
  'cites',
  'about',
  'offers',
  'competes_with',
  'similar_to',
  'part_of',
]);

type ExtractedNode = { type?: string; label?: string; evidence_id?: string; confidence?: number };
type ExtractedEdge = {
  source?: string;
  target?: string;
  type?: string;
  evidence_id?: string;
  weight?: number;
};

type CiteRow = {
  id: string;
  evidence_hash: string;
  raw_evidence: string | null;
  extracted_signal: string | null;
  source_type: string | null;
};

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./i, '');
  } catch {
    return url;
  }
}

function normLabel(s: string): string {
  return String(s || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function clamp01(value: unknown, fallback = 0): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1, n));
}

/** Tolerant JSON parse: strips code fences / prose around the JSON object. */
function tolerantParse(raw: string): { nodes?: ExtractedNode[]; edges?: ExtractedEdge[] } | null {
  if (!raw) return null;
  let s = String(raw).trim().replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```\s*$/i, '').trim();
  try {
    return JSON.parse(s);
  } catch {
    const start = s.indexOf('{');
    const end = s.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(s.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function runExtraction(prompt: string, tier?: string): Promise<string> {
  // High-class tiers use the real Anthropic API directly; everyone else uses
  // the guardrail-safe OpenRouter chain (gemini-flash-lite).
  if (isHighClassTier(tier) && hasNativeAnthropic()) {
    return anthropicNativePrompt(
      prompt,
      nativeAnthropicModelId(aiModels.fallback), // claude-sonnet-4-5: reliable JSON extraction
      4000,
      undefined,
      0.1,
      30_000,
    );
  }
  return callAIProvider({
    provider: 'openrouter',
    model: aiModels.gemini, // google/gemini-2.5-flash-lite
    prompt,
    apiKey: process.env.OPENROUTER_API_KEY || '',
    endpoint: OPENROUTER_ENDPOINT,
    opts: { max_tokens: 4000, temperature: 0.1, timeoutMs: 30_000, retryOnTimeout: true },
  });
}

export interface IndexAuditGraphOptions {
  auditRunId: string;
  scanId?: string | null;
  url: string;
  brandName?: string;
  tier?: string;
  contentSnippet?: string;
  knownTopics?: string[];
}

export interface IndexAuditGraphResult {
  nodes: number;
  edges: number;
  rejected: number;
  citeRows: number;
  source: 'anthropic_native' | 'openrouter' | 'none';
  /** Count of nodes that received a semantic vector(1536) embedding. */
  embedded?: number;
  /** Set by the worker on completion; 'ok' | 'empty_graph' | 'community_failed'. */
  product_status?: 'ok' | 'empty_graph' | 'community_failed';
}

/**
 * Build and persist the evidence-bound knowledge graph for one audit.
 * Idempotent: re-running upserts via the (cite_ledger_id, node_type, norm_label)
 * and (source, target, edge_type) dedup indexes.
 */
export async function indexAuditGraph(
  opts: IndexAuditGraphOptions,
): Promise<IndexAuditGraphResult> {
  const pool = getPool();

  // 1. Load this audit's cite-ledger rows, the ONLY admissible evidence.
  const { rows: citeRows } = await pool.query<CiteRow>(
    `SELECT cl.id, cl.evidence_hash, cl.raw_evidence, cl.extracted_signal, cl.source_type
       FROM citation_ledger cl
       JOIN scan_runs sr ON sr.id = cl.scan_id
      WHERE sr.audit_id = $1 OR sr.id = $1
      ORDER BY cl.created_at ASC
      LIMIT ${MAX_CITE_ROWS}`,
    [opts.auditRunId],
  );

  if (citeRows.length === 0) {
    return { nodes: 0, edges: 0, rejected: 0, citeRows: 0, source: 'none' };
  }

  // 2. Build the [ev_*] evidence block + an id→cite map for hard-bind resolution.
  const evMap = new Map<string, { id: string; evidence_hash: string }>();
  const evLines: string[] = [];
  citeRows.forEach((r, i) => {
    if (!r.evidence_hash) return; // cannot hard-bind without a hash
    const evId = `ev_${i + 1}`;
    evMap.set(evId, { id: r.id, evidence_hash: r.evidence_hash });
    evLines.push(
      `[${evId}] (${r.source_type || 'unknown'}) ${String(r.extracted_signal || '').slice(0, 120)} :: ${String(r.raw_evidence || '').slice(0, 240)}`,
    );
  });
  if (evMap.size === 0) {
    return { nodes: 0, edges: 0, rejected: 0, citeRows: citeRows.length, source: 'none' };
  }

  // 3. Render the forensic extraction prompt and run it.
  const { prompt } = renderPrompt('graphrag.entity_extraction', {
    url: opts.url,
    domain: hostOf(opts.url),
    brandName: opts.brandName || hostOf(opts.url),
    evidenceBlock: evLines.join('\n'),
    contentSnippet: String(opts.contentSnippet || '').slice(0, 4000),
    knownTopics: opts.knownTopics,
  });

  const usedNative = isHighClassTier(opts.tier) && hasNativeAnthropic();
  let raw: string;
  try {
    raw = await runExtraction(prompt, opts.tier);
  } catch (err: any) {
    console.warn(`[graphRagIndexer] extraction failed for ${opts.url}: ${err?.message || err}`);
    return {
      nodes: 0,
      edges: 0,
      rejected: 0,
      citeRows: citeRows.length,
      source: usedNative ? 'anthropic_native' : 'openrouter',
    };
  }

  const parsed = tolerantParse(raw);
  const nodes: ExtractedNode[] = Array.isArray(parsed?.nodes) ? parsed!.nodes! : [];
  const edges: ExtractedEdge[] = Array.isArray(parsed?.edges) ? parsed!.edges! : [];

  // 4. Upsert nodes, reject any whose evidence_id does not resolve (hard-bind).
  const nodeIdByNorm = new Map<string, number>();
  const embedTargets: Array<{ id: number; text: string }> = [];
  let nodeCount = 0;
  let rejected = 0;

  for (const n of nodes) {
    const type = String(n?.type || '').toLowerCase().trim();
    if (!ALLOWED_NODE_TYPES.has(type)) {
      rejected += 1;
      continue;
    }
    const cite = evMap.get(String(n?.evidence_id || ''));
    if (!cite) {
      rejected += 1; // unprovenanced, never insert
      continue;
    }
    const label = String(n?.label || '').trim();
    if (!label) {
      rejected += 1;
      continue;
    }
    const nl = normLabel(label);
    try {
      const { rows } = await pool.query<{ id: string }>(
        // Race-safe: the parent citation_ledger row can be removed by the 6h
        // cleanup (ON DELETE CASCADE) between evMap read and this insert. Guarding
        // with WHERE EXISTS makes the insert a no-op instead of throwing an FK
        // violation (which Postgres logs even though we catch it app-side).
        `INSERT INTO graph_nodes (cite_ledger_id, evidence_hash, scan_id, node_type, label, norm_label, properties)
         SELECT $1, $2, $3, $4, $5, $6, $7::jsonb
         WHERE EXISTS (SELECT 1 FROM citation_ledger WHERE id = $1)
         ON CONFLICT (cite_ledger_id, node_type, norm_label)
         DO UPDATE SET label = EXCLUDED.label
         RETURNING id`,
        [
          cite.id,
          cite.evidence_hash,
          opts.scanId || null,
          type,
          label,
          nl,
          JSON.stringify({ confidence: clamp01(n?.confidence, 0.5) }),
        ],
      );
      const id = rows[0]?.id ? Number(rows[0].id) : null;
      if (id) {
        nodeIdByNorm.set(nl, id);
        nodeCount += 1;
        // Text for semantic embedding: type + label + cite signal (bounded).
        embedTargets.push({ id, text: `${type}: ${label} :: ${String(cite.evidence_hash || '').slice(0, 12)}` });
      }
    } catch (err: any) {
      console.warn(`[graphRagIndexer] node upsert failed (${label}): ${err?.message || err}`);
    }
  }

  // 5. Upsert edges, both endpoints must resolve to inserted nodes, and the
  //    edge itself must carry a resolvable evidence_id.
  let edgeCount = 0;
  for (const e of edges) {
    const type = String(e?.type || '').toLowerCase().trim();
    if (!ALLOWED_EDGE_TYPES.has(type)) {
      rejected += 1;
      continue;
    }
    const cite = evMap.get(String(e?.evidence_id || ''));
    if (!cite) {
      rejected += 1;
      continue;
    }
    const sId = nodeIdByNorm.get(normLabel(String(e?.source || '')));
    const tId = nodeIdByNorm.get(normLabel(String(e?.target || '')));
    if (!sId || !tId || sId === tId) {
      rejected += 1;
      continue;
    }
    try {
      await pool.query(
        // Race-safe (see graph_nodes above): skip if the citation_ledger parent
        // was removed between read and write rather than throwing an FK violation.
        `INSERT INTO graph_edges (cite_ledger_id, evidence_hash, source_node_id, target_node_id, edge_type, weight, properties)
         SELECT $1, $2, $3, $4, $5, $6, '{}'::jsonb
         WHERE EXISTS (SELECT 1 FROM citation_ledger WHERE id = $1)
         ON CONFLICT (source_node_id, target_node_id, edge_type)
         DO UPDATE SET weight = EXCLUDED.weight`,
        [cite.id, cite.evidence_hash, sId, tId, type, typeof e?.weight === 'number' ? clamp01(e.weight, 1) : 1.0],
      );
      edgeCount += 1;
    } catch (err: any) {
      console.warn(`[graphRagIndexer] edge upsert failed: ${err?.message || err}`);
    }
  }

  // 6. Semantic embeddings, write a vector(1536) per node so the graph supports
  //    real vector retrieval (not just relational traversal). Best-effort and
  //    non-fatal: embedText falls back to a deterministic local vector when no
  //    embedding key is set, and pgvector may be absent on some hosts.
  let embedded = 0;
  if (GRAPH_EMBEDDINGS_ENABLED && embedTargets.length > 0) {
    embedded = await embedGraphNodes(pool, embedTargets).catch((err: any) => {
      console.warn(`[graphRagIndexer] node embedding skipped (non-fatal): ${err?.message || err}`);
      return 0;
    });
  }

  const result: IndexAuditGraphResult = {
    nodes: nodeCount,
    edges: edgeCount,
    rejected,
    citeRows: citeRows.length,
    source: usedNative ? 'anthropic_native' : 'openrouter',
    embedded,
  };
  console.log(
    '[graphRagIndexer]',
    JSON.stringify({ auditRunId: opts.auditRunId, url: opts.url, tier: opts.tier, ...result }),
  );
  return result;
}

export interface GraphSemanticHit {
  id: string;
  type: string;
  label: string;
  similarity: number; // 0..1 (cosine)
  cite: { id: string; source_type: string; evidence_hash: string; raw_evidence: string };
}

/**
 * Semantic vector retrieval over the cite-bound graph. Embeds the query and
 * returns the nearest graph_nodes by cosine distance, each resolved to its
 * citation_ledger receipt. Optionally scoped to one audit. This is the retrieval
 * half of "Native Postgres GraphRAG", proven, not schema-only.
 */
export async function searchGraphBySimilarity(
  query: string,
  opts: { auditId?: string; limit?: number } = {},
): Promise<GraphSemanticHit[]> {
  const q = String(query || '').trim();
  if (!q) return [];
  const pool = getPool();
  const limit = Math.min(50, Math.max(1, opts.limit || 10));
  const { embedding } = await embedText(q);
  if (!Array.isArray(embedding) || embedding.length === 0) return [];
  const vec = JSON.stringify(embedding);

  const scoped = Boolean(opts.auditId);
  const sql = `
    SELECT gn.id::text AS id, gn.node_type, gn.label,
           cl.id::text AS cite_id, cl.source_type, cl.raw_evidence, cl.evidence_hash,
           1 - (gn.embedding <=> $1::vector) AS similarity
      FROM graph_nodes gn
      JOIN citation_ledger cl ON cl.id = gn.cite_ledger_id
      ${scoped ? 'JOIN scan_runs sr ON sr.id = cl.scan_id' : ''}
     WHERE gn.embedding IS NOT NULL
       ${scoped ? 'AND (sr.audit_id = $3 OR sr.id = $3)' : ''}
     ORDER BY gn.embedding <=> $1::vector
     LIMIT $2`;
  const params: unknown[] = scoped ? [vec, limit, opts.auditId] : [vec, limit];

  try {
    const { rows } = await pool.query(sql, params);
    return (rows as any[]).map((r) => ({
      id: String(r.id),
      type: String(r.node_type),
      label: String(r.label),
      similarity: Number(Number(r.similarity ?? 0).toFixed(4)),
      cite: {
        id: String(r.cite_id),
        source_type: String(r.source_type || ''),
        evidence_hash: String(r.evidence_hash || ''),
        raw_evidence: String(r.raw_evidence || ''),
      },
    }));
  } catch (err: any) {
    console.warn(`[graphRagIndexer] semantic search unavailable (pgvector?): ${err?.message || err}`);
    return [];
  }
}

const GRAPH_EMBEDDINGS_ENABLED = String(process.env.GRAPH_EMBEDDINGS_ENABLED ?? 'true').toLowerCase() !== 'false';
const MAX_EMBED_NODES = Math.max(1, Number(process.env.GRAPH_EMBEDDINGS_MAX_NODES || 80));

/**
 * Embed (capped) graph nodes and write vector(1536) to graph_nodes.embedding.
 * Returns the number embedded. Never throws into the indexer.
 */
async function embedGraphNodes(
  pool: ReturnType<typeof getPool>,
  targets: Array<{ id: number; text: string }>,
): Promise<number> {
  const slice = targets.slice(0, MAX_EMBED_NODES);
  let written = 0;
  // Bounded concurrency so a large graph does not flood the embedding API.
  const CONCURRENCY = 5;
  for (let i = 0; i < slice.length; i += CONCURRENCY) {
    const batch = slice.slice(i, i + CONCURRENCY);
    await Promise.all(
      batch.map(async ({ id, text }) => {
        try {
          const { embedding } = await embedText(text);
          if (!Array.isArray(embedding) || embedding.length === 0) return;
          await pool.query(
            `UPDATE graph_nodes SET embedding = $2::vector WHERE id = $1`,
            [id, JSON.stringify(embedding)],
          );
          written += 1;
        } catch {
          /* per-node best-effort */
        }
      }),
    );
  }
  return written;
}
