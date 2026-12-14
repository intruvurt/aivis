import React, { useEffect, useRef } from 'react';
import * as d3 from 'd3';
import { Entity, Relation } from '../services/geminiService.js';

interface GraphViewProps {
  nodes: Entity[];
  links: Relation[];
}

export const GraphView: React.FC<GraphViewProps> = ({ nodes, links }) => {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!svgRef.current || nodes.length === 0) return;

    const width = svgRef.current.clientWidth;
    const height = svgRef.current.clientHeight;

    const svg = d3.select(svgRef.current);
    svg.selectAll('*').remove();

    const simulation = d3
      .forceSimulation(nodes as any)
      .force(
        'link',
        d3
          .forceLink(links)
          .id((d: any) => d.id)
          .distance(100)
      )
      .force('charge', d3.forceManyBody().strength(-300))
      .force('center', d3.forceCenter(width / 2, height / 2));

    const link = svg
      .append('g')
      .selectAll('line')
      .data(links)
      .enter()
      .append('line')
      .attr('stroke', '#4a4a4a')
      .attr('stroke-opacity', 0.6)
      .attr('stroke-width', 1);

    const node = svg
      .append('g')
      .selectAll('g')
      .data(nodes)
      .enter()
      .append('g')
      .call(
        d3
          .drag<any, any>()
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
      .append('circle')
      .attr('r', (d) => 5 + d.relevance * 10)
      .attr('fill', '#f97316')
      .attr('stroke', '#0a0a0a')
      .attr('stroke-width', 2);

    node
      .append('text')
      .text((d) => d.name)
      .attr('x', 14)
      .attr('y', 4)
      .attr('fill', '#cbd5e1')
      .attr('font-size', '11px')
      .attr('font-family', 'monospace');

    simulation.on('tick', () => {
      link
        .attr('x1', (d: any) => d.source.x)
        .attr('y1', (d: any) => d.source.y)
        .attr('x2', (d: any) => d.target.x)
        .attr('y2', (d: any) => d.target.y);

      node.attr('transform', (d: any) => `translate(${d.x},${d.y})`);
    });

    return () => simulation.stop();
  }, [nodes, links]);

  return (
    <div className="w-full h-full bg-[#050505] border border-white/5 rounded-lg overflow-hidden relative">
      <div className="absolute top-4 left-4 z-10">
        <span className="text-[10px] font-mono text-orange-500 uppercase tracking-widest bg-orange-500/10 px-2 py-1 rounded border border-orange-500/20">
          MPEGS: Live Entity Graph
        </span>
      </div>
      <svg ref={svgRef} className="w-full h-full" />
    </div>
  );
};
