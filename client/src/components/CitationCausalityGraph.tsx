/**
 * CitationCausalityGraph.tsx
 *
 * Bloomberg Terminal–style citation causality visualiser.
 *
 * Renders a directed causal graph:  CAUSE → RETRIEVAL → TRUST → CITATION OUTCOME
 *
 * Layout: column-based swimlane (left-to-right tiers) drawn on a pure SVG
 * canvas , no external force-graph library required.
 *
 * Visual language
 *  ─ Background:  #050810  (deep navy black)
 *  ─ Grid:        #0d1117  (faint terminal scanlines)
 *  ─ STRUCTURE:   cyan     (#06b6d4)
 *  ─ ENTITY:      violet   (#8b5cf6)
 *  ─ RETRIEVAL:   blue     (#3b82f6)
 *  ─ TRUST:       amber    (#f59e0b)
 *  ─ OUTCOME/yes: emerald  (#10b981)
 *  ─ OUTCOME/no:  red      (#ef4444)
 *  ─ Edge +ve:    cyan     (opacity ~ influence)
 *  ─ Edge −ve:    red      (opacity ~ influence)
 */

import { useMemo, useRef, useEffect, useState } from 'react';
import type { CausalityGraph, CausalityNode, CausalityEdge } from '../../../../shared/types';

// ── Constants ─────────────────────────────────────────────────────────────────

const W = 680;
const H = 440;
const NODE_R = 22;

const TIER_ORDER: Record<string, number> = {
  STRUCTURE: 0,
  ENTITY: 1,
  RETRIEVAL: 2,
  TRUST: 2, // same column as RETRIEVAL (stacked)
  OUTCOME: 3,
};

// x-center per tier column (0-indexed, W=680)
const TIER_X: Record<number, number> = {
  0: 90,
  1: 240,
  2: 400,
  3: 580,
};

// Per-tier hue
const NODE_COLOR: Record<string, string> = {
  STRUCTURE: '#06b6d4',
  ENTITY: '#8b5cf6',
  RETRIEVAL: '#3b82f6',
  TRUST: '#f59e0b',
};

function outcomeColor(score: number): string {
  return score >= 0.55 ? '#10b981' : '#ef4444';
}

function nodeColor(n: CausalityNode): string {
  if (n.type === 'OUTCOME') return outcomeColor(n.score);
  return NODE_COLOR[n.type] ?? '#6b7280';
}

function scoreBar(score: number, color: string): string {
  const pct = Math.round(score * 100);
  return `${color} ${pct}%`;
}

// ── Layout engine ─────────────────────────────────────────────────────────────

interface LayoutNode extends CausalityNode {
  x: number;
  y: number;
}

function layout(nodes: CausalityNode[]): LayoutNode[] {
  // Bucket nodes by tier column
  const buckets: Map<number, CausalityNode[]> = new Map();
  for (const n of nodes) {
    const col = TIER_ORDER[n.type] ?? 0;
    if (!buckets.has(col)) buckets.set(col, []);
    buckets.get(col)!.push(n);
  }

  const laid: LayoutNode[] = [];

  for (const [col, colNodes] of buckets.entries()) {
    const cx = TIER_X[col] ?? TIER_X[0];
    const total = colNodes.length;
    colNodes.forEach((n, i) => {
      // Evenly space vertically within usable H minus top/bottom padding
      const yPad = 60;
      const usableH = H - yPad * 2;
      const y = total === 1 ? H / 2 : yPad + (i / (total - 1)) * usableH;
      laid.push({ ...n, x: cx, y });
    });
  }

  return laid;
}

// ── Edge path (cubic bezier) ──────────────────────────────────────────────────

function edgePath(ax: number, ay: number, bx: number, by: number): string {
  const dx = (bx - ax) * 0.45;
  return `M ${ax} ${ay} C ${ax + dx} ${ay}, ${bx - dx} ${by}, ${bx} ${by}`;
}

// ── Pulse animation tick ──────────────────────────────────────────────────────

