import { useEffect, useMemo, useState } from 'react';
import { listCitationTests } from '../api.js';
import { ArrowRight, Loader2 } from 'lucide-react';

const QUERY_SOURCE_LABELS: Record<string, string> = {
  user_authored: 'Your queries',
  system_generated: 'Generated queries',
  audit_probe: 'Audit check',
  multi_model_deterministic: 'Audit check (multi-model)',
  corpus: 'Corpus probe',
};

function querySourceLabel(source?: string): string {
  if (!source) return 'Generated queries';
  return QUERY_SOURCE_LABELS[source] ?? 'Generated queries';
}

interface CitationTestSummary {
  mention_rate?: number;
  total_queries?: number;
}

interface CitationTestRow {
  id: string;
  url: string;
  status: string;
  query_source?: string;
  summary?: CitationTestSummary;
  created_at: string;
  completed_at?: string | null;
}

function formatIsoDate(iso?: string | null) {
  if (!iso) return ',';
  try {
    return new Date(iso).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

function statusPill(status: string) {
  const normalized = status?.toLowerCase();
  if (normalized === 'completed') {
    return 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/20';
  }
  if (normalized === 'failed') {
    return 'bg-rose-500/15 text-rose-300 border border-rose-500/20';
  }
  if (normalized === 'running' || normalized === 'pending') {
    return 'bg-amber-500/15 text-amber-300 border border-amber-500/20';
  }
  return 'bg-white/5 text-white/60 border border-white/10';
}

export default function CitationLedgerTable({ url }: { url: string }) {
  const [tests, setTests] = useState<CitationTestRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    async function loadTests() {
      setLoading(true);
      setError(null);
      try {
        const json = await listCitationTests();
        if (!json || !Array.isArray((json as any).tests)) {
          throw new Error('Unexpected ledger response');
        }
        setTests((json as any).tests as CitationTestRow[]);
      } catch (err: any) {
        setError(err?.message || 'Failed to load citation ledger');
      } finally {
        setLoading(false);
      }
    }

    loadTests();
  }, []);

  const pageTests = useMemo(
    () => tests.filter((test) => test.url === url).slice(0, 8),
    [tests, url]
  );

  return (
    <section className="rounded-2xl border border-white/10 bg-charcoal-deep p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-white">Citation ledger</p>
          <p className="text-xs text-white/40">
            Immutable audit rows from your latest citation tests for this URL.
          </p>
        </div>
        <div className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] text-white/60">
          <ArrowRight className="h-3.5 w-3.5" /> Latest first
        </div>
      </div>

      {loading ? (
        <div className="flex items-center justify-center rounded-2xl border border-white/10 bg-white/5 py-12">
          <Loader2 className="h-5 w-5 animate-spin text-white/60" />
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-rose-500/20 bg-rose-500/5 p-4 text-sm text-rose-200">
          {error}
        </div>
      ) : pageTests.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-white/5 p-5 text-sm text-white/60">
          No citation ledger rows exist for this URL yet. Run a citation test to generate audit
          history.
        </div>
      ) : (
        <>
          {/* Mobile: Card layout */}
          <div className="space-y-3 sm:hidden">
            {pageTests.map((test) => (
              <div
                key={test.id}
                className="rounded-lg border border-white/10 bg-white/5 p-3 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs text-white/40 font-mono">
                      {formatIsoDate(test.created_at)}
                    </p>
                    <p className="text-xs text-white/60 truncate">
                      {querySourceLabel(test.query_source)}
                    </p>
                  </div>
                  <span
                    className={`inline-flex shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusPill(test.status)}`}
                  >
                    {test.status}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs text-white/70 pt-1 border-t border-white/10">
                  <span className="font-mono">
                    {test.summary?.mention_rate !== undefined
                      ? `${test.summary.mention_rate.toFixed(1)}%`
                      : '—'}
                  </span>
                  <span>{test.summary?.total_queries ?? '—'} queries</span>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop: Table layout */}
          <div className="hidden sm:block overflow-x-auto">
            <table className="min-w-full text-left text-sm text-white/70">
              <thead>
                <tr className="border-b border-white/10 text-[10px] uppercase tracking-wide text-white/40">
                  <th className="px-3 py-3">Created</th>
                  <th className="px-3 py-3">Query pack</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-3 py-3">Mention rate</th>
                  <th className="px-3 py-3">Queries</th>
                </tr>
              </thead>
              <tbody>
                {pageTests.map((test) => (
                  <tr key={test.id} className="border-b border-white/10 last:border-b-0">
                    <td className="px-3 py-3 align-top text-white/70">
                      {formatIsoDate(test.created_at)}
                      <div className="text-[11px] text-white/30">
                        {formatIsoDate(test.completed_at)}
                      </div>
                    </td>
                    <td className="px-3 py-3 align-top text-white/80">
                      {querySourceLabel(test.query_source)}
                    </td>
                    <td className="px-3 py-3 align-top">
                      <span
                        className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ${statusPill(test.status)}`}
                      >
                        {test.status}
                      </span>
                    </td>
                    <td className="px-3 py-3 align-top font-mono text-white/70">
                      {test.summary?.mention_rate !== undefined
                        ? `${test.summary.mention_rate.toFixed(1)}%`
                        : ','}
                    </td>
                    <td className="px-3 py-3 align-top text-white/70">
                      {test.summary?.total_queries ?? ','}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
