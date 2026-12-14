/**
 * AiVIS Cite Ledger — /r share feed
 * Permanent human-readable links per audited entity and finding.
 * Route: /r
 */
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Copy, Check, ExternalLink, BookOpen, ChevronRight } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { API_URL } from '../config.js';

/* ── Types ─────────────────────────────────────────────────────────────── */
interface FindingCard {
  domain: string;
  nasScore: number;
  findingTitle: string;
  findingSlug: string;
  priority: 'critical' | 'priority' | 'opportunity' | 'info';
  shareUrl: string;
  auditId: string;
  createdAt: string;
}

interface FeedResponse {
  kind: 'cite_ledger_feed';
  count: number;
  items: FindingCard[];
}

/* ── Helpers ─────────────────────────────────────────────────────────────── */
const PRIORITY_META: Record<
  FindingCard['priority'],
  { label: string; dot: string; badge: string }
> = {
  critical: {
    label: 'Critical finding',
    dot: 'bg-red-400',
    badge: 'border-red-500/35 bg-red-500/10 text-red-300',
  },
  priority: {
    label: 'Priority finding',
    dot: 'bg-amber-400',
    badge: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
  },
  opportunity: {
    label: 'High opportunity',
    dot: 'bg-emerald-400',
    badge: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
  },
  info: {
    label: 'Finding',
    dot: 'bg-blue-400',
    badge: 'border-blue-500/35 bg-blue-500/10 text-blue-300',
  },
};

function ScoreRing({ score }: { score: number }) {
  const color = score >= 70 ? 'text-emerald-400' : score >= 50 ? 'text-amber-400' : 'text-red-400';
  return (
    <div className="flex flex-col items-center justify-center w-14 h-14 rounded-full border-2 border-white/10 bg-white/5 shrink-0">
      <span className={`text-lg font-bold leading-none tabular-nums ${color}`}>{score}</span>
      <span className="text-[9px] font-medium uppercase tracking-wider text-white/35 mt-0.5">
        NAS
      </span>
    </div>
  );
}

function SlugAnatomy({ domain, findingSlug }: { domain: string; findingSlug: string }) {
  return (
    <div className="flex items-center flex-wrap gap-0 text-[11px] font-mono leading-none select-all">
      <span className="text-white/30">aivis.biz/r/</span>
      <span className="text-[#5dcaa5] font-semibold">{domain}</span>
      <span className="text-white/30">/</span>
      <span className="text-white/70">{findingSlug}</span>
    </div>
  );
}

function CopyButton({ value }: { value: string }) {
  const [state, setState] = useState<'idle' | 'copied'>('idle');

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setState('copied');
      setTimeout(() => setState('idle'), 1800);
    } catch {
      setState('idle');
    }
  }

  return (
    <button
      onClick={handleCopy}
      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-semibold border border-white/10 bg-white/5 hover:bg-white/10 text-white/60 hover:text-white transition-colors"
      title="Copy permanent link"
    >
      {state === 'copied' ? (
        <Check className="w-3 h-3 text-emerald-400" />
      ) : (
        <Copy className="w-3 h-3" />
      )}
      {state === 'copied' ? 'Copied' : 'Copy'}
    </button>
  );
}

