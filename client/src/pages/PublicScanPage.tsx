/**
 * PublicScanPage, the "first audit, no account" experience.
 *
 * Fulfills the homepage promise: an anonymous visitor pastes a URL, watches the
 * real audit run, and sees their composite visibility score + every scoring
 * dimension grade, BEFORE any signup wall. Paid-only output (evidence IDs,
 * competitor analysis, prioritized fixes) is teased and gated behind a free
 * account. Backed by POST/GET /api/public/scan (one free audit per IP/day).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Loader2,
  Lock,
  ArrowRight,
  ShieldCheck,
  Sparkles,
  ClipboardPaste,
  Mail,
  Zap,
  TrendingUp,
  AlertTriangle,
  CheckCircle2,
} from 'lucide-react';
import { API_URL } from '../config.js';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { posthog } from '../lib/posthog.js';

type Phase = 'idle' | 'running' | 'done' | 'error' | 'limit';

interface DimensionGrade {
  label: string;
  grade: string;
  score: number;
  summary?: string;
}
interface ScanResult {
  visibility_score?: number;
  category_grades?: DimensionGrade[];
  url?: string;
  ai_platform_scores?: {
    chatgpt?: number;
    perplexity?: number;
    google_ai?: number;
    claude?: number;
  };
  /** Live answer-engine probes, when they completed for this scan. */
  answer_presence?: { mentions_found?: number; queries_tested?: number };
}

const base = (API_URL || '').replace(/\/+$/, '');

const STAGE_COPY: Record<string, string> = {
  queued: 'Queued, waiting for a worker…',
  crawl: 'Reading your page…',
  fetch: 'Fetching rendered content…',
  extract: 'Extracting entities & signals…',
  evidence: 'Building the evidence ledger…',
  score: 'Scoring AI citation readiness…',
  persist: 'Finalizing your report…',
  completed: 'Done!',
};

/** Canonical CITE LEDGER bands (A85/B70/C50/D30), same as the server's gradeFromScore. */
function gradeFromScore(score: number): string {
  return score >= 85 ? 'A' : score >= 70 ? 'B' : score >= 50 ? 'C' : score >= 30 ? 'D' : 'F';
}

function gradeColor(grade: string): string {
  const g = (grade || '').toUpperCase()[0];
  if (g === 'A') return '#22ff6e';
  if (g === 'B') return '#7dffaf';
  if (g === 'C') return '#f4b860';
  if (g === 'D') return '#ff9b6b';
  return '#ff6b6b';
}

