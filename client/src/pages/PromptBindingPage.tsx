import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { bindPrompt, listScanPrompts, type ScanPrompt } from '../services/promptBindingApi.js';

const box = 'rounded-xl border border-white/10 bg-white/[0.02] p-4';
const btnPrimary =
  'inline-flex items-center gap-2 rounded-lg border border-cyan-400/40 bg-cyan-400/10 px-3 py-1.5 text-sm font-medium text-cyan-100 hover:bg-cyan-400/20 disabled:cursor-not-allowed disabled:opacity-50';

export default function PromptBindingPage() {
  const { scanId = '' } = useParams<{ scanId: string }>();
  usePageMeta({
    title: 'Prompt brand binding | AiVIS Cite Ledger',
    description: 'Confirm which prompts belong to the audited brand for one of your scans.',
  });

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

  const onBind = async (p: ScanPrompt) => {
    if (!p.scan_domain) return;
    setBusyId(p.scan_query_id);
    setRowError((e) => ({ ...e, [p.scan_query_id]: '' }));
    const res = await bindPrompt(p.scan_query_id, p.scan_domain);
    setBusyId(null);
    if (!res.ok) {
      setRowError((e) => ({ ...e, [p.scan_query_id]: res.error || 'Could not bind this prompt.' }));
      return;
    }
    await load();
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-6 text-white">
      <div>
        <Link to="/app" className="text-sm text-white/60 hover:text-white">Back to dashboard</Link>
        <h1 className="mt-2 text-2xl font-semibold">Prompt brand binding</h1>
        <p className="mt-1 text-sm text-white/70">
          A prompt counts toward the audited brand only after you confirm it here. Confirming binds the prompt
          to the scan's audited domain. Prompts you leave unbound stay unresolved.
        </p>
      </div>

      {loading && (
        <p className="flex items-center gap-2 text-sm text-white/70">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading prompts…
        </p>
      )}

      {!loading && error && <p role="alert" className="text-sm text-rose-300">{error}</p>}

      {!loading && !error && prompts.length === 0 && (
        <p className="text-sm text-white/70">This scan has no prompts.</p>
      )}

      {!loading && prompts.map((p) => {
        const bound = Boolean(p.brand_id);
        return (
          <div key={p.scan_query_id} className={`${box} flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between`}>
            <div className="min-w-0">
              <p className="text-sm text-white">{p.query}</p>
              <p className="mt-1 text-xs text-white/60">
                {bound ? `Bound to ${p.brand_id}` : 'Not bound yet, so misattribution stays unresolved.'}
              </p>
              {rowError[p.scan_query_id] && (
                <p role="alert" className="mt-1 text-xs text-rose-300">{rowError[p.scan_query_id]}</p>
              )}
            </div>
            {!bound && (
              <button
                type="button"
                className={btnPrimary}
                disabled={!p.scan_domain || busyId === p.scan_query_id}
                onClick={() => void onBind(p)}
              >
                {busyId === p.scan_query_id && <Loader2 className="h-4 w-4 animate-spin" />}
                Bind to {p.scan_domain || 'audited domain'}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
