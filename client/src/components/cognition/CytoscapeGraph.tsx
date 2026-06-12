/**
 * CytoscapeGraph.tsx
 *
 * Cytoscape.js-based graph renderer replacing custom WebGL.
 * Handles up to 10k+ nodes efficiently with built-in layout algorithms,
 * filtering, search, and multiple visualization modes.
 *
 * Props map directly from EntityGraph for drop-in replacement.
 */

import { useEffect, useRef, useCallback } from 'react';
import cytoscape, { Core, ElementDefinition, NodeSingular, EdgeSingular } from 'cytoscape';
import type { CognitionNode, CognitionEdge } from './types';

export interface CytoscapeGraphProps {
  nodes: CognitionNode[];
  edges: CognitionEdge[];
  selectedNodeId?: string | null;
  onNodeHover?: (nodeId: string | null) => void;
  onNodeClick?: (nodeId: string) => void;
}

// ── Color mapping for node types and statuses ──────────────────────────────
const NODE_COLORS: Record<string, string> = {
  entity_confirmed: '#10b981',     // green
  entity_uncertain: '#f59e0b',     // amber
  entity_conflict: '#ef4444',      // red
  entity_pending: '#64748b',       // slate
  category: '#06b6d4',             // cyan
  issue: '#ef4444',                // red
  claim: '#94a3b8',                // slate
  keyword: '#a78bfa',              // purple
  query: '#f59e0b',                // amber
  gap: '#ef4444',                  // red
};

function getNodeColor(node: CognitionNode): string {
  const key = `${node.type}_${node.status}`;
  return NODE_COLORS[key] || NODE_COLORS[node.type] || '#94a3b8';
}

export default function CytoscapeGraph({
  nodes,
  edges,
  selectedNodeId,
  onNodeHover,
  onNodeClick,
}: CytoscapeGraphProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);

  // Initialize Cytoscape instance
  useEffect(() => {
    if (!containerRef.current) return;

    // Convert cognition data to Cytoscape format
    const elements: ElementDefinition[] = [
      ...nodes.map((node) => ({
        data: {
          id: node.id,
          label: node.label,
          type: node.type,
          status: node.status,
          confidence: node.confidence,
          sources: node.sources || 0,
          radius: node.radius,
        },
      })),
      ...edges.map((edge) => ({
        data: {
          id: `${edge.source}-${edge.target}`,
          source: edge.source,
          target: edge.target,
          strength: edge.strength,
        },
      })),
    ];

    // Create Cytoscape instance
    const cy = cytoscape({
      container: containerRef.current,
      elements,
      style: [
        {
          selector: 'node',
          style: {
            'background-color': (ele: NodeSingular) => {
              const nodeData = nodes.find((n) => n.id === ele.id());
              return nodeData ? getNodeColor(nodeData) : '#94a3b8';
            },
            'border-color': (ele: NodeSingular) => {
              if (ele.id() === selectedNodeId) return '#fbbf24';
              return (ele.data('status') === 'confirmed' ? '#10b981' : '#d1d5db');
            },
            'border-width': (ele: NodeSingular) => {
              return ele.id() === selectedNodeId ? 3 : 2;
            },
            'label': 'data(label)',
            'text-valign': 'center',
            'text-halign': 'center',
            'font-size': 12,
            'color': '#f1f5f9',
            'text-background-color': (ele: NodeSingular) => {
              const nodeData = nodes.find((n) => n.id === ele.id());
              return nodeData ? getNodeColor(nodeData) : '#94a3b8';
            },
            'text-background-opacity': 0.8,
            'text-background-padding': '2px',
            'width': (ele: NodeSingular) => {
              const nodeData = nodes.find((n) => n.id === ele.id());
              const radius = nodeData?.radius || 30;
              return Math.max(30, radius * 2);
            },
            'height': (ele: NodeSingular) => {
              const nodeData = nodes.find((n) => n.id === ele.id());
              const radius = nodeData?.radius || 30;
              return Math.max(30, radius * 2);
            },
            'shape': (ele: NodeSingular) => {
              const type = ele.data('type');
              return type === 'category' ? 'square' : 'circle';
            },
            'opacity': (ele: NodeSingular) => {
              const confidence = ele.data('confidence');
              return 0.6 + confidence * 0.4;
            },
          },
        },
        {
          selector: 'edge',
          style: {
            'line-color': '#06b6d4',
            'stroke-opacity': 0.3,
            'width': (ele: EdgeSingular) => {
              const strength = ele.data('strength') || 0.5;
              return 1 + strength * 2;
            },
            'opacity': 0.2,
            'target-arrow-color': '#06b6d4',
            'target-arrow-shape': 'triangle',
            'arrow-scale': 1,
          },
        },
        {
          selector: 'node:selected',
          style: {
            'background-color': '#fbbf24',
            'border-width': 3,
            'z-index': 10,
          },
        },
        {
          selector: 'node:hover',
          style: {
            'background-color': '#fcd34d',
            'z-index': 9,
          },
        },
      ],
      layout: {
        name: 'cose',
        directed: false,
        randomize: false,
        nodeSpacing: 10,
        padding: 30,
      },
      wheelSensitivity: 0.1,
      autoungrabify: false,
    });

    cyRef.current = cy;

    // Event handlers
    cy.on('tap', (event) => {
      if (event.target.isNode?.()) {
        const nodeId = event.target.id() as string;
        onNodeClick?.(nodeId);
      }
    });

    cy.on('mouseover', 'node', (event) => {
      const nodeId = event.target.id() as string;
      onNodeHover?.(nodeId);
    });

    cy.on('mouseout', 'node', () => {
      onNodeHover?.(null);
    });

    // Auto-fit view
    setTimeout(() => {
      cy.fit(cy.elements(), 50);
    }, 100);

    return () => {
      cy.destroy();
      cyRef.current = null;
    };
  }, [nodes, edges, selectedNodeId, onNodeHover, onNodeClick]);

  // Update selection
  useEffect(() => {
    if (!cyRef.current) return;
    cyRef.current.elements().selectify();
    cyRef.current.elements().unselect();
    if (selectedNodeId) {
      cyRef.current.getElementById(selectedNodeId).select();
    }
  }, [selectedNodeId]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        height: '100%',
        backgroundColor: 'rgba(15, 23, 42, 0.5)',
      }}
    />
  );
}
