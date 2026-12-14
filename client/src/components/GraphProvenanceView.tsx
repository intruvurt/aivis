import { useEffect, useState } from 'react';
import {
  Network,
  FileText,
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  Loader2,
  Layers,
} from 'lucide-react';
import { API_URL } from '../config.js';
import { apiFetch } from '../utils/api.js';

interface CiteReceipt {
  id: string;
  source_type: string;
  evidence_hash: string;
  raw_evidence: string;
  extracted_signal: unknown;
}
interface GraphNode {
  id: string;
  type: string;
  label: string;
  properties: Record<string, unknown>;
  cite: CiteReceipt;
}
interface GraphEdge {
  source: string;
  target: string;
  type: string;
  weight: number;
  evidence_hash: string | null;
}
interface GraphCommunity {
  id: string;
  summary: string | null;
  nodeCount: number;
  evidenceHashes: string[];
  memberNodeIds: string[];
}
interface GraphData {
  auditId: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  communities?: GraphCommunity[];
  summary: {
    nodeCount: number;
    edgeCount: number;
    citeCount: number;
    communityCount?: number;
    typeCounts: Record<string, number>;
    indexed: boolean;
  };
}

const TYPE_COLOR: Record<string, string> = {
  brand: 'text-cyan-300 border-cyan-400/30 bg-cyan-400/10',
  entity: 'text-violet-300 border-violet-400/30 bg-violet-400/10',
  page: 'text-emerald-300 border-emerald-400/30 bg-emerald-400/10',
  claim: 'text-amber-300 border-amber-400/30 bg-amber-400/10',
  topic: 'text-sky-300 border-sky-400/30 bg-sky-400/10',
  signal: 'text-rose-300 border-rose-400/30 bg-rose-400/10',
};

/**
 * Evidence-bound knowledge graph for one audit. Every node resolves to its
 * citation_ledger receipt (the hash + raw evidence), the provenance payoff.
 */
