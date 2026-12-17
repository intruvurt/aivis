import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import {
  bindPrompt,
  listOwnerScans,
  listScanPrompts,
  type OwnerScan,
  type ScanPrompt,
} from '../services/promptBindingApi.js';

const box = 'rounded-xl border border-white/10 bg-white/[0.02] p-4';
const btnPrimary =
  'inline-flex items-center gap-2 rounded-lg border border-cyan-400/40 bg-cyan-400/10 px-3 py-1.5 text-sm font-medium text-cyan-100 hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-50';

function ScanList() {
  const [scans, setScans] = useState<OwnerScan[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void listOwnerScans().then((res) => {
      if (!active) return;
      setScans(res.scans);
      setError(res.error);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6 text-white">
      <div>
        <h1 className="text-2xl font-semibold">Brand prompts</h1>
        <p className="mt-1 text-sm text-white/70">
          Pick a scan to see the questions it asked. Confirm the ones that are about your brand.
          Only confirmed questions count toward your brand's results.
        </p>
      </div>

      {loading && (
        <p className="flex items-center gap-2 text-sm text-white/70">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading your scans…
        </p>
      )}
      {!loading && error && (
        <p role="alert" className="text-sm text-rose-300">
          {error}
        </p>
      )}
      {!loading && !error && scans.length === 0 && (
        <p className="text-sm text-white/70">
          You have no completed scans yet. Run an audit to see its questions here.
        </p>
      )}

      {!loading &&
        scans.map((s) => (
          <Link
            key={s.scan_id}
            to={`/app/prompt-binding/${encodeURIComponent(s.scan_id)}`}
            className={`${box} block hover:bg-white/[0.04]`}
          >
            <p className="text-sm text-white">{s.domain}</p>
            <p className="mt-1 text-xs text-white/60">
              Scanned {new Date(s.created_at).toLocaleDateString()}
            </p>
          </Link>
        ))}
    </div>
  );
}

function ScanPrompts({ scanId }: { scanId: string }) {
  const [prompts, setPrompts] = useState<ScanPrompt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    const res = await listScanPrompts(scanId);
    setPrompts(res.prompts);
    setError(res.error);
    setLoading(false);
  }, [scanId]);

  useEffect(() => {
    void load();
  }, [load]);

  const onConfirm = async (p: ScanPrompt) => {
    if (!p.scan_domain) return;
    setBusyId(p.scan_query_id);
    setRowError((e) => ({ ...e, [p.scan_query_id]: '' }));
    const res = await bindPrompt(p.scan_query_id, p.scan_domain);
    setBusyId(null);
    if (!res.ok) {
      setRowError((e) => ({
        ...e,
        [p.scan_query_id]: res.error || 'Could not save this choice. Try again.',
      }));
      return;
    }
    await load();
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6 text-white">
      <div>
        <Link to="/app/prompt-binding" className="text-sm text-white/60 hover:text-white">
          All scans
        </Link>
        <h1 className="mt-2 text-2xl font-semibold">Questions from this scan</h1>
        <p className="mt-1 text-sm text-white/70">
          Confirm a question only if it is about the site you scanned. Confirming links it to that
          site. Questions you don't confirm are shown as not confirmed, and they are never counted
          as wrong.
        </p>
      </div>

      {loading && (
        <p className="flex items-center gap-2 text-sm text-white/70">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading questions…
        </p>
      )}
      {!loading && error && (
        <p role="alert" className="text-sm text-rose-300">
          {error}
        </p>
      )}
      {!loading && !error && prompts.length === 0 && (
        <p className="text-sm text-white/70">This scan has no questions.</p>
      )}

      {!loading &&
        prompts.map((p) => {
          const confirmed = Boolean(p.brand_id);
          return (
            <div
              key={p.scan_query_id}
              className={`${box} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}
            >
              <div className="min-w-0">
                <p className="text-sm text-white">{p.query}</p>
                <p className="mt-1 text-xs text-white/60">
                  {confirmed ? `Confirmed as about ${p.brand_id}` : 'Not confirmed yet'}
                </p>
                {rowError[p.scan_query_id] && (
                  <p role="alert" className="mt-1 text-xs text-rose-300">
                    {rowError[p.scan_query_id]}
                  </p>
                )}
              </div>
              {!confirmed && (
                <button
                  type="button"
                  className={btnPrimary}
                  disabled={!p.scan_domain || busyId === p.scan_query_id}
                  onClick={() => void onConfirm(p)}
                >
                  {busyId === p.scan_query_id && <Loader2 className="h-4 w-4 animate-spin" />}
                  Confirm: about {p.scan_domain || 'this site'}
                </button>
              )}
            </div>
          );
        })}
    </div>
  );
}

export default function PromptBindingPage() {
  const { scanId } = useParams<{ scanId?: string }>();
  usePageMeta({
    title: 'Brand prompts | AiVIS Cite Ledger',
    description: 'Confirm which AI questions from your scans are about your brand.',
  });
  return scanId ? <ScanPrompts scanId={scanId} /> : <ScanList />;
}
