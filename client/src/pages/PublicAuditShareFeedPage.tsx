import { useEffect, useMemo, useState } from 'react';
import { Rss, Database, Network, ExternalLink, Copy } from 'lucide-react';
import PublicPageFrame from '../components/PublicPageFrame.js';
import { usePageMeta } from '../hooks/usePageMeta.js';

type FeedNode = {
  id: string;
  entity: string;
  audited_url: string;
  share_url: string;
  visibility_score: number;
  benchmark_delta: number;
  benchmark_band: 'leader' | 'above_average' | 'baseline' | 'at_risk';
  case_study_tag: 'benchmark_win' | 'improving_signal' | 'needs_remediation';
  created_at: string;
};

type KnowledgeFeedResponse = {
  kind: 'knowledge_nodes';
  generated_at: string;
  average_score: number;
  count: number;
  sources: {
    rss: string;
    knowledge: string;
    dataset: string;
  };
  nodes: FeedNode[];
};

function bandClass(band: FeedNode['benchmark_band']): string {
  if (band === 'leader') return 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200';
  if (band === 'above_average') return 'border-cyan-500/35 bg-cyan-500/10 text-cyan-200';
  if (band === 'baseline') return 'border-amber-500/35 bg-amber-500/10 text-amber-200';
  return 'border-red-500/35 bg-red-500/10 text-red-200';
}

async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    return false;
  }
}

export default function PublicAuditShareFeedPage() {
  const [feed, setFeed] = useState<KnowledgeFeedResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'failed'>('idle');

  usePageMeta({
    title: 'Public Audit Share Feed',
    description:
      'Public RSS + knowledge/dataset feed of successful non-timeout AiVIS Cite Ledger share snapshots with benchmark context.',
    path: '/share/audits',
  });

  useEffect(() => {
    let canceled = false;
    async function loadFeed() {
      try {
        const response = await fetch('/api/public/audit-share-feed?format=knowledge&limit=100');
        if (!response.ok) {
          throw new Error(`Feed request failed (${response.status})`);
        }
        const payload = (await response.json()) as KnowledgeFeedResponse;
        if (!canceled) {
          setFeed(payload);
          setError(null);
        }
      } catch (err) {
        if (!canceled) {
          const message = err instanceof Error ? err.message : 'Failed to load public share feed';
          setError(message);
        }
      }
    }
    loadFeed();
    return () => {
      canceled = true;
    };
  }, []);

  const generatedLabel = useMemo(() => {
    if (!feed?.generated_at) return 'Not available';
    return new Date(feed.generated_at).toLocaleString();
  }, [feed?.generated_at]);

  return (
    <PublicPageFrame
      icon={Network}
      title="Public Audit Share Feed"
      subtitle="Only successful, live, publicly shared audit snapshots with benchmark and case-study context."
      maxWidthClass="max-w-5xl"
    >
      <div className="space-y-4">
        <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-4 sm:p-5">
          <p className="text-sm text-white/70 leading-7">
            Feed outputs are aligned for external ingestion in three formats: RSS, knowledge nodes,
            and schema Dataset JSON. Every entry maps to an active public share link from a
            completed live audit, excluding deterministic timeout fallbacks.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
            <a
              href="/api/public/audit-share-feed?format=rss"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-white/85 hover:bg-white/10"
            >
              <Rss className="h-3.5 w-3.5" /> RSS
            </a>
            <a
              href="/api/public/audit-share-feed?format=knowledge"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-white/85 hover:bg-white/10"
            >
              <Network className="h-3.5 w-3.5" /> Knowledge JSON
            </a>
            <a
              href="/api/public/audit-share-feed?format=dataset"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-white/85 hover:bg-white/10"
            >
              <Database className="h-3.5 w-3.5" /> Dataset JSON
            </a>
            <button
              type="button"
              onClick={async () => {
                const ok = await copyText(
                  window.location.origin + '/api/public/audit-share-feed?format=rss'
                );
                setCopyState(ok ? 'copied' : 'failed');
                window.setTimeout(() => setCopyState('idle'), 1600);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-emerald-200 hover:bg-emerald-500/20"
            >
              <Copy className="h-3.5 w-3.5" />
              {copyState === 'copied'
                ? 'Copied RSS URL'
                : copyState === 'failed'
                  ? 'Copy failed'
                  : 'Copy RSS URL'}
            </button>
          </div>

          <p className="mt-3 text-xs text-white/45">
            Generated: {generatedLabel}
            {feed ? ` · Entries: ${feed.count} · Average score: ${feed.average_score}` : ''}
          </p>
        </div>

        {/* Own-domain CTA */}
        <div className="rounded-xl border border-[#5dcaa5]/20 bg-[#5dcaa5]/5 p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <p className="text-sm text-white/70">
            <span className="font-semibold text-white">Audit your own domain</span>
            {' '}— free visibility score, no credit card required.
          </p>
          <a
            href="/analyze"
            className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#5dcaa5] text-black hover:bg-[#4db894] transition-colors"
          >
            Start free →
          </a>
        </div>

        {error && (
          <div className="rounded-xl border border-red-400/30 bg-red-500/10 p-4 text-sm text-red-100">
            {error}
          </div>
        )}

        <div className="grid gap-3">
          {feed?.nodes.map((node) => (
            <article
              key={node.id}
              className="rounded-xl border border-white/10 bg-charcoal-deep p-4"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0">
                  <h3 className="text-base font-semibold text-white truncate">{node.entity}</h3>
                  <p className="mt-1 text-xs text-white/55 break-all">{node.audited_url}</p>
                </div>
                <div className="text-right">
                  <p className="text-xl font-bold text-white">{node.visibility_score}</p>
                  <p className="text-xs text-white/55">Visibility score</p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                <span
                  className={`rounded-full border px-2.5 py-1 ${bandClass(node.benchmark_band)}`}
                >
                  {node.benchmark_band.replace('_', ' ')}
                </span>
                <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-white/75">
                  {node.case_study_tag.replace('_', ' ')}
                </span>
                <span className="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-white/75">
                  Delta vs feed avg: {node.benchmark_delta > 0 ? '+' : ''}
                  {node.benchmark_delta}
                </span>
              </div>

              <div className="mt-3">
                <a
                  href={node.share_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-sm text-white/85 hover:bg-white/10"
                >
                  <ExternalLink className="h-4 w-4" /> Open public snapshot
                </a>
              </div>
            </article>
          ))}

          {feed && feed.nodes.length === 0 && (
            <div className="rounded-xl border border-white/10 bg-charcoal-deep p-5 text-sm text-white/65">
              No successful live public share links are available yet.
            </div>
          )}
        </div>
      </div>
    </PublicPageFrame>
  );
}