/* ── Card ─────────────────────────────────────────────────────────────── */
function FindingShareCard({ card }: { card: FindingCard }) {
  const meta = PRIORITY_META[card.priority];
  const findingPath = `/r/${encodeURIComponent(card.domain)}/${encodeURIComponent(card.findingSlug)}`;
  const fullUrl = `https://aivis.biz/r/${encodeURIComponent(card.domain)}/${encodeURIComponent(card.findingSlug)}`;

  return (
    <article className="group rounded-xl border border-white/10 bg-[#0f1612] hover:border-white/20 hover:bg-[#111714] transition-colors p-5">
      {/* Header row */}
      <div className="flex items-start justify-between gap-3 mb-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`inline-block w-1.5 h-1.5 rounded-full shrink-0 ${meta.dot}`} />
          <span className="text-base font-semibold text-white truncate">{card.domain}</span>
        </div>
        <ScoreRing score={card.nasScore} />
      </div>

      {/* Priority + finding name */}
      <div className="mb-3 flex flex-col gap-1.5">
        <span
          className={`self-start text-[10px] font-semibold uppercase tracking-widest px-2 py-0.5 rounded border ${meta.badge}`}
        >
          {meta.label}
        </span>
        <Link
          to={findingPath}
          className="text-sm font-medium text-white/80 hover:text-white transition-colors line-clamp-2"
        >
          {card.findingTitle}
        </Link>
      </div>

      {/* Slug anatomy */}
      <div className="mb-4 px-3 py-2.5 rounded-lg border border-white/8 bg-black/25">
        <SlugAnatomy domain={card.domain} findingSlug={card.findingSlug} />
      </div>

      {/* Actions */}
      <div className="flex items-center gap-2 flex-wrap">
        <CopyButton value={fullUrl} />
        <Link
          to={findingPath}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-semibold border border-white/10 bg-white/5 hover:bg-white/10 text-white/60 hover:text-white transition-colors"
        >
          <BookOpen className="w-3 h-3" />
          Preview
        </Link>
        <a
          href={`https://twitter.com/intent/tweet?url=${encodeURIComponent(fullUrl)}&text=${encodeURIComponent(`${card.domain} — ${card.findingTitle} | NAS ${card.nasScore}/100`)}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-semibold border border-white/10 bg-white/5 hover:bg-white/10 text-white/60 hover:text-white transition-colors"
        >
          <ExternalLink className="w-3 h-3" />
          Share
        </a>
      </div>
    </article>
  );
}

/* ── Page ─────────────────────────────────────────────────────────────── */
export default function CiteLedgerShareFeedPage() {
  const [cards, setCards] = useState<FindingCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  usePageMeta({
    title: 'AiVIS Cite Ledger — Shareable Reports',
    description:
      'Permanent human-readable share links per audited entity and finding. Entity-named, finding-specific, no login required.',
    path: '/r',
  });

  useEffect(() => {
    let canceled = false;
    async function load() {
      try {
        const res = await fetch(`${API_URL}/api/public/r?limit=50`);
        if (!res.ok) throw new Error(`${res.status}`);
        const data = (await res.json()) as FeedResponse;
        if (!canceled) setCards(data.items ?? []);
      } catch (err) {
        if (!canceled)
          setError(err instanceof Error ? err.message : 'Failed to load Cite Ledger feed');
      } finally {
        if (!canceled) setLoading(false);
      }
    }
    load();
    return () => {
      canceled = true;
    };
  }, []);

  return (
    <div className="min-h-screen text-white">
      {/* Header */}
      <header className="border-b border-white/10 bg-[#0a0d0c]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
          {/* Breadcrumb */}
          <nav className="flex items-center gap-1.5 text-[11px] text-white/40 mb-5">
            <Link to="/" className="hover:text-white/70 transition-colors">
              aivis.biz
            </Link>
            <ChevronRight className="w-3 h-3" />
            <span className="text-white/70">r</span>
          </nav>

          <div className="flex items-start gap-4">
            {/* Cite Ledger icon */}
            <img
              src="/aivis-cite-ledger-extension-128x128x.png"
              alt="AiVIS Cite Ledger"
              className="w-12 h-12 rounded-xl border border-white/10 shrink-0"
              loading="eager"
            />
            <div>
              <h1 className="text-2xl font-bold text-white mb-1">AiVIS Cite Ledger</h1>
              <p className="text-sm text-white/50">Shareable reports · Permanent links</p>
              <p className="text-[11px] text-white/35 mt-1 font-medium tracking-wide">
                Human-readable · Entity-named · Finding-specific
              </p>
            </div>
          </div>

          {/* Slug anatomy explainer */}
          <div className="mt-6 p-4 rounded-xl border border-white/10 bg-white/[0.02]">
            <p className="text-[10px] font-semibold uppercase tracking-widest text-white/35 mb-2">
              Slug anatomy
            </p>
            <p className="text-xs text-white/50 mb-3 leading-relaxed">
              Permanent links use the audited domain and finding slug — readable, shareable,
              self-describing. No login required to view.
            </p>
            <div className="flex items-center flex-wrap gap-0 text-sm font-mono">
              <span className="text-[#5dcaa5]/50">aivis.biz</span>
              <span className="text-white/20">/r/</span>
              <span className="px-2 py-0.5 rounded bg-[#5dcaa5]/10 border border-[#5dcaa5]/20 text-[#5dcaa5] mx-0.5">
                domain.com
              </span>
              <span className="text-white/20">/</span>
              <span className="px-2 py-0.5 rounded bg-white/5 border border-white/10 text-white/60 ml-0.5">
                finding-slug
              </span>
            </div>
          </div>

          {/* Run-your-own-audit CTA */}
          <div className="mt-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-4 rounded-xl border border-[#5dcaa5]/20 bg-[#5dcaa5]/5">
            <div>
              <p className="text-sm font-semibold text-white">
                Want to see your own findings here?
              </p>
              <p className="text-xs text-white/45 mt-0.5">
                Run a free audit on any domain. No credit card required.
              </p>
            </div>
            <a
              href="/analyze"
              className="shrink-0 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#5dcaa5] text-black hover:bg-[#4db894] transition-colors"
            >
              Audit my domain →
            </a>
          </div>
        </div>
      </header>

      {/* Feed */}
      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
        {/* Sub-header */}
        <div className="flex items-center justify-between mb-6">
          <h2 className="text-sm font-semibold text-white/60 uppercase tracking-widest">
            All reports
          </h2>
          {!loading && cards.length > 0 && (
            <span className="text-xs text-white/30">{cards.length} findings</span>
          )}
        </div>

        {loading && (
          <div className="grid gap-4 sm:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div
                key={i}
                className="h-52 rounded-xl border border-white/8 bg-white/[0.02] animate-pulse"
              />
            ))}
          </div>
        )}

        {!loading && error && (
          <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-6 text-sm text-red-300">
            {error}
          </div>
        )}

        {!loading && !error && cards.length === 0 && (
          <p className="text-sm text-white/40">No public findings yet.</p>
        )}

        {!loading && !error && cards.length > 0 && (
          <div className="grid gap-4 sm:grid-cols-2">
            {cards.map((card) => (
              <FindingShareCard
                key={`${card.domain}/${card.findingSlug}/${card.auditId}`}
                card={card}
              />
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
