/**
 * CorpusRunnerPanel
 *
 * Multi-model citation presence tester using the 300-query INTENT_CORPUS.
 * Users pick buckets + query limit, we sample the corpus, hit the existing
 * /api/citations/test endpoint, then show a weighted result matrix.
 *
 * Requires Alignment+ tier (same gate as /api/citations/test).
 */
import React, { useState, useCallback, useEffect, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Zap,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  XCircle,
  Minus,
  Loader2,
  AlertTriangle,
  Target,
  BarChart3,
  Info,
  Play,
  RefreshCw,
  ExternalLink,
} from 'lucide-react';
import apiFetch from '../utils/api.js';
import { meetsMinimumTier, type CanonicalTier, type LegacyTier } from '@aivis/shared-types';
import UpgradeWall from './UpgradeWall.js';
import {
  CORPUS_BUCKET_META,
  CORPUS_BY_BUCKET,
  sampleCorpus,
  type IntentBucket,
  type CorpusBucketMeta,
} from '../content/intentCorpus.js';

interface Props {
  /** Pre-fill entity / URL */
  defaultEntity?: string;
  userTier: CanonicalTier | LegacyTier;
}

type RunStatus = 'idle' | 'starting' | 'polling' | 'done' | 'error';

interface QueryRow {
  query: string;
  bucket: IntentBucket;
  weight: number;
  results: Record<string, { mentioned: boolean; position: number; excerpt: string }>;
}

const PLATFORMS = ['chatgpt', 'perplexity', 'claude', 'google_ai'] as const;
const PLATFORM_LABELS: Record<string, string> = {
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  claude: 'Claude',
  google_ai: 'Google AI',
};

const QUERY_LIMITS: { value: number; label: string; tier: CanonicalTier }[] = [
  { value: 10, label: '10 queries', tier: 'starter' },
  { value: 25, label: '25 queries', tier: 'alignment' },
  { value: 50, label: '50 queries', tier: 'signal' },
];

const ALL_BUCKETS: IntentBucket[] = [
  'problem',
  'outcome',
  'comparison',
  'category',
  'decision',
  'pain',
];

const DEFAULT_BUCKETS: IntentBucket[] = ['outcome', 'decision', 'pain'];

