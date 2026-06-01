/**
 * PublicScanPage — the "first audit, no account" experience.
 *
 * Fulfills the homepage promise: an anonymous visitor pastes a URL, watches the
 * real audit run, and sees their composite CITE LEDGER score + all seven
 * dimension grades — BEFORE any signup wall. Paid-only output (BRAG evidence IDs,
 * competitor analysis, prioritized fixes) is teased and gated behind a free
 * account. Backed by POST/GET /api/public/scan (one free audit per IP/day).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Loader2, Lock, ArrowRight, ShieldCheck, Sparkles, ClipboardPaste } from 'lucide-react';
import { API_URL } from '../config';

type Phase = 'idle' | 'running' | 'done' | 'error' | 'limit';

interface DimensionGrade { label: string; grade: string; score: number; summary?: string }
interface ScanResult {
  visibility_score?: number;
  category_grades?: DimensionGrade[];
  url?: string;
  ai_platform_scores?: { chatgpt?: number; perplexity?: number; google_ai?: number; claude?: number };
}

const base = (API_URL || '').replace(/\/+$/, '');

const STAGE_COPY: Record<string, string> = {
  queued: 'Queued — waiting for a worker…',
  crawl: 'Reading your page…',
  fetch: 'Fetching rendered content…',
  extract: 'Extracting entities & signals…',
  evidence: 'Building the evidence ledger…',
  score: 'Scoring AI citation readiness…',
  persist: 'Finalizing your report…',
  completed: 'Done!',
};

function gradeColor(grade: string): string {
  const g = (grade || '').toUpperCase()[0];
  if (g === 'A') return '#22ff6e';
  if (g === 'B') return '#7dffaf';
  if (g === 'C') return '#f4b860';
  if (g === 'D') return '#ff9b6b';
  return '#ff6b6b';
}

export default function PublicScanPage() {
  const [params] = useSearchParams();
  const [url, setUrl] = useState(() => params.get('url') || '');
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('queued');
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopPolling = () => {
    if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
  };

  const handlePasteUrl = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) setUrl(text.trim());
    } catch {
      // Clipboard access may be unavailable until the visitor grants permission.
    }
  }, []);

  const startScan = useCallback(async (target: string) => {
    const clean = target.trim();
    if (!clean) return;
    stopPolling();
    setPhase('running');
    setProgress(2);
    setStage('queued');
    setError(null);
    setResult(null);

    try {
      const res = await fetch(`${base}/api/public/scan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: clean }),
      });
      const payload = await res.json().catch(() => ({}));

      if (res.status === 429) { setPhase('limit'); return; }
      if (!res.ok) { setPhase('error'); setError(payload?.error || 'Could not start the audit.'); return; }

      const { sessionId, token } = payload as { sessionId: string; token: string };
      if (!sessionId || !token) { setPhase('error'); setError('Unexpected response from the audit service.'); return; }

      const startedAt = Date.now();
      pollRef.current = setInterval(async () => {
        if (Date.now() - startedAt > 4 * 60 * 1000) {
          stopPolling(); setPhase('error'); setError('The audit took too long. Please try again.');
          return;
        }
        try {
          const pr = await fetch(`${base}/api/public/scan/${encodeURIComponent(sessionId)}?t=${encodeURIComponent(token)}`);
          const data = await pr.json().catch(() => ({}));
          if (typeof data.progress === 'number') setProgress(Math.max(2, Math.min(99, data.progress)));
          if (data.stage) setStage(String(data.stage));
          if (data.state === 'completed') {
            stopPolling(); setProgress(100); setResult((data.result || {}) as ScanResult); setPhase('done');
          } else if (data.state === 'failed') {
            stopPolling(); setPhase('error'); setError(data.error || 'The audit failed. Please try again.');
          }
        } catch { /* transient — keep polling */ }
      }, 2000);
    } catch {
      setPhase('error'); setError('Could not reach the audit service. Check your connection and retry.');
    }
  }, []);

  // Autostart when arriving from the homepage CTA (?url=…&autostart=1).
  useEffect(() => {
    if (params.get('autostart') === '1' && params.get('url')) {
      void startScan(params.get('url') as string);
    }
    return stopPolling;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const score = Math.round(Number(result?.visibility_score ?? 0));
  const dims = result?.category_grades || [];

  return (
    <div className="min-h-screen bg-[#05070f] text-white">
      <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
        <Link to="/" className="text-xs font-semibold uppercase tracking-[0.28em] text-[#22ff6e]/70">
          AiVIS Cite Ledger
        </Link>
        <h1 className="mt-3 text-2xl font-bold sm:text-3xl">
          Free AI citation audit <span className="text-[#7dffaf]">— no account required</span>
        </h1>
        <p className="mt-1 text-sm text-white/55">
          Your full CITE LEDGER score and all seven dimension grades. One free audit, then create a
          free account for evidence IDs, competitor analysis, and fixes.
        </p>

        {/* URL form */}
        {phase !== 'limit' && (
          <form
            className="mt-6 flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => { e.preventDefault(); void startScan(url); }}
          >
            <div className="relative flex-1">
              <input
                type="text"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="yoursite.com"
                disabled={phase === 'running'}
                className="w-full rounded-lg border border-white/12 bg-black/30 px-4 py-3 pr-24 text-sm text-white placeholder-white/30 outline-none focus:border-[#22ff6e]/40 disabled:opacity-60"
              />
              <button
                type="button"
                onClick={handlePasteUrl}
                disabled={phase === 'running'}
                className="absolute right-2 top-1/2 inline-flex -translate-y-1/2 items-center gap-1 rounded-md px-2 py-1.5 text-xs font-semibold text-white/45 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                title="Paste from clipboard"
                aria-label="Paste URL from clipboard"
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                Paste
              </button>
            </div>
            <button
              type="submit"
              disabled={phase === 'running' || !url.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#22ff6e] px-5 py-3 text-sm font-bold text-black transition-opacity hover:opacity-90 disabled:opacity-50"
            >
              {phase === 'running' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {phase === 'running' ? 'Auditing…' : 'Analyze'}
            </button>
          </form>
        )}

        {/* Progress */}
        {phase === 'running' && (
          <div className="mt-6 rounded-xl border border-white/10 bg-charcoal-deep/40 p-5">
            <div className="flex items-center justify-between text-xs text-white/55">
              <span className="flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin text-[#7dffaf]" />{STAGE_COPY[stage] || 'Working…'}</span>
              <span className="font-mono">{progress}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/8">
              <div className="h-full rounded-full bg-gradient-to-r from-[#22ff6e] to-[#f4b860] transition-all duration-500" style={{ width: `${progress}%` }} />
            </div>
            <p className="mt-2 text-[11px] text-white/35">Running the real evidence pipeline — usually 30–60 seconds.</p>
          </div>
        )}

        {/* Error */}
        {phase === 'error' && (
          <div className="mt-6 rounded-xl border border-red-400/25 bg-red-400/5 p-5 text-sm text-red-200">
            {error || 'Something went wrong.'}
            <button onClick={() => setPhase('idle')} className="ml-3 underline">Try again</button>
          </div>
        )}

        {/* Daily limit reached */}
        {phase === 'limit' && (
          <div className="mt-6 rounded-2xl border border-[#22ff6e]/25 bg-[#22ff6e]/5 p-6 text-center">
            <ShieldCheck className="mx-auto h-8 w-8 text-[#7dffaf]" />
            <h2 className="mt-2 text-lg font-bold">You've used your free audit</h2>
            <p className="mt-1 text-sm text-white/60">Create a free account to run more audits — no credit card required.</p>
            <Link to="/auth?mode=signup" className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#22ff6e] px-5 py-3 text-sm font-bold text-black">
              Create free account <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        )}

        {/* Result */}
        {phase === 'done' && result && (
          <div className="mt-6 space-y-5">
            <div className="rounded-2xl border border-white/10 bg-charcoal-deep/40 p-6 text-center">
              <p className="text-[11px] uppercase tracking-wide text-white/40">CITE LEDGER score</p>
              <div className="mt-1 text-5xl font-extrabold tabular-nums" style={{ color: gradeColor(score >= 80 ? 'A' : score >= 65 ? 'B' : score >= 50 ? 'C' : score >= 35 ? 'D' : 'F') }}>
                {score}<span className="text-2xl text-white/40">/100</span>
              </div>
              {result.url && <p className="mt-1 break-all font-mono text-xs text-white/40">{result.url}</p>}
            </div>

            {dims.length > 0 && (
              <div className="rounded-2xl border border-white/10 bg-charcoal-deep/40 p-5">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-white/50">All 7 dimension grades</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {dims.map((d, i) => (
                    <div key={i} className="flex items-center justify-between rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2">
                      <span className="min-w-0 truncate text-sm text-white/75">{d.label}</span>
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-xs text-white/45">{Math.round(d.score)}</span>
                        <span className="rounded px-1.5 py-0.5 text-xs font-bold" style={{ color: gradeColor(d.grade), background: `${gradeColor(d.grade)}1a` }}>{d.grade}</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Locked paid output + signup CTA */}
            <div className="rounded-2xl border border-[#22ff6e]/25 bg-[#22ff6e]/5 p-6">
              <p className="flex items-center gap-2 text-sm font-semibold text-white/85"><Lock className="h-4 w-4 text-[#7dffaf]" /> Unlock the full report — free</p>
              <ul className="mt-3 space-y-1.5 text-sm text-white/60">
                <li>• BRAG evidence IDs behind every finding</li>
                <li>• Prioritized, copy-paste fixes</li>
                <li>• Competitor retrieval analysis</li>
                <li>• Save this report &amp; track your score over time</li>
              </ul>
              <Link to="/auth?mode=signup" className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#22ff6e] px-5 py-3 text-sm font-bold text-black">
                Create free account to save this report <ArrowRight className="h-4 w-4" />
              </Link>
              <p className="mt-2 text-[11px] text-white/35">No credit card. 3 audits/month on the free plan.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
