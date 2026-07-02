/**
 * DiagnosticGraph.tsx — pure SVG entity + causality graph renderer.
 * No D3 dependency. Uses static radial layout computed on mount.
 *
 * Edge colors are driven by CausalityEdgeType (semantic relationship type)
 * falling back to direction (positive/negative) for pre-type edges.
 * Node tooltips show name, type, weight, and evidenceId when available.
 */
import { useMemo, useRef, useState, useCallback } from 'react';
import { Search } from 'lucide-react';
import type { EntityRef, CausalityGraph, CausalityEdgeType } from '@aivis/shared-types';

interface Props {
  entities: EntityRef[];
  causality?: CausalityGraph;
}

interface GraphNode {
  id: string;
  name: string;
  type: string;
  weight: number;
  x: number;
  y: number;
  evidenceId?: string;
}

interface GraphLink {
  source: string;
  target: string;
  positive: boolean;
  influence: number;
  edgeType?: CausalityEdgeType;
  confidence: number;
}

// ── Colors ────────────────────────────────────────────────────────────────────

const NODE_COLOR: Record<string, string> = {
  source: '#22ff6e',
  signal: '#ffb830',
  fact: '#60a5fa',
  relationship: '#a78bfa',
  STRUCTURE: '#22ff6e',
  ENTITY: '#ffb830',
  RETRIEVAL: '#60a5fa',
  TRUST: '#f87171',
  OUTCOME: '#34d399',
};

const EDGE_TYPE_COLOR: Record<CausalityEdgeType, string> = {
  causal_positive: '#22ff6e',
  causal_negative: '#f87171',
  correlational: '#ffb830',
  structural: '#60a5fa',
  retrieval_dependency: '#a78bfa',
  entity_dependency: '#34d399',
};

function edgeColor(link: GraphLink): string {
  if (link.edgeType && EDGE_TYPE_COLOR[link.edgeType]) return EDGE_TYPE_COLOR[link.edgeType];
  return link.positive ? '#22ff6e' : '#f87171';
}

function nodeColor(t: string): string {
  return NODE_COLOR[t] ?? '#94a3b8';
}

function radialLayout(
  count: number,
  cx: number,
  cy: number,
  r: number
): { x: number; y: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = (2 * Math.PI * i) / count - Math.PI / 2;
    return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
  });
}

// ── Component ─────────────────────────────────────────────────────────────────