function BucketChip({
  meta,
  selected,
  onToggle,
}: {
  meta: CorpusBucketMeta;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-left transition-all ${
        selected
          ? 'border-current bg-current/10'
          : 'border-white/10 bg-white/[0.03] text-white/40 hover:border-white/20 hover:text-white/60'
      }`}
      style={selected ? { borderColor: meta.color + '50', color: meta.color } : undefined}
    >
      <div
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: selected ? meta.color : '#ffffff30' }}
      />
      <div className="min-w-0">
        <p className="text-xs font-semibold leading-tight">{meta.label}</p>
        <p className="text-[10px] leading-tight opacity-60 mt-0.5">
          {CORPUS_BY_BUCKET[meta.id].length} queries
          {meta.weight > 1 && (
            <span className="ml-1 font-semibold" style={{ color: meta.color }}>
              {meta.weight}× weight
            </span>
          )}
        </p>
      </div>
      {selected && (
        <CheckCircle2 className="ml-auto h-3.5 w-3.5 shrink-0" style={{ color: meta.color }} />
      )}
    </button>
  );
}

function MentionIcon({ mentioned }: { mentioned: boolean | null }) {
  if (mentioned === null) return <Minus className="h-3.5 w-3.5 text-white/20" />;
  return mentioned ? (
    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
  ) : (
    <XCircle className="h-3.5 w-3.5 text-white/25" />
  );
}

function WeightedScore({ rows }: { rows: QueryRow[] }) {
  if (!rows.length) return null;

  let totalWeight = 0;
  let weightedHits = 0;

  for (const row of rows) {
    const platforms = Object.values(row.results);
    if (!platforms.length) continue;
    const mentionRate = platforms.filter((p) => p.mentioned).length / platforms.length;
    weightedHits += mentionRate * row.weight;
    totalWeight += row.weight;
  }

  const score = totalWeight > 0 ? Math.round((weightedHits / totalWeight) * 100) : 0;
  const color = score >= 70 ? '#34d399' : score >= 40 ? '#f4b860' : '#f87171';

  return (
    <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3">
      <div
        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg text-xl font-bold"
        style={{ backgroundColor: color + '20', color }}
      >
        {score}
      </div>
      <div>
        <p className="text-sm font-semibold text-white">Weighted Citation Score</p>
        <p className="text-xs text-white/45">
          Decision queries count 3×, outcome/pain 2×, informational 1×
        </p>
      </div>
    </div>
  );
}

export default function CorpusRunnerPanel({ defaultEntity = '', userTier }: Props) {
  const navigate = useNavigate();
  const hasAccess = meetsMinimumTier(userTier, 'alignment');

  const [entity, setEntity] = useState(defaultEntity);
  const [selectedBuckets, setSelectedBuckets] = useState<Set<IntentBucket>>(
    new Set(DEFAULT_BUCKETS)
  );
  const [queryLimit, setQueryLimit] = useState(10);
  const [status, setStatus] = useState<RunStatus>('idle');
  const [testId, setTestId] = useState<string | null>(null);
  const [rows, setRows] = useState<QueryRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [bucketFilter, setBucketFilter] = useState<IntentBucket | 'all'>('all');
  const pollRef = useRef<number | null>(null);

  useEffect(() => {
    if (defaultEntity && !entity) setEntity(defaultEntity);
  }, [defaultEntity]);

  useEffect(
    () => () => {
      if (pollRef.current) clearInterval(pollRef.current);
    },
    []
  );

  const toggleBucket = useCallback((id: IntentBucket) => {
    setSelectedBuckets((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const buildQueryRows = useCallback(
    (queries: string[], results: any[]): QueryRow[] => {
      // Map each query string back to its bucket using prefix match on templates
      const buckets = [...selectedBuckets];
      const queryBucketMap = new Map<string, { bucket: IntentBucket; weight: number }>();

      for (const bucket of buckets) {
        const meta = CORPUS_BUCKET_META.find((m) => m.id === bucket)!;
        for (const q of CORPUS_BY_BUCKET[bucket]) {
          const resolved = q.template.replace(/\[ENTITY\]/g, entity || 'your brand');
          queryBucketMap.set(resolved, { bucket: bucket, weight: meta.weight });
        }
      }

      const rowMap = new Map<string, QueryRow>();
      for (const query of queries) {
        const meta = queryBucketMap.get(query);
        rowMap.set(query, {
          query,
          bucket: meta?.bucket ?? 'problem',
          weight: meta?.weight ?? 1,
          results: {},
        });
      }

      for (const r of results) {
        const row = rowMap.get(r.query);
        if (row) {
          row.results[r.platform] = {
            mentioned: r.mentioned,
            position: r.position,
            excerpt: r.excerpt || '',
          };
        }
      }

      return [...rowMap.values()];
    },
    [selectedBuckets, entity]
  );

  const pollTest = useCallback(
    (id: string, initialQueries: string[]) => {
      const poll = async () => {
        try {
          const res = await apiFetch(`/api/citations/test/${id}`);
          if (!res.ok) return;
          const data = await res.json();
          const test = data?.test;
          if (!test) return;

          if (test.status === 'completed') {
            if (pollRef.current) clearInterval(pollRef.current);
            const built = buildQueryRows(test.queries ?? initialQueries, test.results ?? []);
            setRows(built);
            setStatus('done');
          } else if (test.status === 'failed') {
            if (pollRef.current) clearInterval(pollRef.current);
            setError(test.error || 'Corpus probe failed');
            setStatus('error');
          }
        } catch {
          // silently retry
        }
      };
      poll();
      pollRef.current = window.setInterval(poll, 4000);
    },
    [buildQueryRows]
  );

  const handleRun = useCallback(async () => {
    if (!entity.trim() || !selectedBuckets.size) return;

    setStatus('starting');
    setError(null);
    setRows([]);
    setTestId(null);

    const buckets = [...selectedBuckets] as IntentBucket[];
    const queries = sampleCorpus(buckets, queryLimit, entity.trim());

    if (!queries.length) {
      setError('No queries could be sampled from selected buckets');
      setStatus('error');
      return;
    }

    try {
      const res = await apiFetch('/api/citations/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: entity.startsWith('http') ? entity : `https://${entity}`,
          queries,
          query_source: 'corpus',
          query_generation: {
            method: 'intent_corpus',
            buckets,
            entity,
            query_count: queries.length,
          },
        }),
        timeoutMs: 30000,
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error || `Start failed (${res.status})`);
      }

      const data = await res.json();
      const id = data?.test?.id || data?.id;
      if (!id) throw new Error('No test ID returned');

      setTestId(id);
      setStatus('polling');
      pollTest(id, queries);
    } catch (err: any) {
      setError(String(err?.message || 'Failed to start corpus probe'));
      setStatus('error');
    }
  }, [entity, selectedBuckets, queryLimit, pollTest]);

  if (!hasAccess) {
    return (
      <UpgradeWall
        requiredTier="alignment"
        feature="Corpus Probe"
        description="Run 300 real-world intent queries across all AI models to find where your brand is visible — and where it isn't."
      />
    );
  }

  const maxLimit = meetsMinimumTier(userTier, 'signal')
    ? 50
    : meetsMinimumTier(userTier, 'alignment')
      ? 25
      : 10;

  const visibleRows = bucketFilter === 'all' ? rows : rows.filter((r) => r.bucket === bucketFilter);

  const isRunning = status === 'starting' || status === 'polling';

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <div>
        <div className="flex items-center gap-2">
          <BarChart3 className="h-5 w-5 text-[#c8a96e]" />
          <h2 className="text-lg font-semibold text-white">Corpus Probe</h2>
          <span className="rounded border border-[#c8a96e]/30 bg-[#c8a96e]/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#c8a96e]">
            300 queries
          </span>
        </div>
        <p className="mt-1 text-sm text-white/45">
          Test your brand against real-world intent queries across ChatGPT, Perplexity, Claude, and
          Google AI. Decision queries score 3× — these are the ones that drive revenue.
        </p>
      </div>

      {/* ── Config card ── */}
      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-4">
        {/* Entity input */}
        <div>
          <label className="mb-1.5 block text-xs font-medium text-white/60">
            Brand / domain to test
          </label>
          <input
            type="text"
            value={entity}
            onChange={(e) => setEntity(e.target.value)}
            placeholder="yourcompany.com or your brand name"
            className="w-full rounded-lg border border-white/10 bg-[#0d0d0f] px-3 py-2 text-sm text-white placeholder-white/25 focus:border-[#c8a96e]/50 focus:outline-none focus:ring-1 focus:ring-[#c8a96e]/20 transition"
          />
        </div>

        {/* Bucket selector */}
        <div>
          <div className="mb-2 flex items-center justify-between">
            <label className="text-xs font-medium text-white/60">Intent buckets</label>
            <div className="flex gap-2 text-[10px]">
              <button
                type="button"
                className="text-white/40 hover:text-white/70 transition-colors"
                onClick={() => setSelectedBuckets(new Set(ALL_BUCKETS))}
              >
                All
              </button>
              <span className="text-white/20">·</span>
              <button
                type="button"
                className="text-white/40 hover:text-white/70 transition-colors"
                onClick={() => setSelectedBuckets(new Set(DEFAULT_BUCKETS))}
              >
                High intent
              </button>
              <span className="text-white/20">·</span>
              <button
                type="button"
                className="text-white/40 hover:text-white/70 transition-colors"
                onClick={() => setSelectedBuckets(new Set(['decision']))}
              >
                Decision only
              </button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {CORPUS_BUCKET_META.map((meta) => (
              <BucketChip
                key={meta.id}
                meta={meta}
                selected={selectedBuckets.has(meta.id)}
                onToggle={() => toggleBucket(meta.id)}
              />
            ))}
          </div>
        </div>

        {/* Query limit */}
        <div>
          <label className="mb-1.5 block text-xs font-medium text-white/60">
            Query sample size
          </label>
          <div className="flex gap-2">
            {QUERY_LIMITS.map((opt) => {
              const unlocked = meetsMinimumTier(userTier, opt.tier);
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={!unlocked || opt.value > maxLimit}
                  onClick={() => setQueryLimit(opt.value)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-all ${
                    queryLimit === opt.value
                      ? 'border-[#c8a96e]/60 bg-[#c8a96e]/15 text-[#c8a96e]'
                      : unlocked
                        ? 'border-white/10 text-white/50 hover:border-white/20 hover:text-white/70'
                        : 'cursor-not-allowed border-white/5 text-white/20'
                  }`}
                >
                  {opt.label}
                  {!unlocked && <span className="ml-1 text-[9px] opacity-60">↑ tier</span>}
                </button>
              );
            })}
          </div>
        </div>

        {/* Run button */}
        <button
          type="button"
          disabled={isRunning || !entity.trim() || !selectedBuckets.size}
          onClick={handleRun}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#c8a96e] px-4 py-2.5 text-sm font-semibold text-[#1a1208] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {isRunning ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {status === 'starting' ? 'Starting probe…' : `Testing ${queryLimit} queries…`}
            </>
          ) : status === 'done' ? (
            <>
              <RefreshCw className="h-4 w-4" />
              Re-run Corpus Probe
            </>
          ) : (
            <>
              <Play className="h-4 w-4" />
              Run {queryLimit} Query Corpus Probe
            </>
          )}
        </button>

        {/* Polling status */}
        {status === 'polling' && testId && (
          <div className="flex items-center gap-2 rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" />
            Running queries across models — this takes 60–180 seconds depending on query count.
          </div>
        )}
      </div>

      {/* ── Error ── */}
      {status === 'error' && error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-500/20 bg-red-500/5 p-4 text-sm text-red-300">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-medium">Probe failed</p>
            <p className="text-xs opacity-70 mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {/* ── Results ── */}
      {status === 'done' && rows.length > 0 && (
        <div className="space-y-4">
          {/* Weighted score */}
          <WeightedScore rows={rows} />

          {/* Bucket filter tabs */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setBucketFilter('all')}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-all ${
                bucketFilter === 'all'
                  ? 'border-white/30 bg-white/10 text-white'
                  : 'border-white/10 text-white/40 hover:text-white/60'
              }`}
            >
              All ({rows.length})
            </button>
            {CORPUS_BUCKET_META.filter((m) => rows.some((r) => r.bucket === m.id)).map((meta) => {
              const count = rows.filter((r) => r.bucket === meta.id).length;
              const hits = rows
                .filter((r) => r.bucket === meta.id)
                .flatMap((r) => Object.values(r.results))
                .filter((r) => r.mentioned).length;
              return (
                <button
                  key={meta.id}
                  type="button"
                  onClick={() => setBucketFilter(meta.id)}
                  className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-all ${
                    bucketFilter === meta.id
                      ? 'border-current'
                      : 'border-white/10 text-white/40 hover:text-white/60'
                  }`}
                  style={
                    bucketFilter === meta.id
                      ? {
                          borderColor: meta.color + '50',
                          color: meta.color,
                          backgroundColor: meta.color + '15',
                        }
                      : undefined
                  }
                >
                  {meta.label} ({count})
                  {hits > 0 && <span className="ml-1 text-emerald-400">{hits}✓</span>}
                </button>
              );
            })}
          </div>

          {/* Result matrix */}
          <div className="overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-white/10 bg-white/[0.02]">
                  <th className="px-4 py-2.5 text-left text-xs font-medium text-white/40">Query</th>
                  <th className="px-3 py-2.5 text-center text-xs font-medium text-white/40 w-20">
                    Bucket
                  </th>
                  {PLATFORMS.map((p) => (
                    <th
                      key={p}
                      className="px-3 py-2.5 text-center text-xs font-medium text-white/40 w-24"
                    >
                      {PLATFORM_LABELS[p]}
                    </th>
                  ))}
                  <th className="px-3 py-2.5 text-center text-xs font-medium text-white/40 w-16">
                    Wt.
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row, i) => {
                  const bucketMeta = CORPUS_BUCKET_META.find((m) => m.id === row.bucket)!;
                  const isExpanded = expandedRow === row.query;
                  const hasExcerpt = Object.values(row.results).some((r) => r.excerpt);
                  const mentionCount = Object.values(row.results).filter((r) => r.mentioned).length;

                  return (
                    <React.Fragment key={row.query}>
                      <tr
                        className={`border-b border-white/5 transition-colors hover:bg-white/[0.02] ${
                          isExpanded ? 'bg-white/[0.03]' : ''
                        } ${i % 2 === 0 ? '' : 'bg-white/[0.01]'}`}
                      >
                        {/* Query text */}
                        <td className="px-4 py-2.5">
                          <div className="flex items-start gap-2">
                            {hasExcerpt && (
                              <button
                                type="button"
                                onClick={() => setExpandedRow(isExpanded ? null : row.query)}
                                className="mt-0.5 text-white/30 hover:text-white/60 transition-colors shrink-0"
                              >
                                {isExpanded ? (
                                  <ChevronDown className="h-3.5 w-3.5" />
                                ) : (
                                  <ChevronRight className="h-3.5 w-3.5" />
                                )}
                              </button>
                            )}
                            <span
                              className={`text-xs leading-snug ${mentionCount > 0 ? 'text-white/80' : 'text-white/40'}`}
                            >
                              {row.query}
                            </span>
                          </div>
                        </td>
                        {/* Bucket badge */}
                        <td className="px-3 py-2.5 text-center">
                          <span
                            className="inline-block rounded px-1.5 py-0.5 text-[10px] font-medium"
                            style={{
                              color: bucketMeta.color,
                              backgroundColor: bucketMeta.color + '15',
                            }}
                          >
                            {bucketMeta.label.split('-')[0].trim()}
                          </span>
                        </td>
                        {/* Per-platform results */}
                        {PLATFORMS.map((platform) => {
                          const r = row.results[platform] ?? null;
                          return (
                            <td key={platform} className="px-3 py-2.5 text-center">
                              <div className="flex items-center justify-center">
                                {r === null ? (
                                  <Minus className="h-3.5 w-3.5 text-white/15" />
                                ) : r.mentioned ? (
                                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                                ) : (
                                  <XCircle className="h-3.5 w-3.5 text-white/20" />
                                )}
                              </div>
                            </td>
                          );
                        })}
                        {/* Weight */}
                        <td className="px-3 py-2.5 text-center">
                          <span
                            className="text-[11px] font-bold"
                            style={{
                              color:
                                row.weight === 3
                                  ? '#f87171'
                                  : row.weight === 2
                                    ? '#fb923c'
                                    : '#ffffff40',
                            }}
                          >
                            {row.weight}×
                          </span>
                        </td>
                      </tr>
                      {/* Expanded excerpt row */}
                      {isExpanded && (
                        <tr className="border-b border-white/5 bg-white/[0.03]">
                          <td colSpan={2 + PLATFORMS.length + 1} className="px-4 pb-3 pt-1">
                            <div className="space-y-2">
                              {PLATFORMS.map((platform) => {
                                const r = row.results[platform];
                                if (!r?.excerpt) return null;
                                return (
                                  <div key={platform} className="flex gap-2">
                                    <span className="shrink-0 text-[10px] font-semibold text-white/40 w-16 pt-0.5">
                                      {PLATFORM_LABELS[platform]}
                                    </span>
                                    <p className="text-[11px] text-white/50 leading-relaxed line-clamp-2">
                                      {r.excerpt}
                                    </p>
                                  </div>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* View full test */}
          {testId && (
            <div className="flex justify-end">
              <Link
                to={`/app/reports`}
                className="flex items-center gap-1.5 text-xs text-white/40 hover:text-white/70 transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                View full test in Reports
              </Link>
            </div>
          )}
        </div>
      )}

      {/* ── Empty idle state ── */}
      {status === 'idle' && (
        <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.01] py-12 text-center">
          <Target className="mx-auto h-8 w-8 text-white/15" />
          <p className="mt-3 text-sm text-white/30">Select buckets and run the corpus probe</p>
          <p className="mt-1 text-xs text-white/20">
            Decision queries are weighted 3× because they drive actual purchase decisions
          </p>
        </div>
      )}
    </div>
  );
}
