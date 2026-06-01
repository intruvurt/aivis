/**
 * graphRagIndexer.ts — native Postgres GraphRAG indexing (evidence-bound).
 *
 * For a completed audit, extracts a knowledge graph (nodes + edges) STRICTLY
 * from that audit's cite-ledger rows and persists it into the graph_* tables.
 *
 * Hard-bind guarantee: every node/edge is written with cite_ledger_id (FK ->
 * citation_ledger.id) and evidence_hash. Any extracted element whose
 * evidence_id does not resolve to a real cite row for this audit is REJECTED,
 * never inserted — so the graph can never contain unprovenanced data.
 *
 * High-class tiers (signal/agency/scorefix) run extraction on the real
 * first-party Anthropic API (CLAUDE_API_KEY) when available; all other tiers
 * use the OpenRouter chain. Embeddings + Leiden community detection are layered
 * in subsequent increments.
 */

import { getPool } from './postgresql.js';
import { renderPrompt } from './promptRegistry.js';
import { callAIProvider, aiModels, isHighClassTier } from './aiProviders.js';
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
      nativeAnthropicModelId(aiModels.fallback), // claude-haiku-4-5: fast, strict JSON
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
    apiKey: process.env.OPEN_ROUTER_API_KEY || '',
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

  // 1. Load this audit's cite-ledger rows — the ONLY admissible evidence.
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

  // 4. Upsert nodes — reject any whose evidence_id does not resolve (hard-bind).
  const nodeIdByNorm = new Map<string, number>();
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
      rejected += 1; // unprovenanced — never insert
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
        `INSERT INTO graph_nodes (cite_ledger_id, evidence_hash, scan_id, node_type, label, norm_label, properties)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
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
      }
    } catch (err: any) {
      console.warn(`[graphRagIndexer] node upsert failed (${label}): ${err?.message || err}`);
    }
  }

  // 5. Upsert edges — both endpoints must resolve to inserted nodes, and the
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
        `INSERT INTO graph_edges (cite_ledger_id, evidence_hash, source_node_id, target_node_id, edge_type, weight, properties)
         VALUES ($1, $2, $3, $4, $5, $6, '{}'::jsonb)
         ON CONFLICT (source_node_id, target_node_id, edge_type)
         DO UPDATE SET weight = EXCLUDED.weight`,
        [cite.id, cite.evidence_hash, sId, tId, type, typeof e?.weight === 'number' ? clamp01(e.weight, 1) : 1.0],
      );
      edgeCount += 1;
    } catch (err: any) {
      console.warn(`[graphRagIndexer] edge upsert failed: ${err?.message || err}`);
    }
  }

  const result: IndexAuditGraphResult = {
    nodes: nodeCount,
    edges: edgeCount,
    rejected,
    citeRows: citeRows.length,
    source: usedNative ? 'anthropic_native' : 'openrouter',
  };
  console.log(
    '[graphRagIndexer]',
    JSON.stringify({ auditRunId: opts.auditRunId, url: opts.url, tier: opts.tier, ...result }),
  );
  return result;
}
