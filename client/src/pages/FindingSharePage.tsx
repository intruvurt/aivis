/**
 * AiVIS Cite Ledger — individual finding share page
 * Route: /r/:domain/:findingSlug
 * Permanent, no-login-required, entity+finding-named permalink.
 */
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ChevronRight,
  Copy,
  Check,
  ExternalLink,
  Loader2,
  ShieldAlert,
  TrendingUp,
  Info,
  BarChart3,
} from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { API_URL } from '../config.js';

/* ── Types ─────────────────────────────────────────────────────────────── */
interface FindingPayload {
  kind: 'cite_ledger_finding';
  domain: string;
  nasScore: number;
  findingTitle: string;
  findingSlug: string;
  priority: 'critical' | 'priority' | 'opportunity' | 'info';
  description: string;
  impact: string;
  category: string;
  shareUrl: string;
  auditId: string;
  createdAt: string;
  allFindings: Array<{ title: string; slug: string; priority: string }>;
}

/* ── Helpers ─────────────────────────────────────────────────────────────── */
const PRIORITY_META: Record<
  FindingPayload['priority'],
  {
    label: string;
    Icon: typeof ShieldAlert;
    color: string;
    badge: string;
    ring: string;
    dot: string;
  }
> = {
  critical: {
    label: 'Critical finding',
    Icon: ShieldAlert,
    color: 'text-red-400',
    badge: 'border-red-500/35 bg-red-500/10 text-red-300',
    ring: 'border-red-500/30',
    dot: 'bg-red-400',
  },
  priority: {
    label: 'Priority finding',
    Icon: AlertCircle,
    color: 'text-amber-400',
    badge: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
    ring: 'border-amber-500/30',
    dot: 'bg-amber-400',
  },
  opportunity: {
    label: 'High opportunity',
    Icon: TrendingUp,
    color: 'text-emerald-400',
    badge: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
    ring: 'border-emerald-500/30',
    dot: 'bg-emerald-400',
  },
  info: {
    label: 'Finding',
    Icon: Info,
    color: 'text-blue-400',
    badge: 'border-blue-500/35 bg-blue-500/10 text-blue-300',
    ring: 'border-blue-500/30',
    dot: 'bg-blue-400',
  },
};

function ScoreRing({ score }: { score: number }) {
  const color = score >= 70 ? 'text-emerald-400' : score >= 50 ? 'text-amber-400' : 'text-red-400';
  const size = 72;
  const r = 28;
  const circ = 2 * Math.PI * r;
  const dash = (score / 100) * circ;
  return (
    <div className="flex flex-col items-center gap-1">
      <div
        className="relative flex items-center justify-center"
        style={{ width: size, height: size }}
      >
        <svg width={size} height={size} className="absolute inset-0 -rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="rgba(255,255,255,0.07)"
            strokeWidth="3"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={score >= 70 ? '#4ade80' : score >= 50 ? '#fbbf24' : '#f87171'}
            strokeWidth="3"
            strokeLinecap="round"
            strokeDasharray={`${dash} ${circ - dash}`}
          />
        </svg>
        <div className="flex flex-col items-center">
          <span className={`text-2xl font-bold tabular-nums leading-none ${color}`}>{score}</span>
          <span className="text-[9px] font-semibold uppercase tracking-wider text-white/35">
            NAS
          </span>
        </div>
      </div>
      <span className="text-[10px] text-white/35 font-medium">Niche Authority Score</span>
    </div>
  );
}

function CopyButton({ value }: { value: string }) {
  const [state, setState] = useState<'idle' | 'copied'>('idle');
  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
      setTimeout(() => setState('idle'), 2000);
    } catch {
      // best-effort; failure here is non-fatal
    }
  }
  return (
    <button
      onClick={handleCopy}
      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-white/15 bg-white/5 hover:bg-white/10 text-white/70 hover:text-white transition-colors"
    >
      {state === 'copied' ? (
        <Check className="w-3.5 h-3.5 text-emerald-400" />
      ) : (
        <Copy className="w-3.5 h-3.5" />
      )}
      {state === 'copied' ? 'Copied!' : 'Copy link'}
    </button>
  );
}

