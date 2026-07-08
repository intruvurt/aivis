import type { CSSProperties } from 'react';
import type { ForgeEntityNode, ForgeRelation } from '../../utils/cpvfGraph.js';

interface ForgeGraphViewProps {
  nodes: ForgeEntityNode[];
  links: ForgeRelation[];
}

const TYPE_COLOR: Record<string, string> = {
  entity: '#f97316',
  metric: '#22d3ee',
  topic: '#a78bfa',
};

const VIEW_WIDTH = 900;
const VIEW_HEIGHT = 420;

function positionNode(index: number, total: number) {
  const angle = (index / Math.max(total, 1)) * Math.PI * 2;
  const radius = Math.min(VIEW_WIDTH, VIEW_HEIGHT) * 0.32;
  return {
    x: VIEW_WIDTH / 2 + Math.cos(angle) * radius,
    y: VIEW_HEIGHT / 2 + Math.sin(angle) * radius,
  };
}

export default function ForgeGraphView({ nodes, links }: ForgeGraphViewProps) {
  const mappedNodes = nodes.map((node, index) => ({
    ...node,
    ...positionNode(index, nodes.length),
  }));

  const nodeMap = new Map(mappedNodes.map((node) => [node.id, node]));

  const mappedLinks = links
    .map((link) => {
      const source = nodeMap.get(link.source);
      const target = nodeMap.get(link.target);
      if (!source || !target) return null;
      return { ...link, source, target };
    })
    .filter((link): link is NonNullable<typeof link> => Boolean(link));

  const graphStyle: CSSProperties = {
    background: 'radial-gradient(circle at 50% 50%, #0b1220 0%, #020617 68%)',
  };

  return (
    <svg
      className="h-full w-full"
      role="img"
      aria-label="CPVF graph visualization"
      viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
      preserveAspectRatio="xMidYMid meet"
      style={graphStyle}
    >
      <g strokeOpacity={0.35}>
        {mappedLinks.map((link) => (
          <line
            key={`${link.source.id}-${link.target.id}-${link.relation}`}
            x1={link.source.x}
            y1={link.source.y}
            x2={link.target.x}
            y2={link.target.y}
            stroke="#64748b"
            strokeWidth={0.5 + Math.min(2.5, link.weight)}
          />
        ))}
      </g>

      <g>
        {mappedNodes.map((node) => (
          <g key={node.id}>
            <circle
              cx={node.x}
              cy={node.y}
              r={5 + node.relevance * 10}
              fill={TYPE_COLOR[node.type] || TYPE_COLOR.entity}
              stroke="#020617"
              strokeWidth={2}
            >
              <title>{`${node.name} | mentions: ${node.mentions} | pages: ${node.pageCount}`}</title>
            </circle>
            <text
              x={node.x + 10}
              y={node.y + 4}
              fill="#cbd5e1"
              fontSize="10px"
              fontFamily="JetBrains Mono, monospace"
            >
              {node.name}
            </text>
          </g>
        ))}
      </g>
    </svg>
  );
}
