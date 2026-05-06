import { getPool } from './postgresql.js';
import { extractionContractSchema } from '../schemas/visibilityExtractionContractSchema.js';

type GraphNode = {
  id: string;
  type: 'query' | 'brand';
  label: string;
  metrics?: Record<string, number>;
};

type GraphEdge = {
  from: string;
  to: string;
  weight: number;
  avg_confidence: number;
  mentions: number;
};

type DisplacementEvent = {
  query_id: string;
  previous_brand: string;
  new_brand: string;
  changed_at: string;
  confidence: number;
};

type ExtractionEventRow = {
  id: string;
  created_at: string;
  payload: Record<string, unknown>;
};

function normalizeDomain(input: string): string {
  const raw = String(input || '').trim().toLowerCase();
  if (!raw) return '';
  try {
    const withProto = raw.startsWith('http://') || raw.startsWith('https://') ? raw : `https://${raw}`;
    return new URL(withProto).hostname.replace(/^www\./, '');
  } catch {
    return raw.replace(/^www\./, '').replace(/^https?:\/\//, '').split('/')[0];
  }
}

function keyForQuery(queryId: string): string {
  return `query:${queryId}`;
}

function keyForBrand(brand: string): string {
  return `brand:${brand.toLowerCase()}`;
}

export async function buildVisibilityGraphForDomain(params: { domain: string; days?: number }): Promise<{
  domain: string;
  days: number;
  nodes: GraphNode[];
  edges: GraphEdge[];
  displacement_events: DisplacementEvent[];
  totals: { query_count: number; brand_count: number; edge_count: number; displacement_count: number };
}> {
  const domain = normalizeDomain(params.domain);
  const days = Math.max(1, Math.min(params.days ?? 30, 365));
  const pool = getPool();

  const { rows } = await pool.query<ExtractionEventRow>(
    `SELECT id, created_at, payload
     FROM scan_events
     WHERE event_type = 'ExtractionEvent'
       AND payload->>'domain' = $1
       AND created_at >= NOW() - INTERVAL '1 day' * $2
     ORDER BY created_at ASC, id ASC`,
    [domain, days],
  );

  const queryNodes = new Map<string, GraphNode>();
  const brandNodes = new Map<string, GraphNode>();
  const edgeStats = new Map<string, { mentions: number; confidenceTotal: number }>();
  const displacementEvents: DisplacementEvent[] = [];
  const lastTopBrandByQuery = new Map<string, { brand: string; at: string }>();

  for (const row of rows) {
    const payload = row.payload || {};
    const queryId = String(payload.query_id || '');
    const contractCandidate = payload.extraction_contract;
    const parsed = extractionContractSchema.safeParse(contractCandidate);
    if (!parsed.success) continue;
    const contract = parsed.data;

    if (!queryId) continue;

    const queryNodeId = keyForQuery(queryId);
    if (!queryNodes.has(queryNodeId)) {
      queryNodes.set(queryNodeId, {
        id: queryNodeId,
        type: 'query',
        label: queryId,
      });
    }

    const sortedCitations = [...contract.citations].sort((a, b) => a.position - b.position);

    for (const citation of sortedCitations) {
      const brandNodeId = keyForBrand(citation.brand);
      if (!brandNodes.has(brandNodeId)) {
        brandNodes.set(brandNodeId, {
          id: brandNodeId,
          type: 'brand',
          label: citation.brand,
        });
      }

      const edgeKey = `${queryNodeId}->${brandNodeId}`;
      const stat = edgeStats.get(edgeKey) || { mentions: 0, confidenceTotal: 0 };
      stat.mentions += 1;
      stat.confidenceTotal += Number(citation.confidence || 0);
      edgeStats.set(edgeKey, stat);
    }

    const top = sortedCitations[0];
    if (top) {
      const prev = lastTopBrandByQuery.get(queryId);
      if (prev && prev.brand.toLowerCase() !== top.brand.toLowerCase()) {
        displacementEvents.push({
          query_id: queryId,
          previous_brand: prev.brand,
          new_brand: top.brand,
          changed_at: row.created_at,
          confidence: Number(top.confidence || 0),
        });
      }
      lastTopBrandByQuery.set(queryId, { brand: top.brand, at: row.created_at });
    }
  }

  const edges: GraphEdge[] = Array.from(edgeStats.entries()).map(([edgeKey, stat]) => {
    const [from, to] = edgeKey.split('->');
    return {
      from,
      to,
      weight: stat.mentions,
      avg_confidence: Number((stat.confidenceTotal / Math.max(stat.mentions, 1)).toFixed(4)),
      mentions: stat.mentions,
    };
  });

  const nodes = [...queryNodes.values(), ...brandNodes.values()];

  return {
    domain,
    days,
    nodes,
    edges,
    displacement_events: displacementEvents,
    totals: {
      query_count: queryNodes.size,
      brand_count: brandNodes.size,
      edge_count: edges.length,
      displacement_count: displacementEvents.length,
    },
  };
}
