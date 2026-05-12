import React, { useEffect, useRef } from 'react';
import * as d3 from 'd3';
import type { ForgeEntityNode, ForgeRelation } from '../../utils/cpvfGraph';

interface ForgeGraphViewProps {
  nodes: ForgeEntityNode[];
  links: ForgeRelation[];
}

const TYPE_COLOR: Record<string, string> = {
  entity: '#f97316',
  metric: '#22d3ee',
  topic: '#a78bfa',
};

export default function ForgeGraphView({ nodes, links }: ForgeGraphViewProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!svgRef.current) return;

    const svgEl = svgRef.current;
    const width = svgEl.clientWidth || 900;
    const height = svgEl.clientHeight || 420;

    const svg = d3.select(svgEl);
    svg.selectAll('*').remove();

    if (nodes.length === 0) return;

    const simulationNodes = nodes.map((node) => ({ ...node })) as Array<
      ForgeEntityNode & d3.SimulationNodeDatum
    >;
    const simulationLinks = links.map((link) => ({ ...link })) as Array<
      ForgeRelation & d3.SimulationLinkDatum<ForgeEntityNode & d3.SimulationNodeDatum>
    >;

    const simulation = d3
      .forceSimulation(simulationNodes)
      .force(
        'link',
        d3
          .forceLink(simulationLinks)
          .id((d: any) => d.id)
          .distance(90)
          .strength(0.18)
      )
      .force('charge', d3.forceManyBody().strength(-220))
      .force('center', d3.forceCenter(width / 2, height / 2))
      .force(
        'collision',
        d3.forceCollide().radius((d: any) => 8 + d.relevance * 12)
      );

    const link = svg
      .append('g')
      .attr('stroke-opacity', 0.3)
      .selectAll('line')
      .data(simulationLinks)
      .join('line')
      .attr('stroke', '#64748b')
      .attr('stroke-width', (d: any) => 0.5 + Math.min(2.5, d.weight));

    const node = svg
      .append('g')
      .selectAll('circle')
      .data(simulationNodes)
      .join('circle')
      .attr('r', (d: any) => 5 + d.relevance * 10)
      .attr('fill', (d: any) => TYPE_COLOR[d.type] || TYPE_COLOR.entity)
      .attr('stroke', '#020617')
      .attr('stroke-width', 2)
      .call(
        d3
          .drag<SVGCircleElement, ForgeEntityNode & d3.SimulationNodeDatum>()
          .on('start', (event, d) => {
            if (!event.active) simulation.alphaTarget(0.3).restart();
            d.fx = d.x;
            d.fy = d.y;
          })
          .on('drag', (event, d) => {
            d.fx = event.x;
            d.fy = event.y;
          })
          .on('end', (event, d) => {
            if (!event.active) simulation.alphaTarget(0);
            d.fx = null;
            d.fy = null;
          })
      );

    node
      .append('title')
      .text((d: any) => `${d.name} | mentions: ${d.mentions} | pages: ${d.pageCount}`);

    const labels = svg
      .append('g')
      .selectAll('text')
      .data(simulationNodes)
      .join('text')
      .attr('fill', '#cbd5e1')
      .attr('font-size', '10px')
      .attr('font-family', 'JetBrains Mono, monospace')
      .text((d: any) => d.name);

    simulation.on('tick', () => {
      link
        .attr('x1', (d: any) => d.source.x)
        .attr('y1', (d: any) => d.source.y)
        .attr('x2', (d: any) => d.target.x)
        .attr('y2', (d: any) => d.target.y);

      node.attr('cx', (d: any) => d.x).attr('cy', (d: any) => d.y);

      labels.attr('x', (d: any) => (d.x || 0) + 10).attr('y', (d: any) => (d.y || 0) + 4);
    });

    return () => {
      simulation.stop();
    };
  }, [nodes, links]);

  return (
    <svg ref={svgRef} className="h-full w-full" role="img" aria-label="CPVF graph visualization" />
  );
}