export default function GraphProvenanceView({ auditId }: { auditId: string }) {
  const [data, setData] = useState<GraphData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openNode, setOpenNode] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const base = (API_URL || '').replace(/\/+$/, '');
        const res = await apiFetch(`${base}/api/graph/audit/${encodeURIComponent(auditId)}`, {
          method: 'GET',
          credentials: 'include',
        });
        if (!res.ok) throw new Error(`Graph unavailable (${res.status})`);
        const payload = (await res.json().catch(() => ({}))) as { data?: GraphData };
        if (!cancelled) setData(payload?.data ?? null);
      } catch (e: any) {
        if (!cancelled) setError(e?.message || 'Failed to load graph');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [auditId]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 rounded-2xl border border-white/10 bg-charcoal-deep/50 p-6 text-sm text-white/55">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading evidence graph…
      </div>
    );
  }

  if (error || !data || !data.summary?.indexed) {
    return (
      <div className="rounded-2xl border border-white/10 bg-charcoal-deep/50 p-6">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white/80">
          <Network className="h-4 w-4 text-violet-400" /> Evidence Graph
        </h3>
        <p className="mt-2 text-sm text-white/50">
          {error
            ? 'Graph temporarily unavailable, please retry shortly.'
            : 'No evidence graph has been indexed for this audit yet. Entity nodes and relationships are extracted from the cite ledger for Signal-tier and above audits, and can take a short while to appear after a scan completes. If it stays empty, the page produced no resolvable entities to graph.'}
        </p>
      </div>
    );
  }

  const adjacency = new Map<string, GraphEdge[]>();
  for (const e of data.edges) {
    if (!adjacency.has(e.source)) adjacency.set(e.source, []);
    adjacency.get(e.source)!.push(e);
  }
  const nodeById = new Map(data.nodes.map((n) => [n.id, n]));
  const communities = (data.communities || []).filter((c) => c.memberNodeIds.length >= 2);

  return (
    <div className="rounded-2xl border border-white/10 bg-charcoal-deep/50 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-white/85">
          <Network className="h-4 w-4 text-violet-400" /> Evidence Graph
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
            <ShieldCheck className="h-3 w-3" /> cite-bound
          </span>
        </h3>
        <div className="flex items-center gap-3 text-xs text-white/50">
          <span>
            <span className="font-semibold text-white/75">{data.summary.nodeCount}</span> entities
          </span>
          <span>
            <span className="font-semibold text-white/75">{data.summary.edgeCount}</span>{' '}
            relationships
          </span>
          <span>
            <span className="font-semibold text-white/75">{data.summary.citeCount}</span> cite
            receipts
          </span>
        </div>
      </div>

      {communities.length > 0 && (
        <div className="mb-4 rounded-xl border border-violet-400/20 bg-violet-400/5 p-3">
          <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-violet-200/80">
            <Layers className="h-3.5 w-3.5" /> Topic clusters ({communities.length})
          </p>
          <div className="space-y-2">
            {communities.map((c) => {
              const members = c.memberNodeIds
                .map((id) => nodeById.get(id))
                .filter((n): n is GraphNode => Boolean(n));
              return (
                <div key={c.id} className="rounded-lg border border-white/8 bg-black/20 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="min-w-0 flex-1 text-xs text-white/80">
                      {c.summary || 'Connected entity cluster'}
                    </p>
                    <span className="shrink-0 rounded-full border border-white/12 bg-white/5 px-2 py-0.5 text-[10px] text-white/50">
                      {c.nodeCount} nodes
                    </span>
                  </div>
                  {members.length > 0 && (
                    <p className="mt-1.5 truncate text-[11px] text-white/45">
                      {members
                        .slice(0, 8)
                        .map((m) => m.label)
                        .join(' · ')}
                      {members.length > 8 ? ` +${members.length - 8} more` : ''}
                    </p>
                  )}
                  <p className="mt-1 font-mono text-[10px] text-white/30">
                    {c.evidenceHashes.length} cite{c.evidenceHashes.length === 1 ? '' : 's'} bound
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        {data.nodes.map((node) => {
          const isOpen = openNode === node.id;
          const color = TYPE_COLOR[node.type] || 'text-white/70 border-white/15 bg-white/5';
          const rels = adjacency.get(node.id) || [];
          return (
            <div key={node.id} className="rounded-lg border border-white/8 bg-charcoal-light/30">
              <button
                onClick={() => setOpenNode(isOpen ? null : node.id)}
                className="flex w-full items-center gap-2.5 px-3 py-2 text-left"
              >
                {isOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-white/40" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-white/40" />
                )}
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${color}`}
                >
                  {node.type}
                </span>
                <span className="min-w-0 flex-1 truncate text-sm text-white/80">{node.label}</span>
                <span className="shrink-0 font-mono text-[10px] text-white/35">
                  {(node.cite?.evidence_hash || '').slice(0, 10)}…
                </span>
              </button>

              {isOpen && (
                <div className="space-y-3 border-t border-white/6 px-3 py-3">
                  {/* The receipt, resolves the node to its immutable cite */}
                  <div className="rounded-md border border-white/8 bg-black/30 p-3">
                    <p className="mb-1.5 flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-white/40">
                      <FileText className="h-3 w-3" /> Cite receipt ·{' '}
                      {node.cite?.source_type || 'evidence'}
                    </p>
                    <p className="break-words text-xs leading-relaxed text-white/65">
                      {node.cite?.raw_evidence || ','}
                    </p>
                    <p className="mt-2 break-all font-mono text-[10px] text-white/35">
                      evidence_hash: {node.cite?.evidence_hash || ','}
                    </p>
                  </div>
                  {/* Relationships out of this node */}
                  {rels.length > 0 && (
                    <div>
                      <p className="mb-1 text-[10px] uppercase tracking-wide text-white/40">
                        Relationships
                      </p>
                      <ul className="space-y-1">
                        {rels.slice(0, 12).map((e, i) => (
                          <li key={i} className="text-xs text-white/55">
                            <span className="text-white/40">{e.type}</span>
                            {' → '}
                            <span className="text-white/75">
                              {nodeById.get(e.target)?.label || e.target.slice(0, 12)}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