export default function PublicScanPage() {
  usePageMeta({
    title: 'Free AI Visibility Audit, No Account Needed',
    description:
      'See how AI sees your website in under a minute. Get your full 0-100 visibility score and every scoring dimension grade free, then fix what AI misses. No account required.',
    path: '/scan',
  });

  const [params] = useSearchParams();
  const [url, setUrl] = useState(() => params.get('url') || '');
  const [phase, setPhase] = useState<Phase>('idle');
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('queued');
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Kept across a client-side timeout so "Resume" re-attaches to the same scan
  // instead of burning another free-audit quota slot on a fresh POST.
  const sessionRef = useRef<{ sessionId: string; token: string } | null>(null);

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  // Large sites can take several minutes in the real pipeline; the guest poll
  // token lives 1h, so polling generously costs nothing.
  const POLL_TIMEOUT_MS = 10 * 60 * 1000;

  const beginPolling = useCallback((sessionId: string, token: string) => {
    stopPolling();
    const startedAt = Date.now();
    pollRef.current = setInterval(async () => {
      if (Date.now() - startedAt > POLL_TIMEOUT_MS) {
        stopPolling();
        setPhase('error');
        setError(
          'This audit is taking longer than usual (large sites can take several minutes). It may still be running.'
        );
        return;
      }
      try {
        const pr = await fetch(
          `${base}/api/public/scan/${encodeURIComponent(sessionId)}?t=${encodeURIComponent(token)}`
        );
        const data = await pr.json().catch(() => ({}));
        if (typeof data.progress === 'number')
          setProgress(Math.max(2, Math.min(99, data.progress)));
        if (data.stage) setStage(String(data.stage));
        if (data.state === 'completed') {
          sessionRef.current = null;
          stopPolling();
          setProgress(100);
          const scanResult = (data.result || {}) as ScanResult;
          const rawScore = scanResult.visibility_score;
          if (typeof rawScore !== 'number' || !Number.isFinite(rawScore)) {
            // Never render a missing score as 0/100.
            setPhase('error');
            setError('The audit finished without a score. Please run it again.');
            return;
          }
          posthog.capture('public_scan_completed', {
            url: scanResult.url,
            score: scanResult.visibility_score,
          });
          setResult(scanResult);
          setPhase('done');
        } else if (data.state === 'failed') {
          sessionRef.current = null;
          stopPolling();
          setPhase('error');
          setError(data.error || 'The audit failed. Please try again.');
        }
      } catch {
        /* transient, keep polling */
      }
    }, 2000);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handlePasteUrl = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) setUrl(text.trim());
    } catch {
      // Clipboard access may be unavailable until the visitor grants permission.
    }
  }, []);

  const startScan = useCallback(
    async (target: string) => {
      const clean = target.trim();
      if (!clean) return;
      stopPolling();
      setPhase('running');
      setProgress(2);
      setStage('queued');
      setError(null);
      setResult(null);

      posthog.capture('public_scan_started', { url: clean });

      try {
        const res = await fetch(`${base}/api/public/scan`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: clean }),
        });
        const payload = await res.json().catch(() => ({}));

        if (res.status === 429) {
          setPhase('limit');
          return;
        }
        if (!res.ok) {
          setPhase('error');
          setError(payload?.error || 'Could not start the audit.');
          return;
        }

        const { sessionId, token } = payload as { sessionId: string; token: string };
        if (!sessionId || !token) {
          setPhase('error');
          setError('Unexpected response from the audit service.');
          return;
        }

        sessionRef.current = { sessionId, token };
        beginPolling(sessionId, token);
      } catch {
        setPhase('error');
        setError('Could not reach the audit service. Check your connection and retry.');
      }
    },
    [beginPolling]
  );

  const resumePolling = useCallback(() => {
    const session = sessionRef.current;
    if (!session) {
      setPhase('idle');
      return;
    }
    setError(null);
    setPhase('running');
    beginPolling(session.sessionId, session.token);
  }, [beginPolling]);

  // Autostart when arriving from the homepage CTA (?url=…&autostart=1).
  useEffect(() => {
    if (params.get('autostart') === '1' && params.get('url')) {
      void startScan(params.get('url') as string);
    }
    return stopPolling;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const score = Math.round(Number(result?.visibility_score ?? 0));
  // Re-grade dimensions on the same bands as the headline grade; model-written
  // letters used a different scale and showed all-F dimensions under a D.
  const dims = (result?.category_grades || []).map((d) => ({
    ...d,
    grade: Number.isFinite(Number(d.score)) ? gradeFromScore(Number(d.score)) : d.grade,
  }));

  return (
    <div className="min-h-screen bg-[#05070f] text-white">
      <div className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
        <Link
          to="/"
          className="text-xs font-semibold uppercase tracking-[0.28em] text-[#22ff6e]/70"
        >
          AiVIS Cite Ledger
        </Link>
        <h1 className="mt-3 text-2xl font-bold sm:text-3xl">
          Free AI citation audit <span className="text-[#7dffaf]">, no account required</span>
        </h1>
        <p className="mt-1 text-sm text-white/55">
          Your full visibility score and every scoring dimension grade. One free audit, then create
          a free account for evidence IDs, competitor analysis, and fixes.
        </p>

        {/* URL form */}
        {phase !== 'limit' && (
          <form
            className="mt-6 flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              void startScan(url);
            }}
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
              {phase === 'running' ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Sparkles className="h-4 w-4" />
              )}
              {phase === 'running' ? 'Auditing…' : 'Analyze'}
            </button>
          </form>
        )}

        {/* Progress */}
        {phase === 'running' && (
          <div className="mt-6 rounded-xl border border-white/10 bg-charcoal-deep/40 p-5">
            <div className="flex items-center justify-between text-xs text-white/55">
              <span className="flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#7dffaf]" />
                {STAGE_COPY[stage] || 'Working…'}
              </span>
              <span className="font-mono">{progress}%</span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/8">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#22ff6e] to-[#f4b860] transition-all duration-500"
                style={{ width: `${progress}%` }}
              />
            </div>
            <p className="mt-2 text-[11px] text-white/35">
              Running the real evidence pipeline, usually 30–60 seconds. Large sites can take a few
              minutes.
            </p>
          </div>
        )}

        {/* Error */}
        {phase === 'error' && (
          <div className="mt-6 rounded-xl border border-red-400/25 bg-red-400/5 p-5 text-sm text-red-200">
            {error || 'Something went wrong.'}
            {sessionRef.current ? (
              <button onClick={resumePolling} className="ml-3 underline">
                Resume audit
              </button>
            ) : (
              <button onClick={() => setPhase('idle')} className="ml-3 underline">
                Try again
              </button>
            )}
          </div>
        )}

        {/* Daily limit reached */}
        {phase === 'limit' && (
          <div className="mt-6 rounded-2xl border border-[#22ff6e]/25 bg-[#22ff6e]/5 p-6 text-center">
            <ShieldCheck className="mx-auto h-8 w-8 text-[#7dffaf]" />
            <h2 className="mt-2 text-lg font-bold">You've used your free audit</h2>
            <p className="mt-1 text-sm text-white/60">
              Create a free account to run more audits, no credit card required.
            </p>
            <Link
              to="/auth?mode=signup"
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#22ff6e] px-5 py-3 text-sm font-bold text-black"
            >
              Create free account <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        )}

        {/* Result */}
        {phase === 'done' && result && (
          <ScanResultPanel
            score={score}
            dims={dims}
            url={result.url ?? ''}
            answerPresence={result.answer_presence}
          />
        )}
      </div>
    </div>
  );
}