export function DiagnosticGraph({ entities, causality }: Props) {
  const [search, setSearch] = useState('');
  const [hovered, setHovered] = useState<string | null>(null);
  const [tooltip, setTooltip] = useState<{ node: GraphNode; x: number; y: number } | null>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [scale, setScale] = useState(1);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragging = useRef<{
    startX: number;
    startY: number;
    panStart: { x: number; y: number };
  } | null>(null);

  const allNodes = useMemo<GraphNode[]>(() => {
    const map = new Map<string, GraphNode>();
    entities.forEach((e, i) => {
      const id = `e-${i}`;
      map.set(id, { id, name: e.name, type: e.type, weight: e.confidence, x: 0, y: 0 });
    });
    if (causality) {
      causality.nodes.forEach((n) => {
        if (!map.has(n.id)) {
          map.set(n.id, {
            id: n.id,
            name: n.label,
            type: n.type,
            weight: n.score,
            x: 0,
            y: 0,
            evidenceId: n.evidenceId,
          });
        }
      });
    }
    return Array.from(map.values());
  }, [entities, causality]);

  const allLinks = useMemo<GraphLink[]>(() => {
    if (!causality) return [];
    return causality.edges.map((e) => ({
      source: e.source,
      target: e.target,
      positive: e.direction === 'positive',
      influence: e.influence,
      edgeType: e.edgeType,
      confidence: e.confidence,
    }));
  }, [causality]);

  const nodes = useMemo<GraphNode[]>(() => {
    const W = 600,
      H = 400;
    const filtered = allNodes.filter(
      (n) => !search || n.name.toLowerCase().includes(search.toLowerCase())
    );
    const positions = radialLayout(filtered.length, W / 2, H / 2, Math.min(W, H) * 0.35);
    return filtered.map((n, i) => ({ ...n, ...positions[i] }));
  }, [allNodes, search]);

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const links = useMemo(
    () => allLinks.filter((l) => nodeMap.has(l.source) && nodeMap.has(l.target)),
    [allLinks, nodeMap]
  );

  // Hover neighbor set for dimming
  const neighborIds = useMemo(() => {
    if (!hovered) return null;
    const ids = new Set<string>([hovered]);
    links.forEach((l) => {
      if (l.source === hovered) ids.add(l.target);
      if (l.target === hovered) ids.add(l.source);
    });
    return ids;
  }, [hovered, links]);

  // Pan
  const onMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if ((e.target as Element).closest('.graph-node')) return;
      dragging.current = { startX: e.clientX, startY: e.clientY, panStart: { ...pan } };
    },
    [pan]
  );
  const onMouseMove = useCallback((e: React.MouseEvent) => {
    if (!dragging.current) return;
    setPan({
      x: dragging.current.panStart.x + (e.clientX - dragging.current.startX),
      y: dragging.current.panStart.y + (e.clientY - dragging.current.startY),
    });
  }, []);
  const onMouseUp = useCallback(() => {
    dragging.current = null;
  }, []);
  const onWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    setScale((s) => Math.max(0.2, Math.min(3, s - e.deltaY * 0.001)));
  }, []);

  return (
    <div className="relative w-full h-full bg-[#050a07] border border-[color:var(--border)] rounded-xl overflow-hidden flex flex-col">
      {/* Controls */}
      <div className="flex items-center gap-2 px-3 py-2 border-b border-white/5 bg-black/40">
        <Search className="w-3 h-3 text-white/30 flex-shrink-0" />
        <input
          type="text"
          placeholder="Filter entities…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="bg-transparent text-[10px] font-mono text-white focus:outline-none w-36 placeholder:text-white/25"
        />
        <span className="ml-auto text-[9px] font-mono text-white/20 uppercase tracking-wider">
          {nodes.length} nodes · {links.length} edges
        </span>
        <button
          onClick={() => {
            setPan({ x: 0, y: 0 });
            setScale(1);
            setTooltip(null);
          }}
          className="text-[9px] font-mono text-white/25 hover:text-white/50 transition-colors ml-2"
        >
          Reset
        </button>
      </div>

      {/* SVG canvas */}
      <div className="flex-1 relative" style={{ cursor: dragging.current ? 'grabbing' : 'grab' }}>
        <svg
          ref={svgRef}
          className="w-full h-full touch-none select-none"
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMove}
          onMouseUp={onMouseUp}
          onMouseLeave={() => {
            onMouseUp();
            setTooltip(null);
          }}
          onWheel={onWheel}
        >
          <defs>
            {/* One arrowhead marker per semantic edge type */}
            {(Object.entries(EDGE_TYPE_COLOR) as [CausalityEdgeType, string][]).map(
              ([type, color]) => (
                <marker
                  key={type}
                  id={`arrow-${type}`}
                  viewBox="0 -5 10 10"
                  refX="16"
                  refY="0"
                  markerWidth="5"
                  markerHeight="5"
                  orient="auto"
                >
                  <path d="M0,-5L10,0L0,5" fill={color} />
                </marker>
              )
            )}
            <marker
              id="arrow-default"
              viewBox="0 -5 10 10"
              refX="16"
              refY="0"
              markerWidth="5"
              markerHeight="5"
              orient="auto"
            >
              <path d="M0,-5L10,0L0,5" fill="#334155" />
            </marker>
          </defs>

          <g transform={`translate(${pan.x},${pan.y}) scale(${scale})`}>
            {/* Links */}
            {links.map((l, i) => {
              const s = nodeMap.get(l.source);
              const t = nodeMap.get(l.target);
              if (!s || !t) return null;
              const isHighlighted = neighborIds
                ? neighborIds.has(l.source) && neighborIds.has(l.target)
                : true;
              const color = edgeColor(l);
              const markerId = l.edgeType ? `arrow-${l.edgeType}` : 'arrow-default';
              return (
                <line
                  key={i}
                  x1={s.x}
                  y1={s.y}
                  x2={t.x}
                  y2={t.y}
                  stroke={color}
                  strokeOpacity={isHighlighted ? 0.5 : 0.05}
                  strokeWidth={1 + l.influence * 2}
                  strokeDasharray={l.edgeType === 'correlational' ? '4 3' : undefined}
                  markerEnd={`url(#${markerId})`}
                />
              );
            })}

            {/* Nodes */}
            {nodes.map((n) => {
              const r = 6 + n.weight * 12;
              const isHovered = hovered === n.id;
              const isDimmed = neighborIds ? !neighborIds.has(n.id) : false;
              const color = nodeColor(n.type);
              return (
                <g
                  key={n.id}
                  className="graph-node"
                  transform={`translate(${n.x},${n.y})`}
                  style={{ opacity: isDimmed ? 0.08 : 1, cursor: 'default' }}
                  onMouseEnter={(e) => {
                    setHovered(n.id);
                    const rect = svgRef.current?.getBoundingClientRect();
                    if (rect) {
                      setTooltip({
                        node: n,
                        x: e.clientX - rect.left + 12,
                        y: e.clientY - rect.top - 8,
                      });
                    }
                  }}
                  onMouseLeave={() => {
                    setHovered(null);
                    setTooltip(null);
                  }}
                >
                  {isHovered && <circle r={r + 8} fill={color} opacity={0.1} />}
                  <circle
                    r={r}
                    fill={color}
                    fillOpacity={0.18}
                    stroke={color}
                    strokeWidth={isHovered ? 2 : 1.5}
                  />
                  <text
                    x={r + 6}
                    y={4}
                    fill="#94a3b8"
                    fontSize="10"
                    fontFamily="ui-monospace,monospace"
                    style={{ pointerEvents: 'none', userSelect: 'none' }}
                  >
                    {n.name.length > 20 ? n.name.slice(0, 18) + '…' : n.name}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        {/* Floating tooltip */}
        {tooltip && (
          <div
            className="absolute pointer-events-none z-10 bg-black/90 border border-white/10 rounded-lg px-3 py-2 text-[10px] font-mono max-w-[200px]"
            style={{ left: tooltip.x, top: tooltip.y }}
          >
            <div className="text-white font-semibold mb-1 truncate">{tooltip.node.name}</div>
            <div className="flex flex-col gap-0.5 text-white/50">
              <span>
                type: <span className="text-white/75">{tooltip.node.type}</span>
              </span>
              <span>
                weight:{' '}
                <span className="text-white/75">{Math.round(tooltip.node.weight * 100)}%</span>
              </span>
              {tooltip.node.evidenceId && (
                <span>
                  evidence: <span className="text-[#22ff6e]/70">{tooltip.node.evidenceId}</span>
                </span>
              )}
            </div>
          </div>
        )}

        {nodes.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-[11px] font-mono text-white/20 uppercase tracking-widest pointer-events-none">
            No entities extracted
          </div>
        )}
      </div>

      {/* Legend — nodes + semantic edge types */}
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 px-3 py-2 border-t border-white/5 bg-black/30">
        <div className="flex flex-wrap gap-3 w-full">
          <span className="text-[8px] font-mono text-white/25 uppercase tracking-widest self-center">
            Nodes
          </span>
          {Object.entries(NODE_COLOR)
            .slice(0, 5)
            .map(([t, c]) => (
              <span
                key={t}
                className="flex items-center gap-1 text-[9px] font-mono text-white/35 uppercase"
              >
                <span
                  className="w-2 h-2 rounded-full inline-block flex-shrink-0"
                  style={{ background: c }}
                />
                {t}
              </span>
            ))}
        </div>
        <div className="flex flex-wrap gap-3 w-full">
          <span className="text-[8px] font-mono text-white/25 uppercase tracking-widest self-center">
            Edges
          </span>
          {(Object.entries(EDGE_TYPE_COLOR) as [string, string][]).map(([t, c]) => (
            <span key={t} className="flex items-center gap-1 text-[9px] font-mono text-white/30">
              <span className="w-4 h-px inline-block flex-shrink-0" style={{ background: c }} />
              {t.replace(/_/g, ' ')}
            </span>
          ))}
        </div>
        <span className="text-[9px] font-mono text-white/20 ml-auto">Drag · Scroll to zoom</span>
      </div>
    </div>
  );
}
