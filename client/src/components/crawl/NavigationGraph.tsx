import React, { useEffect, useMemo, useRef, useState } from 'react';
import cytoscape, { type Core, type ElementDefinition } from 'cytoscape';
import { Network } from 'lucide-react';
import type { NavGraphNode, NavNodeStatus, NavigationGraphData } from '../../api.js';

/**
 * Navigation Graph: the pages of one crawl as nodes and the internal links
 * the crawl observed in their HTML as edges. Nothing here is inferred from
 * URL paths or sitemap order; every edge carries the page it was seen on.
 */

export type NavFilter = 'all' | 'orphaned' | 'highly_linked' | 'unaudited' | 'failed' | 'deep';

const STATUS_COLORS: Record<NavNodeStatus, string> = {
  audited: '#34d399',
  crawled: '#38bdf8',
  discovered: '#94a3b8',
  failed: '#f87171',
  orphaned: '#fbbf24',
};

const STATUS_LABELS: Record<NavNodeStatus, string> = {
  audited: 'Audited',
  crawled: 'Crawled, not audited',
  discovered: 'Linked, not crawled',
  failed: 'Failed or broken',
  orphaned: 'Orphaned (no links in)',
};

const FILTERS: Array<{ key: NavFilter; label: string }> = [
  { key: 'all', label: 'All pages' },
  { key: 'orphaned', label: 'Orphaned' },
  { key: 'highly_linked', label: 'Highly linked' },
  { key: 'unaudited', label: 'Not audited' },
  { key: 'failed', label: 'Crawl failures' },
  { key: 'deep', label: 'Deeply buried' },
];

export function matchesFilter(node: NavGraphNode, filter: NavFilter): boolean {
  switch (filter) {
    case 'orphaned':
      return node.flags.orphaned;
    case 'highly_linked':
      return node.flags.highly_linked;
    case 'unaudited':
      return node.crawl_status === 'checked' && node.flags.unaudited;
    case 'failed':
      return node.flags.broken;
    case 'deep':
      return node.flags.deep;
    default:
      return true;
  }
}

function shortPath(url: string): string {
  try {
    const u = new URL(url);
    return u.pathname === '/' ? u.hostname : u.pathname;
  } catch {
    return url;
  }
}