// ─── Scan result panel (conversion-optimised) ─────────────────────────────────

function scoreTier(s: number): 'critical' | 'weak' | 'fair' | 'good' {
  if (s < 35) return 'critical';
  if (s < 55) return 'weak';
  if (s < 75) return 'fair';
  return 'good';
}

function ScanResultPanel({
  score,
  dims,
  url,
  answerPresence,
}: {
  score: number;
  dims: DimensionGrade[];
  url: string;
  answerPresence?: ScanResult['answer_presence'];
}) {
  useEffect(() => {
    posthog.capture('public_scan_result_viewed', { url, score });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const tier = scoreTier(score);
  const [email, setEmail] = useState('');
  const [emailSent, setEmailSent] = useState(false);
  const [emailSending, setEmailSending] = useState(false);
  const [emailErr, setEmailErr] = useState('');
  // Real platform median for the competitor-comparison upgrade hook
  const [platformMedian, setPlatformMedian] = useState<number | null>(null);
  const [share70Plus, setShare70Plus] = useState<number | null>(null);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const res = await fetch(`${base}/api/public/benchmarks`);
        const data = await res.json().catch(() => ({}));
        const b = data?.benchmarks;
        if (mounted && b) {
          setPlatformMedian(typeof b.median_score === 'number' ? b.median_score : null);
          const total = Number(b.total_audits) || 0;
          const top = Number(b.distribution?.['70+']) || 0;
          if (total > 0) setShare70Plus(Math.round((top / total) * 100));
        }
      } catch {
        /* graceful — hook just hides */
      }
    })();
    return () => {
      mounted = false;
    };
  }, []);

  // The score measures citation READINESS (page signals). Only live probe
  // results may say whether engines actually mention the site, so the headline
  // never claims "skipping" or "appears in" without them.
  const readinessHeadline =
    tier === 'critical'
      ? 'Your page is missing most of the signals AI answer engines use to pick sources.'
      : tier === 'weak'
        ? 'Your page has major gaps in the signals AI answer engines use to pick sources.'
        : tier === 'fair'
          ? 'Your page has some of the signals AI answer engines use, with clear gaps.'
          : 'Your page has the core signals AI answer engines use to pick sources.';
  // Count only questions asked to AI models: answer presence also holds web
  // search rows, including a site: search of the site itself that always
  // finds it (seocontrol.app, 17 Dec 2026). Old results without evidence
  // rows keep the totals.
  const apEvidence: any[] = Array.isArray((answerPresence as any)?.evidence)
    ? (answerPresence as any).evidence
    : [];
  const aiRows = apEvidence.filter(
    (e) => e?.source === 'ai_simulation' && e?.qualification?.retrievalSucceeded !== false
  );
  const probesTested =
    apEvidence.length > 0 ? aiRows.length : Number(answerPresence?.queries_tested ?? 0);
  const probesMentioned =
    apEvidence.length > 0
      ? aiRows.filter((e) => e?.mentioned).length
      : Number(answerPresence?.mentions_found ?? 0);
  const headline =
    probesTested > 0
      ? `${readinessHeadline} In live checks, AI engines mentioned you for ${probesMentioned} of ${probesTested} test questions.`
      : readinessHeadline;

  const headlineColor =
    tier === 'critical'
      ? '#ff6b6b'
      : tier === 'weak'
        ? '#ff9b6b'
        : tier === 'fair'
          ? '#f4b860'
          : '#22ff6e';

  // Worst dimension = the one fix that would move the score most
  const worstDim = [...dims].sort((a, b) => a.score - b.score)[0];

  async function submitEmail() {
    if (!email.trim() || emailSending) return;
    const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!re.test(email)) {
      setEmailErr('Enter a valid email address');
      return;
    }
    setEmailSending(true);
    setEmailErr('');
    try {
      const res = await fetch(`${base}/api/public/scan/email-report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), url, score }),
      });
      if (!res.ok) {
        setEmailErr('Could not send — try again shortly.');
      } else {
        setEmailSent(true);
      }
    } catch {
      setEmailErr('Could not send — try again shortly.');
    } finally {
      setEmailSending(false);
    }
  }

  const grade = gradeFromScore(score);

  return (
    <div className="mt-6 space-y-4">
      {/* Score card */}
      <div className="rounded-2xl border border-white/10 bg-[#0d1321] p-6">
        <div className="flex items-start justify-between">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/40">
              Visibility score
            </p>
            <div
              className="mt-1 text-6xl font-extrabold tabular-nums leading-none"
              style={{ color: headlineColor }}
            >
              {score}
              <span className="text-2xl text-white/35">/100</span>
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span
                className="rounded-md px-2 py-0.5 text-sm font-bold"
                style={{ color: headlineColor, background: `${headlineColor}1a` }}
              >
                Grade {grade}
              </span>
              <span className="text-xs text-white/45">{url}</span>
            </div>
          </div>
          {tier === 'critical' || tier === 'weak' ? (
            <AlertTriangle className="h-8 w-8 shrink-0 mt-1" style={{ color: headlineColor }} />
          ) : tier === 'fair' ? (
            <TrendingUp className="h-8 w-8 shrink-0 mt-1 text-amber-400" />
          ) : (
            <CheckCircle2 className="h-8 w-8 shrink-0 mt-1 text-[#22ff6e]" />
          )}
        </div>
        <p className="mt-3 text-sm leading-relaxed" style={{ color: headlineColor + 'cc' }}>
          {headline}
        </p>
      </div>

      {/* Dimension grades — show 2 visible, lock the rest behind signup */}
      {dims.length > 0 && (
        <div className="rounded-2xl border border-white/10 bg-[#0d1321] p-5">
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-white/40">
            Dimension preview
          </p>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {dims.slice(0, 2).map((d, i) => (
              <div
                key={i}
                className={`flex items-center justify-between rounded-lg border px-3 py-2 ${
                  d.score < 50 ? 'border-red-500/20 bg-red-500/5' : 'border-white/8 bg-white/[0.02]'
                }`}
              >
                <span className="min-w-0 truncate text-sm text-white/75">{d.label}</span>
                <span className="flex items-center gap-2 shrink-0">
                  <div className="h-1 w-12 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${d.score}%`, backgroundColor: gradeColor(d.grade) }}
                    />
                  </div>
                  <span
                    className="rounded px-1.5 py-0.5 text-xs font-bold w-6 text-center"
                    style={{ color: gradeColor(d.grade), background: `${gradeColor(d.grade)}1a` }}
                  >
                    {d.grade}
                  </span>
                </span>
              </div>
            ))}
          </div>
          {dims.length > 2 && (
            <div className="relative mt-2">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 blur-[4px] pointer-events-none select-none opacity-60">
                {dims.slice(2).map((d, i) => (
                  <div
                    key={i}
                    className="flex items-center justify-between rounded-lg border border-white/8 bg-white/[0.02] px-3 py-2"
                  >
                    <span className="min-w-0 truncate text-sm text-white/75">{d.label}</span>
                    <span
                      className="rounded px-1.5 py-0.5 text-xs font-bold w-6 text-center"
                      style={{ color: gradeColor(d.grade), background: `${gradeColor(d.grade)}1a` }}
                    >
                      {d.grade}
                    </span>
                  </div>
                ))}
              </div>
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
                <Link
                  to={`/auth?mode=signup&redirect=${encodeURIComponent('/app/scan')}`}
                  onClick={() =>
                    posthog.capture('public_scan_cta_clicked', { cta: 'dimensions', score, url })
                  }
                  className="flex items-center gap-2 rounded-lg bg-[#22ff6e] px-4 py-2 text-sm font-bold text-black hover:bg-[#1ae060] transition-colors shadow-lg"
                >
                  <Lock className="h-3.5 w-3.5" />
                  See all {dims.length} dimensions — free
                </Link>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Competitor comparison upgrade hook — real platform median vs your score */}
      {platformMedian !== null && (
        <div className="rounded-2xl border border-white/10 bg-[#0d1321] p-5">
          <p className="flex items-center gap-2 text-sm font-semibold text-white/80 mb-3">
            <TrendingUp className="h-4 w-4 text-cyan-400" /> How you compare
          </p>
          {/* Your score vs platform median bars */}
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-white/60">Your site</span>
                <span className="font-mono tabular-nums" style={{ color: headlineColor }}>
                  {score}/100
                </span>
              </div>
              <div className="h-2 rounded-full bg-white/8 overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{ width: `${score}%`, backgroundColor: headlineColor }}
                />
              </div>
            </div>
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-white/60">Platform median</span>
                <span className="font-mono tabular-nums text-white/50">{platformMedian}/100</span>
              </div>
              <div className="h-2 rounded-full bg-white/8 overflow-hidden">
                <div
                  className="h-full rounded-full bg-white/30"
                  style={{ width: `${platformMedian}%` }}
                />
              </div>
            </div>
          </div>
          <p className="mt-3 text-sm text-white/65">
            {score >= platformMedian
              ? `You're above the median of audited sites${share70Plus !== null ? `, but only ${share70Plus}% reach the citation-ready 70+ band` : ''}.`
              : `You're below the median${score < platformMedian ? ` by ${platformMedian - score} points` : ''}. Competitors scoring higher are more likely to be cited on shared queries.`}
          </p>
          {/* Locked competitor analysis teaser */}
          <Link
            to={`/auth?mode=signup&redirect=${encodeURIComponent('/app/competitors')}`}
            className="mt-3 flex items-center justify-between rounded-lg border border-cyan-400/25 bg-cyan-400/[0.06] px-4 py-3 text-sm transition-colors hover:border-cyan-400/45"
          >
            <span className="text-cyan-200/90">
              See which specific competitors out-score you on your queries
            </span>
            <ArrowRight className="h-4 w-4 text-cyan-300 shrink-0" />
          </Link>
        </div>
      )}

      {/* Blurred finding teaser — shows what's locked without giving it away */}
      {worstDim && score < 80 && (
        <div className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-5">
          <div className="flex items-center gap-2 mb-3">
            <Lock className="h-4 w-4 text-amber-400 shrink-0" />
            <p className="text-sm font-semibold text-amber-200">Your top priority fix</p>
          </div>
          <div className="space-y-2">
            <div className="flex items-start gap-2">
              <span className="mt-0.5 h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0" />
              <p className="text-sm text-white/80">
                <strong className="text-amber-300">{worstDim.label}</strong> is your weakest signal
                (grade {worstDim.grade}).
                {worstDim.score < 30
                  ? ' This is blocking citation across all major answer engines.'
                  : worstDim.score < 50
                    ? ' It is pulling your composite score down more than any other dimension.'
                    : ' Improving this will increase your citation probability on targeted queries.'}
              </p>
            </div>
            {/* Real next step only: the full fix list is generated per audit after signup. */}
            <div className="mt-3">
              <Link
                to={`/auth?mode=signup&redirect=${encodeURIComponent('/app/scan')}`}
                className="inline-flex items-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-bold text-black hover:bg-amber-400 transition-colors"
              >
                <Lock className="h-3.5 w-3.5" />
                See the evidence-backed fixes — free
              </Link>
            </div>
          </div>
        </div>
      )}

      {/* ScoreFix primary CTA for scores < 70 */}
      {score < 70 && (
        <div className="rounded-2xl border border-cyan-400/25 bg-cyan-400/5 p-6">
          <div className="flex items-start gap-3">
            <Zap className="h-6 w-6 shrink-0 text-cyan-400 mt-0.5" />
            <div>
              <p className="text-base font-bold text-white">Fix it automatically — $299 one-time</p>
              <p className="mt-1 text-sm text-white/65">
                ScoreFix analyses your audit, generates a pull request with the exact code changes,
                and re-scores your site after merge so you see the measured change.
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link
                  to="/score-fix"
                  className="inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-5 py-2.5 text-sm font-bold text-black hover:bg-cyan-400 transition-colors"
                >
                  <Zap className="h-4 w-4" />
                  Get ScoreFix — $299
                </Link>
                <Link
                  to="/auth?mode=signup"
                  onClick={() =>
                    posthog.capture('public_scan_cta_clicked', {
                      cta: 'free_account_scorefix',
                      score,
                      url,
                    })
                  }
                  className="inline-flex items-center gap-2 rounded-lg border border-white/15 bg-white/5 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/10 transition-colors"
                >
                  Free account first
                </Link>
              </div>
              <p className="mt-2 text-[11px] text-white/35">
                80% credit refund if your score doesn't improve after merge.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Email capture */}
      <div className="rounded-2xl border border-white/10 bg-[#0d1321] p-5">
        {emailSent ? (
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 text-[#22ff6e] shrink-0" />
            <div>
              <p className="text-sm font-semibold text-white">Report sent to {email}</p>
              <p className="text-xs text-white/50 mt-0.5">
                Check your inbox for your score summary and top 3 fixes.
              </p>
            </div>
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 mb-3">
              <Mail className="h-4 w-4 text-white/50" />
              <p className="text-sm font-semibold text-white/80">Email me this report</p>
            </div>
            <p className="text-xs text-white/50 mb-3">
              Get your score summary + top 3 priority fixes delivered to your inbox. No account
              required.
            </p>
            <div className="flex gap-2">
              <input
                type="email"
                placeholder="your@email.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && submitEmail()}
                className="flex-1 rounded-lg border border-white/15 bg-black/30 px-3 py-2.5 text-sm text-white placeholder-white/30 focus:border-[#22ff6e]/40 focus:outline-none"
              />
              <button
                onClick={submitEmail}
                disabled={emailSending || !email.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/15 disabled:opacity-40 transition-colors"
              >
                {emailSending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ArrowRight className="h-3.5 w-3.5" />
                )}
                Send
              </button>
            </div>
            {emailErr && <p className="mt-1.5 text-xs text-red-400">{emailErr}</p>}
            <p className="mt-2 text-[10px] text-white/30">
              One email only. No drip. Unsubscribe in the email footer.
            </p>
          </>
        )}
      </div>

      {/* Free account CTA — secondary, after the higher-intent CTAs */}
      {score >= 70 && (
        <div className="rounded-2xl border border-[#22ff6e]/20 bg-[#22ff6e]/5 p-5">
          <p className="flex items-center gap-2 text-sm font-semibold text-white/85">
            <Lock className="h-4 w-4 text-[#7dffaf]" /> Unlock evidence IDs + full report
          </p>
          <ul className="mt-2 space-y-1 text-sm text-white/55">
            <li>• Evidence hash for every finding</li>
            <li>• Competitor retrieval comparison</li>
            <li>• Score history + decay alerts</li>
          </ul>
          <Link
            to={`/auth?mode=signup&redirect=${encodeURIComponent('/app/scan')}`}
            onClick={() =>
              posthog.capture('public_scan_cta_clicked', {
                cta: 'free_account_high_score',
                score,
                url,
              })
            }
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#22ff6e] px-5 py-3 text-sm font-bold text-black hover:opacity-90 transition-opacity"
          >
            Create free account <ArrowRight className="h-4 w-4" />
          </Link>
          <p className="mt-1.5 text-[11px] text-white/35">No card. 3 audits/month free forever.</p>
        </div>
      )}
    </div>
  );
}
