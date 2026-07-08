import React, { useCallback, useState } from 'react';
import { Activity, Search, TrendingUp, TrendingDown, Minus } from 'lucide-react';
import AppPageFrame from '../components/AppPageFrame.js';
import apiFetch from '../utils/api.js';
import type {
  CitationEngine,
  LlmTrackerRow,
  LlmTrackerSurface,
  TrackerSentiment,
} from '@aivis/shared-types';

const ENGINE_LABEL: Record<CitationEngine, string> = {
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  claude: 'Claude',
  google_ai: 'Google AI',
};

const SENTIMENT_STYLE: Record<TrackerSentiment, { label: string; cls: string }> = {
  positive: { label: 'Positive', cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30' },
  neutral: { label: 'Neutral', cls: 'bg-white/10 text-white/70 border-white/15' },
  negative: { label: 'Negative', cls: 'bg-rose-500/15 text-rose-300 border-rose-400/30' },
  absent: { label: 'Absent', cls: 'bg-zinc-500/10 text-zinc-400 border-white/10' },
};

function normalizeUrl(raw: string): string {
  const t = raw.trim();
  if (!t) return '';
  return /^https?:\/\//i.test(t) ? t : `https://${t}`;
}

function VisibilityBar({ value }: { value: number }) {
  const tone = value >= 70 ? 'bg-emerald-400' : value >= 35 ? 'bg-amber-400' : 'bg-rose-400';
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-white/10">
        <div className={`h-full ${tone}`} style={{ width: `${Math.max(2, value)}%` }} />
      </div>
      <span className="tabular-nums text-xs text-white/65">{value}</span>
    </div>
  );
}

function MovementIcon({ movement }: { movement: LlmTrackerRow['movement'] }) {
  if (movement === 'gained')
    return <TrendingUp className="h-3.5 w-3.5 text-emerald-400" aria-label="gained" />;
  if (movement === 'lost')
    return <TrendingDown className="h-3.5 w-3.5 text-rose-400" aria-label="lost" />;
  return <Minus className="h-3.5 w-3.5 text-white/30" aria-label="stable" />;
}

export default function LlmTrackerPage() {
  const [url, setUrl] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [surface, setSurface] = useState<LlmTrackerSurface | null>(null);

  const track = useCallback(async () => {
    const normalized = normalizeUrl(url);
    if (!normalized) {
      setError('Enter a URL to track.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(`/api/llm-tracker?url=${encodeURIComponent(normalized)}`, {
        timeoutMs: 30000,
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}));
        throw new Error(payload?.error || `Request failed (${res.status})`);
      }
      const data = (await res.json()) as LlmTrackerSurface;
      setSurface(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load tracker.');
      setSurface(null);
    } finally {
      setLoading(false);
    }
  }, [url]);

  return (
    <AppPageFrame
      icon={Activity}
      title="Live LLM Tracker"
      subtitle="Per-prompt citation tracking across ChatGPT, Perplexity, Claude, and Google AI — rank, sentiment, visibility, the brands each engine names, and the sources it cites. Built from your real citation tests."
    >
      <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <label className="flex-1">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-[0.16em] text-[#f4b860]/78">
              Tracked URL
            </span>
            <input
              type="text"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') track();
              }}
              placeholder="example.com"
              className="w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-[#f4b860]/50 focus:outline-none"
            />
          </label>
          <button
            type="button"
            onClick={track}
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#f4b860] px-4 py-2 text-sm font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-50"
          >
            <Search className="h-4 w-4" />
            {loading ? 'Tracking…' : 'Track citations'}
          </button>
        </div>
        {error && <p className="mt-3 text-sm text-rose-300">{error}</p>}
        <p className="mt-3 text-xs text-white/45">
          Rows reflect your most recent citation test for this URL. Run a Citation/Answer-Presence
          scan first to populate the table; movement compares against the prior test.
        </p>
      </section>

      {surface && (
        <>
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Prompts tracked" value={String(surface.totalPrompts)} />
            <Stat label="Cited rows" value={`${surface.citedRows} / ${surface.rows.length}`} />
            <Stat label="Mean visibility" value={`${surface.meanVisibility}`} />
            <Stat label="Engines" value={String(surface.engines.length)} />
          </section>

          {surface.rows.length === 0 ? (
            <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-8 text-center">
              <p className="text-sm text-white/65">
                No citation measurements yet for{' '}
                <span className="text-white/85">{surface.url}</span>. Run a citation scan from
                Answer Presence, then return here.
              </p>
            </section>
          ) : (
            <section className="overflow-x-auto rounded-2xl border border-white/10 bg-white/[0.02]">
              <table className="w-full min-w-[920px] border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] uppercase tracking-[0.12em] text-white/45">
                    <th className="px-3 py-2.5 font-semibold">Prompt</th>
                    <th className="px-3 py-2.5 font-semibold">Engine</th>
                    <th className="px-3 py-2.5 font-semibold">Rank</th>
                    <th className="px-3 py-2.5 font-semibold">Sentiment</th>
                    <th className="px-3 py-2.5 font-semibold">Visibility</th>
                    <th className="px-3 py-2.5 font-semibold">Top brands</th>
                    <th className="px-3 py-2.5 font-semibold">#</th>
                    <th className="px-3 py-2.5 font-semibold">Top sources</th>
                    <th className="px-3 py-2.5 font-semibold">Move</th>
                  </tr>
                </thead>
                <tbody>
                  {surface.rows.map((row, i) => {
                    const sentiment = SENTIMENT_STYLE[row.sentiment];
                    return (
                      <tr
                        key={`${row.prompt}-${row.engine}-${i}`}
                        className="border-b border-white/5 align-top hover:bg-white/[0.03]"
                      >
                        <td className="max-w-[260px] px-3 py-3 text-white/85">{row.prompt}</td>
                        <td className="px-3 py-3 text-white/70">{ENGINE_LABEL[row.engine]}</td>
                        <td className="px-3 py-3 tabular-nums text-white/70">
                          {row.rank != null ? `#${row.rank}` : '—'}
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={`inline-block rounded-full border px-2 py-0.5 text-[11px] ${sentiment.cls}`}
                          >
                            {sentiment.label}
                          </span>
                        </td>
                        <td className="px-3 py-3">
                          <VisibilityBar value={row.visibility} />
                        </td>
                        <td className="max-w-[220px] px-3 py-3 text-white/65">
                          {row.topBrands.length ? row.topBrands.join(', ') : '—'}
                        </td>
                        <td className="px-3 py-3 tabular-nums text-white/55">{row.brandCount}</td>
                        <td className="max-w-[220px] px-3 py-3 text-white/55">
                          {row.topSources.length ? row.topSources.join(', ') : '—'}
                        </td>
                        <td className="px-3 py-3">
                          <MovementIcon movement={row.movement} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          )}
          <p className="text-xs text-white/35">
            Generated {new Date(surface.generatedAt).toLocaleString()}. Sentiment is a deterministic
            lexicon read of the cited excerpt; visibility blends citation frequency and best rank.
          </p>
        </>
      )}
    </AppPageFrame>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
      <div className="text-[11px] uppercase tracking-[0.12em] text-white/45">{label}</div>
      <div className="mt-1 text-xl font-semibold text-[#fff4e6] tabular-nums">{value}</div>
    </div>
  );
}