function usePulseTick(fps = 30): number {
  const [tick, setTick] = useState(0);
  const raf = useRef<number | null>(null);
  const last = useRef<number>(0);

  useEffect(() => {
    const ms = 1000 / fps;
    const frame = (now: number) => {
      if (now - last.current >= ms) {
        setTick((t) => t + 1);
        last.current = now;
      }
      raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
    return () => {
      if (raf.current !== null) cancelAnimationFrame(raf.current);
    };
  }, [fps]);

  return tick;
}

// ── Legend row ────────────────────────────────────────────────────────────────

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1">
      <span
        className="inline-block w-2 h-2 rounded-full"
        style={{ background: color, boxShadow: `0 0 4px ${color}` }}
      />
      <span className="text-[10px] text-white/40 font-mono">{label}</span>
    </span>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

interface Props {
  graph: CausalityGraph;
  /** Overall citation probability 0–100 (from CitationModelResult) */
  citationProbability?: number;
  grade?: string;
}

export default function CitationCausalityGraph({ graph, citationProbability, grade }: Props) {
  const laid = useMemo(() => layout(graph.nodes), [graph.nodes]);
  const nodeMap = useMemo(() => new Map<string, LayoutNode>(laid.map((n) => [n.id, n])), [laid]);

  const tick = usePulseTick(20);
  // Slow pulse for edge opacity (0 → 1 → 0)
  const pulsePhase = (tick % 60) / 60;
  const edgePulse = Math.sin(pulsePhase * Math.PI * 2) * 0.25 + 0.75;

  const citedOutcomes = graph.nodes.filter((n) => n.type === 'OUTCOME' && n.score >= 0.55).length;
  const totalOutcomes = graph.nodes.filter((n) => n.type === 'OUTCOME').length;

  return (
    <div
      className="rounded-xl border border-cyan-400/15 overflow-hidden font-mono"
      style={{ background: '#050810' }}
    >
      {/* ── Header tape ──────────────────────────────────────────────────── */}
      <div
        className="flex items-center justify-between px-4 py-2.5 border-b border-cyan-400/10"
        style={{ background: '#060c16' }}
      >
        <div className="flex items-center gap-2">
          <span
            className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-pulse"
            style={{ boxShadow: '0 0 6px #06b6d4' }}
          />
          <span className="text-[11px] text-cyan-300 uppercase tracking-widest font-bold">
            Citation Causality Graph
          </span>
        </div>
        <div className="flex items-center gap-4">
          {grade && (
            <span className="text-[11px] text-white/50">
              Grade: <span className="text-cyan-300 font-bold">{grade}</span>
            </span>
          )}
          {citationProbability !== undefined && (
            <span className="text-[11px] text-white/50">
              Cite prob:{' '}
              <span
                className="font-bold"
                style={{ color: citationProbability >= 55 ? '#10b981' : '#ef4444' }}
              >
                {citationProbability}%
              </span>
            </span>
          )}
          <span className="text-[11px] text-white/30">
            {citedOutcomes}/{totalOutcomes} models cite
          </span>
        </div>
      </div>

      {/* ── Graph canvas ─────────────────────────────────────────────────── */}
      <div className="relative overflow-hidden" style={{ height: H }}>
        {/* Scanline overlay */}
        <div
          className="absolute inset-0 pointer-events-none z-10"
          style={{
            backgroundImage:
              'repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(6,182,212,0.015) 2px, rgba(6,182,212,0.015) 4px)',
          }}
        />

        <svg
          width="100%"
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="xMidYMid meet"
          className="absolute inset-0"
        >
          {/* Column separator lines */}
          {[1, 2, 3].map((col) => (
            <line
              key={col}
              x1={TIER_X[col]! - 75}
              y1={20}
              x2={TIER_X[col]! - 75}
              y2={H - 20}
              stroke="#0d1a2d"
              strokeWidth={1}
            />
          ))}

          {/* Tier labels */}
          {(['STRUCTURE', 'ENTITY', 'SIGNAL', 'OUTCOME'] as const).map((label, i) => (
            <text
              key={label}
              x={TIER_X[i]!}
              y={18}
              textAnchor="middle"
              fill="#1e3a5f"
              fontSize={9}
              fontFamily="monospace"
              letterSpacing={1.5}
            >
              {label.toUpperCase()}
            </text>
          ))}

          {/* Edges */}
          {graph.edges.map((edge, i) => {
            const src = nodeMap.get(edge.source);
            const tgt = nodeMap.get(edge.target);
            if (!src || !tgt) return null;

            const isPositive = edge.direction === 'positive';
            const baseColor = isPositive ? '#06b6d4' : '#ef4444';
            const opacity = Math.max(0.08, edge.influence * edgePulse * 0.85);

            return (
              <path
                key={i}
                d={edgePath(src.x + NODE_R, src.y, tgt.x - NODE_R, tgt.y)}
                fill="none"
                stroke={baseColor}
                strokeWidth={Math.max(0.8, edge.influence * 3)}
                strokeOpacity={opacity}
                strokeDasharray={isPositive ? undefined : '4 3'}
              />
            );
          })}

          {/* Nodes */}
          {laid.map((node) => {
            const color = nodeColor(node);
            const pct = Math.round(node.score * 100);
            const isOutcome = node.type === 'OUTCOME';
            const cited = isOutcome && node.score >= 0.55;

            return (
              <g key={node.id}>
                {/* Glow ring */}
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={NODE_R + 6}
                  fill="none"
                  stroke={color}
                  strokeWidth={1}
                  strokeOpacity={0.15}
                />
                {/* Node body */}
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={NODE_R}
                  fill="#080d1a"
                  stroke={color}
                  strokeWidth={isOutcome ? 2 : 1.5}
                />
                {/* Score arc fill */}
                <circle
                  cx={node.x}
                  cy={node.y}
                  r={NODE_R - 5}
                  fill={color}
                  fillOpacity={0.12 + node.score * 0.18}
                />
                {/* Score label */}
                <text
                  x={node.x}
                  y={node.y + 1}
                  textAnchor="middle"
                  dominantBaseline="middle"
                  fill={color}
                  fontSize={isOutcome ? 10 : 11}
                  fontFamily="monospace"
                  fontWeight="bold"
                >
                  {isOutcome ? (cited ? '✓' : '✗') : `${pct}`}
                </text>
                {/* Node label below */}
                <text
                  x={node.x}
                  y={node.y + NODE_R + 12}
                  textAnchor="middle"
                  fill="rgba(255,255,255,0.45)"
                  fontSize={8}
                  fontFamily="monospace"
                >
                  {node.label.length > 14 ? node.label.slice(0, 13) + '…' : node.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* ── Footer legend ─────────────────────────────────────────────────── */}
      <div
        className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 border-t border-cyan-400/8"
        style={{ background: '#060c16' }}
      >
        <LegendDot color="#06b6d4" label="Structure" />
        <LegendDot color="#8b5cf6" label="Entity" />
        <LegendDot color="#3b82f6" label="Retrieval" />
        <LegendDot color="#f59e0b" label="Trust" />
        <LegendDot color="#10b981" label="Cited" />
        <LegendDot color="#ef4444" label="Missed" />
        <span className="ml-auto text-[9px] text-white/20 font-mono">
          CAUSE → RETRIEVAL → TRUST → OUTCOME
        </span>
      </div>
    </div>
  );
}