function GraphCanvas({
  data,
  filter,
  selectedId,
  onSelect,
}: {
  data: NavigationGraphData;
  filter: NavFilter;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const cyRef = useRef<Core | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  // Build the graph once per data set.
  useEffect(() => {
    if (!containerRef.current) return;
    const maxIn = Math.max(1, ...data.nodes.map((n) => n.inbound));
    const elements: ElementDefinition[] = [
      ...data.nodes.map((n) => ({
        data: {
          id: n.id,
          label: shortPath(n.url),
          color: STATUS_COLORS[n.status],
          size: 14 + Math.round((n.inbound / maxIn) * 36),
        },
      })),
      ...data.edges.map((e, i) => ({ data: { id: `e${i}`, source: e.source, target: e.target } })),
    ];
    let cy: Core;
    try {
      cy = cytoscape({
        container: containerRef.current,
        elements,
        style: [
          {
            selector: 'node',
            style: {
              'background-color': 'data(color)',
              width: 'data(size)',
              height: 'data(size)',
              label: 'data(label)',
              'font-size': 9,
              color: '#e2e8f0',
              'text-valign': 'bottom',
              'text-margin-y': 3,
              'text-max-width': '120px',
              'text-wrap': 'ellipsis',
            },
          },
          {
            selector: 'edge',
            style: {
              width: 1,
              'line-color': '#64748b',
              'target-arrow-color': '#64748b',
              'target-arrow-shape': 'triangle',
              'arrow-scale': 0.6,
              'curve-style': 'bezier',
              opacity: 0.45,
            },
          },
          { selector: '.dim', style: { opacity: 0.12 } },
          { selector: '.picked', style: { 'border-width': 3, 'border-color': '#ffffff' } },
          {
            selector: 'edge.picked',
            style: {
              'line-color': '#e2e8f0',
              'target-arrow-color': '#e2e8f0',
              opacity: 1,
              width: 2,
            },
          },
        ],
        layout: { name: 'cose', animate: false, padding: 20, nodeRepulsion: () => 8000 } as any,
        wheelSensitivity: 0.2,
      });
    } catch {
      return;
    }
    cy.on('tap', 'node', (evt) => onSelectRef.current(evt.target.id()));
    cyRef.current = cy;
    return () => {
      cy.destroy();
      cyRef.current = null;
    };
  }, [data]);

  // Apply filter and selection without rebuilding the layout.
  useEffect(() => {
    const cy = cyRef.current;
    if (!cy) return;
    const byId = new Map(data.nodes.map((n) => [n.id, n]));
    cy.batch(() => {
      cy.elements().removeClass('dim picked');
      if (filter !== 'all') {
        cy.nodes().forEach((n) => {
          const node = byId.get(n.id());
          if (node && !matchesFilter(node, filter)) n.addClass('dim');
        });
        cy.edges().addClass('dim');
      }
      if (selectedId) {
        const sel = cy.getElementById(selectedId);
        sel.removeClass('dim').addClass('picked');
        sel.connectedEdges().removeClass('dim').addClass('picked');
        sel.neighborhood('node').removeClass('dim');
      }
    });
  }, [data, filter, selectedId]);

  return (
    <div
      ref={containerRef}
      className="h-[460px] w-full rounded-lg border border-white/[0.06] bg-black/30"
      role="img"
      aria-label={`Navigation graph with ${data.nodes.length} pages and ${data.edges.length} internal links. Use the page list below to inspect pages with a keyboard.`}
    />
  );
}

function NodeDetails({
  node,
  data,
  onSelect,
  onAudit,
}: {
  node: NavGraphNode;
  data: NavigationGraphData;
  onSelect: (id: string) => void;
  onAudit: (url: string) => void;
}) {
  const inbound = data.edges.filter((e) => e.target === node.id);
  const outbound = data.edges.filter((e) => e.source === node.id);
  const trust = node.trust;
  const crawlLabel: Record<NavGraphNode['crawl_status'], string> = {
    checked: 'Checked',
    failed: 'Failed',
    skipped: 'Skipped',
    pending: 'Not checked yet',
    not_crawled: 'Linked to, but outside this crawl',
  };
  const auditLabel = !trust
    ? 'Not audited'
    : trust.state === 'available'
      ? `Audited ${trust.audited_at ? new Date(trust.audited_at).toLocaleDateString() : ''}${trust.stale ? ' (over 30 days ago)' : ''}`
      : trust.state === 'audit_running'
        ? 'Audit running'
        : trust.state === 'audit_failed'
          ? `Audit failed: ${trust.reason}`
          : trust.state === 'audit_incomplete'
            ? 'Audit incomplete'
            : 'Not audited';

  const linkList = (items: typeof inbound, side: 'source' | 'target') => (
    <ul className="max-h-40 overflow-auto space-y-0.5">
      {items.slice(0, 50).map((e) => (
        <li key={`${e.source}>${e.target}`}>
          <button
            type="button"
            onClick={() => onSelect(e[side])}
            className="text-left text-[11px] text-white/60 hover:text-white underline-offset-2 hover:underline break-all"
          >
            {e[side]}
          </button>
        </li>
      ))}
      {items.length > 50 && (
        <li className="text-[11px] text-white/30">and {items.length - 50} more</li>
      )}
    </ul>
  );

  return (
    <div
      className="rounded-lg border border-white/[0.08] bg-white/[0.02] p-3 space-y-2 text-xs text-white/70"
      aria-live="polite"
    >
      <p className="text-sm text-white break-all">{node.title || node.url}</p>
      <a
        href={node.url}
        target="_blank"
        rel="noreferrer noopener"
        className="block text-[11px] text-cyan-300 break-all"
      >
        {node.url}
      </a>
      <div className="grid grid-cols-2 gap-1">
        <span>Status: {STATUS_LABELS[node.status]}</span>
        <span>Crawl: {crawlLabel[node.crawl_status]}</span>
        {node.http_status_code != null && <span>HTTP: {node.http_status_code}</span>}
        {node.depth != null && <span>Depth: {node.depth}</span>}
        <span>Links in: {node.inbound}</span>
        <span>Links out: {node.outbound}</span>
        {node.readiness_score != null && <span>Readiness: {node.readiness_score}</span>}
        <span className="col-span-2">Audit: {auditLabel}</span>
      </div>
      {node.crawl_status !== 'not_crawled' &&
        (!trust || trust.state !== 'available' || trust.stale) &&
        trust?.state !== 'audit_running' && (
          <button
            type="button"
            onClick={() => onAudit(node.url)}
            className="rounded border border-white/15 px-2 py-1 text-[11px] text-white hover:bg-white/[0.06]"
          >
            {trust?.state === 'available' ? 'Re-audit this page' : 'Audit this page'}
          </button>
        )}
      <div>
        <p className="text-[10px] uppercase tracking-wider text-white/30 mb-1">
          Linked from ({inbound.length})
        </p>
        {inbound.length === 0 ? (
          <p className="text-[11px] text-white/40">No page in this crawl links here.</p>
        ) : (
          linkList(inbound, 'source')
        )}
      </div>
      <div>
        <p className="text-[10px] uppercase tracking-wider text-white/30 mb-1">
          Links to ({outbound.length})
        </p>
        {outbound.length === 0 ? (
          <p className="text-[11px] text-white/40">No internal links seen on this page.</p>
        ) : (
          linkList(outbound, 'target')
        )}
      </div>
      {inbound[0] && (
        <p className="text-[10px] text-white/30">
          Links were read from each page&apos;s HTML during crawl{' '}
          {inbound[0].provenance.crawl_job_id.slice(0, 8)}
          {inbound[0].provenance.observed_at &&
            `, ${new Date(inbound[0].provenance.observed_at).toLocaleString()}`}
          .
        </p>
      )}
    </div>
  );
}

export default function NavigationGraph({
  data,
  onAudit,
}: {
  data: NavigationGraphData;
  onAudit: (url: string) => void;
}) {
  const [filter, setFilter] = useState<NavFilter>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = data.nodes.find((n) => n.id === selectedId) ?? null;
  const visible = useMemo(() => data.nodes.filter((n) => matchesFilter(n, filter)), [data, filter]);
  const m = data.metrics;

  if (!data.available) {
    return (
      <section className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4">
        <h2 className="text-sm font-semibold text-white flex items-center gap-2 mb-2">
          <Network className="h-4 w-4 text-cyan-400" />
          Navigation Graph
        </h2>
        <p className="text-xs text-white/50">{data.message}</p>
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-white flex items-center gap-2">
          <Network className="h-4 w-4 text-cyan-400" />
          Navigation Graph
        </h2>
        <p className="text-[11px] text-white/40">
          {m.pages} pages · {m.links} internal links · deepest page {m.max_depth} clicks from the
          start
        </p>
      </div>

      <div className="flex flex-wrap gap-1" role="group" aria-label="Filter pages">
        {FILTERS.map((f) => {
          const count =
            f.key === 'all'
              ? m.pages
              : f.key === 'orphaned'
                ? m.orphaned
                : f.key === 'highly_linked'
                  ? m.highly_linked
                  : f.key === 'unaudited'
                    ? m.unaudited
                    : f.key === 'failed'
                      ? m.broken
                      : m.deep;
          return (
            <button
              key={f.key}
              type="button"
              aria-pressed={filter === f.key}
              onClick={() => setFilter(f.key)}
              className={`rounded-full border px-2.5 py-0.5 text-[11px] ${
                filter === f.key
                  ? 'border-cyan-400/60 bg-cyan-400/10 text-white'
                  : 'border-white/10 text-white/60 hover:text-white'
              }`}
            >
              {f.label} ({count})
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-3 text-[11px] text-white/50">
        {(Object.keys(STATUS_COLORS) as NavNodeStatus[]).map((s) => (
          <span key={s} className="inline-flex items-center gap-1">
            <span
              className="inline-block h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: STATUS_COLORS[s] }}
            />
            {STATUS_LABELS[s]}
          </span>
        ))}
        <span>Bigger circle = more links in (highly linked: {m.highly_linked_threshold}+).</span>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
        <div className="lg:col-span-2">
          <GraphCanvas
            data={data}
            filter={filter}
            selectedId={selectedId}
            onSelect={setSelectedId}
          />
        </div>
        <div>
          {selected ? (
            <NodeDetails node={selected} data={data} onSelect={setSelectedId} onAudit={onAudit} />
          ) : (
            <p className="text-xs text-white/40 p-3">
              Click a page in the graph or the list to see its links and status.
            </p>
          )}
        </div>
      </div>

      <div>
        <p className="text-[10px] uppercase tracking-wider text-white/30 mb-1">
          Pages in this view ({visible.length})
        </p>
        <ul className="max-h-48 overflow-auto divide-y divide-white/[0.04]">
          {visible.map((n) => (
            <li key={n.id}>
              <button
                type="button"
                onClick={() => setSelectedId(n.id)}
                aria-current={selectedId === n.id}
                className="w-full flex items-center gap-2 py-1 px-1 text-left text-[11px] text-white/60 hover:text-white"
              >
                <span
                  className="inline-block h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: STATUS_COLORS[n.status] }}
                />
                <span className="truncate flex-1">{n.url}</span>
                <span className="shrink-0">in {n.inbound}</span>
                <span className="shrink-0">out {n.outbound}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
      {data.truncated && (
        <p className="text-[11px] text-amber-300">
          Very large link set: the graph shows the first {data.nodes.length} pages.
        </p>
      )}
    </section>
  );
}
