/**
 * DiagnosticGraph.tsx
 * SVG entity graph for the Interpretation Ledger.
 * Pure SVG + React — no D3 dependency. Uses a simple repulsion layout computed
 * once on mount. Consuming EntityRef[] + optional CausalityGraph from AiVIS.
 */
import { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { Search } from 'lucide-react';
import type { EntityRef, CausalityGraph } from '@shared/types';

interface Props {
  entities: EntityRef[];
  causality?: CausalityGraph;
}

interface GraphNode { id: string; name: string; type: string; weight: number; x: number; y: number; }
interface GraphLink { source: string; target: string; positive: boolean; influence: number; }

const TYPE_COLOR: Record<string, string> = {
  source:       '#22ff6e',
  signal:       '#ffb830',
  fact:         '#60a5fa',
  relationship: '#a78bfa',
  STRUCTURE:    '#22ff6e',
  ENTITY:       '#ffb830',
  RETRIEVAL:    '#60a5fa',
  TRUST:        '#f87171',
  OUTCOME:      '#34d399',
};

function typeColor(t: string) { return TYPE_COLOR[t] ?? '#94a3b8'; }

function radialLayout(count: number, cx: number, cy: number, r: number): { x: number; y: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const angle = (2 * Math.PI * i) / count - Math.PI / 2;
    return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
  });
}

export function DiagnosticGraph({ entities, causality }: Props) {
  const [search, setSearch] = useState('');
  const [hovered, setHovered] = useState<string | null>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [scale, setScale] = useState(1);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragging = useRef<{ startX: number; startY: number; panStart: { x: number; y: number } } | null>(null);

  const allNodes = useMemo<GraphNode[]>(() => {
    const map = new Map<string, GraphNode>();
    entities.forEach((e, i) => {
      const id = `e-${i}`;
      map.set(id, { id, name: e.name, type: e.type, weight: e.confidence, x: 0, y: 0 });
    });
    if (causality) {
      causality.nodes.forEach(n => {
        if (!map.has(n.id)) {
          map.set(n.id, { id: n.id, name: n.label, type: n.type, weight: n.score, x: 0, y: 0 });
        }
      });
    }
    return Array.from(map.values());
  }, [entities, causality]);

  const allLinks = useMemo<GraphLink[]>(() => {
    if (!causality) return [];
    return causality.edges.map(e => ({
      source: e.source, target: e.target,
      positive: e.direction === 'positive', influence: e.influence,
    }));
  }, [causality]);

  // Position nodes radially around center
  const nodes = useMemo<GraphNode[]>(() => {
    const W = 600, H = 400;
    const filtered = allNodes.filter(n => !search || n.name.toLowerCase().includes(search.toLowerCase()));
    const positions = radialLayout(filtered.length, W / 2, H / 2, Math.min(W, H) * 0.35);
    return filtered.map((n, i) => ({ ...n, ...positions[i] }));
  }, [allNodes, search]);

  const nodeMap = useMemo(() => new Map(nodes.map(n => [n.id, n])), [nodes]);

  const links = useMemo(() =>
    allLinks.filter(l => nodeMap.has(l.source) && nodeMap.has(l.target)),
    [allLinks, nodeMap]
  );

  // Hover neighbor set
  const neighborIds = useMemo(() => {
    if (!hovered) return null;
    const ids = new Set<string>([hovered]);
    links.forEach(l => {
      if (l.source === hovered) ids.add(l.target);
      if (l.target === hovered) ids.add(l.source);
    });
    return ids;
  }, [hovered, links]);

  // Pan via drag
  const onMouseDown = useCallback((e: React.MouseEvent) => {
    if ((e.target as Element).closest('.graph-node')) return;
    dragging.current = { startX: e.clientX, startY: e.clientY, panStart: { ...pan } };
  }, [pan]);

  const onMouseMove = useCallback((e: React.MouseEvent) => {
    if (!dragging.current) return;
    setPan({
      x: dragging.current.panStart.x + (e.clientX - dragging.current.startX),
      y: dragging.current.panStart.y + (e.clientY - dragging.current.startY),
    });
  }, []);

  const onMouseUp = useCallback(() => { dragging.current = null; }, []);

  const onWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    setScale(s => Math.max(0.2, Math.min(3, s - e.deltaY * 0.001)));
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
          onChange={e => setSearch(e.target.value)}
          className="bg-transparent text-[10px] font-mono text-white focus:outline-none w-36 placeholder:text-white/25"
        />
        <span className="ml-auto text-[9px] font-mono text-white/20 uppercase tracking-wider">
          {nodes.length} nodes · {links.length} edges
        </span>
        <button
          onClick={() => { setPan({ x: 0, y: 0 }); setScale(1); }}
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
          onMouseLeave={onMouseUp}
          onWheel={onWheel}
        >
          <defs>
            <marker id="dg-arrow" viewBox="0 -5 10 10" refX="16" refY="0"
              markerWidth="5" markerHeight="5" orient="auto">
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
              return (
                <line
                  key={i}
                  x1={s.x} y1={s.y} x2={t.x} y2={t.y}
                  stroke={l.positive ? '#22ff6e' : '#f87171'}
                  strokeOpacity={isHighlighted ? 0.45 : 0.05}
                  strokeWidth={1 + l.influence * 2}
                  markerEnd="url(#dg-arrow)"
                />
              );
            })}

            {/* Nodes */}
            {nodes.map(n => {
              const r = 6 + n.weight * 12;
              const isHovered = hovered === n.id;
              const isDimmed  = neighborIds ? !neighborIds.has(n.id) : false;
              const color     = typeColor(n.type);
              return (
                <g
                  key={n.id}
                  className="graph-node"
                  transform={`translate(${n.x},${n.y})`}
                  style={{ opacity: isDimmed ? 0.1 : 1, cursor: 'default' }}
                  onMouseEnter={() => setHovered(n.id)}
                  onMouseLeave={() => setHovered(null)}
                >
                  {isHovered && (
                    <circle r={r + 6} fill={color} opacity={0.12} />
                  )}
                  <circle r={r} fill={color} fillOpacity={0.18} stroke={color} strokeWidth={1.5} />
                  <text
                    x={r + 6} y={4}
                    fill="#94a3b8" fontSize="10" fontFamily="ui-monospace,monospace"
                    style={{ pointerEvents: 'none', userSelect: 'none' }}
                  >
                    {n.name.length > 20 ? n.name.slice(0, 18) + '…' : n.name}
                  </text>
                </g>
              );
            })}
          </g>
        </svg>

        {nodes.length === 0 && (
          <div className="absolute inset-0 flex items-center justify-center text-[11px] font-mono text-white/20 uppercase tracking-widest pointer-events-none">
            No entities extracted
          </div>
        )}
      </div>

      {/* Legend */}
      <div className="flex flex-wrap gap-3 px-3 py-2 border-t border-white/5 bg-black/30">
        {Object.entries(TYPE_COLOR).slice(0, 5).map(([t, c]) => (
          <span key={t} className="flex items-center gap-1 text-[9px] font-mono text-white/35 uppercase">
            <span className="w-2 h-2 rounded-full inline-block flex-shrink-0" style={{ background: c }} />
            {t}
          </span>
        ))}
        <span className="ml-auto text-[9px] font-mono text-white/20">Drag · Scroll to zoom</span>
      </div>
    </div>
  );
}