/* ── Page ─────────────────────────────────────────────────────────────── */
export default function FindingSharePage() {
  const { domain = '', findingSlug = '' } = useParams<{ domain: string; findingSlug: string }>();
  const [finding, setFinding] = useState<FindingPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const shareUrl = `https://aivis.biz/r/${encodeURIComponent(domain)}/${encodeURIComponent(findingSlug)}`;

  usePageMeta({
    title: finding
      ? `${finding.domain} — ${finding.findingTitle} | AiVIS Cite Ledger`
      : `${domain}/${findingSlug} | AiVIS Cite Ledger`,
    description: finding
      ? `${finding.findingTitle} — NAS ${finding.nasScore}/100 for ${finding.domain}. Evidence-backed AI citation finding from AiVIS Cite Ledger.`
      : 'AiVIS Cite Ledger finding permalink.',
    path: `/r/${domain}/${findingSlug}`,
  });

  useEffect(() => {
    if (!domain || !findingSlug) return;
    let canceled = false;
    async function load() {
      try {
        const res = await fetch(
          `${API_URL}/api/public/r/${encodeURIComponent(domain)}/${encodeURIComponent(findingSlug)}`
        );
        if (!res.ok)
          throw new Error(res.status === 404 ? 'Finding not found' : `Error ${res.status}`);
        const data = (await res.json()) as FindingPayload;
        if (!canceled) setFinding(data);
      } catch (err) {
        if (!canceled) setError(err instanceof Error ? err.message : 'Failed to load finding');
      } finally {
        if (!canceled) setLoading(false);
      }
    }
    load();
    return () => {
      canceled = true;
    };
  }, [domain, findingSlug]);

  const meta = finding ? PRIORITY_META[finding.priority] : null;

  return (
    <div className="min-h-screen text-white">
      {/* Nav */}
      <nav className="border-b border-white/10 bg-[#0a0d0c]">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 py-4 flex items-center gap-1.5 text-xs text-white/40">
          <Link to="/" className="hover:text-white/70 transition-colors">
            aivis.biz
          </Link>
          <ChevronRight className="w-3 h-3" />
          <Link to="/r" className="hover:text-white/70 transition-colors">
            r
          </Link>
          <ChevronRight className="w-3 h-3" />
          <span className="text-[#5dcaa5]/80 font-medium">{domain}</span>
          <ChevronRight className="w-3 h-3" />
          <span className="text-white/60 truncate max-w-[180px]">{findingSlug}</span>
        </div>
      </nav>

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Back */}
        <Link
          to="/r"
          className="inline-flex items-center gap-1.5 text-xs text-white/40 hover:text-white/70 transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> All reports
        </Link>

        {/* Loading */}
        {loading && (
          <div className="flex items-center gap-3 text-white/50 py-8">
            <Loader2 className="w-5 h-5 animate-spin" />
            <span className="text-sm">Loading finding…</span>
          </div>
        )}

        {/* Error */}
        {!loading && error && (
          <div className="rounded-xl border border-red-500/25 bg-red-500/5 p-6">
            <div className="flex items-start gap-3">
              <AlertCircle className="w-5 h-5 text-red-400 mt-0.5 shrink-0" />
              <div>
                <p className="font-semibold text-red-300">Finding unavailable</p>
                <p className="text-sm text-red-400/70 mt-1">{error}</p>
                <Link
                  to="/r"
                  className="mt-3 inline-block text-xs text-white/40 hover:text-white/70"
                >
                  ← Back to all reports
                </Link>
              </div>
            </div>
          </div>
        )}

        {/* Finding */}
        {!loading && !error && finding && meta && (
          <>
            {/* Hero card */}
            <div className={`rounded-2xl border ${meta.ring} bg-[#0f1612] p-6`}>
              <div className="flex items-start justify-between gap-4 mb-5">
                <div className="flex-1 min-w-0">
                  {/* Domain */}
                  <p className="text-[11px] font-semibold uppercase tracking-widest text-[#5dcaa5]/70 mb-1">
                    {finding.domain}
                  </p>
                  {/* Priority badge */}
                  <span
                    className={`inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded border mb-3 ${meta.badge}`}
                  >
                    <meta.Icon className="w-3 h-3" />
                    {meta.label}
                  </span>
                  {/* Title */}
                  <h1 className="text-xl sm:text-2xl font-bold text-white leading-tight">
                    {finding.findingTitle}
                  </h1>
                </div>
                <ScoreRing score={finding.nasScore} />
              </div>

              {/* Slug anatomy */}
              <div className="mb-5 px-3 py-2.5 rounded-lg border border-white/8 bg-black/30">
                <p className="text-[9px] font-semibold uppercase tracking-widest text-white/25 mb-1">
                  Permanent link
                </p>
                <div className="flex items-center flex-wrap gap-0 text-[12px] font-mono">
                  <span className="text-white/25">aivis.biz/r/</span>
                  <span className="text-[#5dcaa5] font-semibold">{finding.domain}</span>
                  <span className="text-white/25">/</span>
                  <span className="text-white/70">{finding.findingSlug}</span>
                </div>
              </div>

              {/* Actions */}
              <div className="flex items-center gap-2 flex-wrap">
                <CopyButton value={shareUrl} />
                <a
                  href={`https://twitter.com/intent/tweet?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(`${finding.domain} — ${finding.findingTitle} | NAS ${finding.nasScore}/100 · AiVIS Cite Ledger`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold border border-white/15 bg-white/5 hover:bg-white/10 text-white/70 hover:text-white transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Share
                </a>
              </div>
            </div>

            {/* Own-domain CTA */}
            <div className="rounded-xl border border-[#5dcaa5]/20 bg-[#5dcaa5]/5 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <p className="text-sm font-semibold text-white">Is your domain cited by AI?</p>
                <p className="text-xs text-white/50 mt-0.5 leading-relaxed">
                  This is a live finding from AiVIS Cite Ledger. Run a free audit on your own domain
                  — no credit card required.
                </p>
              </div>
              <a
                href="/analyze"
                className="shrink-0 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-sm font-semibold bg-[#5dcaa5] text-black hover:bg-[#4db894] transition-colors"
              >
                Audit my domain →
              </a>
            </div>

            {/* Description */}
            {finding.description && (
              <section className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
                <h2 className="text-xs font-semibold uppercase tracking-widest text-white/35 mb-2">
                  Finding detail
                </h2>
                <p className="text-sm text-white/70 leading-relaxed">{finding.description}</p>
              </section>
            )}

            {/* Impact */}
            {finding.impact && (
              <section className="rounded-xl border border-emerald-500/15 bg-emerald-500/5 p-5">
                <h2 className="text-xs font-semibold uppercase tracking-widest text-emerald-400/60 mb-2 flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5" /> Citation impact
                </h2>
                <p className="text-sm text-white/70 leading-relaxed">{finding.impact}</p>
              </section>
            )}

            {/* All findings for this domain */}
            {finding.allFindings.length > 1 && (
              <section className="rounded-xl border border-white/10 bg-white/[0.02] p-5">
                <h2 className="text-xs font-semibold uppercase tracking-widest text-white/35 mb-3 flex items-center gap-1.5">
                  <BarChart3 className="w-3.5 h-3.5" />
                  All findings for {finding.domain}
                </h2>
                <ul className="space-y-1.5">
                  {finding.allFindings.map((f) => {
                    const isActive = f.slug === finding.findingSlug;
                    return (
                      <li key={f.slug}>
                        <Link
                          to={`/r/${encodeURIComponent(finding.domain)}/${encodeURIComponent(f.slug)}`}
                          className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs transition-colors ${
                            isActive
                              ? 'bg-white/8 text-white font-semibold border border-white/10'
                              : 'text-white/50 hover:text-white/80 hover:bg-white/5'
                          }`}
                        >
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              PRIORITY_META[f.priority as FindingPayload['priority']]?.dot ??
                              'bg-white/20'
                            }`}
                          />
                          {f.title}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {/* Footer meta + CTA */}
            <div className="flex flex-col items-center gap-3 pt-2">
              <p className="text-[11px] text-white/25 text-center">
                Audited{' '}
                {new Date(finding.createdAt).toLocaleDateString('en-US', {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
                {' · '}
                <Link to="/r" className="hover:text-white/50 transition-colors">
                  All reports
                </Link>
                {' · '}
                <a href="/" className="hover:text-white/50 transition-colors">
                  AiVIS Cite Ledger
                </a>
              </p>
              <a
                href="/analyze"
                className="text-xs text-[#5dcaa5]/60 hover:text-[#5dcaa5] transition-colors"
              >
                Run your own free audit →
              </a>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
