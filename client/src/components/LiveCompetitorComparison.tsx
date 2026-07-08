import React, { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus, X, Loader2, Trophy, ArrowRight } from 'lucide-react';
import apiFetch from '../utils/api.js';
import type { LiveComparisonResult } from '@aivis/shared-types';

const MAX_COMPETITORS = 3;

export default function LiveCompetitorComparison({
  defaultYourUrl = '',
}: {
  defaultYourUrl?: string;
}) {
  const navigate = useNavigate();
  const [yourUrl, setYourUrl] = useState(defaultYourUrl);
  const [competitors, setCompetitors] = useState<string[]>(['']);
  const [result, setResult] = useState<LiveComparisonResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const addCompetitor = () => setCompetitors((c) => (c.length >= MAX_COMPETITORS ? c : [...c, '']));
  const removeCompetitor = (i: number) => setCompetitors((c) => c.filter((_, idx) => idx !== i));
  const setCompetitor = (i: number, v: string) =>
    setCompetitors((c) => c.map((x, idx) => (idx === i ? v : x)));

  const run = useCallback(async () => {
    if (!yourUrl.trim()) {
      setError('Please enter your website URL.');
      return;
    }
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const r = await apiFetch('/api/competitors/live-comparison', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          yourUrl: yourUrl.trim(),
          competitorUrls: competitors.map((c) => c.trim()).filter(Boolean),
        }),
      });
      const d = await r.json();
      if (!r.ok || !d?.comparison) {
        setError(d?.error || 'Could not run the comparison. Check the URLs and try again.');
        return;
      }
      setResult(d.comparison as LiveComparisonResult);
    } catch {
      setError('Could not run the comparison. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [yourUrl, competitors]);

  const headers = result ? [result.yourSite, ...result.competitors] : [];

  return (
    <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-5">
      <h2 className="text-base font-semibold text-white/90">Compare AI Visibility, live</h2>
      <p className="mt-1 text-sm text-white/55">
        See how your website performs against competitors in AI answers. We scan each site right
        now, no setup.
      </p>

      {/* Inputs */}
      <div className="mt-4 space-y-3">
        <div>
          <label className="text-xs uppercase tracking-wide text-white/50">Your website</label>
          <input
            type="url"
            value={yourUrl}
            onChange={(e) => setYourUrl(e.target.value)}
            placeholder="https://yoursite.com"
            className="mt-1 w-full rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm outline-none focus:border-orange-400/50"
          />
        </div>

        {competitors.map((c, i) => (
          <div key={i}>
            <label className="text-xs uppercase tracking-wide text-white/50">
              Competitor {i + 1}
            </label>
            <div className="mt-1 flex gap-2">
              <input
                type="url"
                value={c}
                onChange={(e) => setCompetitor(i, e.target.value)}
                placeholder={`https://competitor${i + 1}.com`}
                className="flex-1 rounded-lg border border-white/15 bg-black/30 px-3 py-2 text-sm outline-none focus:border-orange-400/50"
              />
              {competitors.length > 1 && (
                <button
                  onClick={() => removeCompetitor(i)}
                  aria-label="Remove competitor"
                  className="rounded-lg border border-white/15 px-2 text-white/50 transition hover:border-rose-400/40 hover:text-rose-300"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        ))}

        <div className="flex flex-wrap items-center gap-3">
          {competitors.length < MAX_COMPETITORS && (
            <button
              onClick={addCompetitor}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 px-3 py-1.5 text-xs text-white/70 transition hover:border-orange-400/40 hover:text-white"
            >
              <Plus className="h-3.5 w-3.5" /> Add another competitor
            </button>
          )}
          <button
            onClick={run}
            disabled={loading || !yourUrl.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-black transition hover:bg-orange-400 disabled:opacity-50"
          >
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <ArrowRight className="h-4 w-4" />
            )}
            {loading ? 'Scanning…' : 'Run Comparison'}
          </button>
        </div>
        {error && <p className="text-sm text-rose-400">{error}</p>}
      </div>

      {/* Results */}
      {result && (
        <div className="mt-6">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="text-left text-white/55">
                  <th className="py-2 pr-3 font-medium">Feature</th>
                  {headers.map((s, i) => (
                    <th
                      key={s.url}
                      className={`py-2 px-3 font-medium ${i === 0 ? 'text-orange-300' : 'text-white/75'}`}
                    >
                      {s.host}
                      {i === 0 ? ' (you)' : ''}
                      {!s.ok && <span className="ml-1 text-rose-400">!</span>}
                    </th>
                  ))}
                  <th className="py-2 pl-3 font-medium">What to do</th>
                </tr>
              </thead>
              <tbody>
                {result.rows.map((row) => (
                  <tr key={row.feature} className="border-t border-white/10">
                    <td className="py-2 pr-3 font-medium text-white/85">{row.feature}</td>
                    {row.values.map((v, i) => (
                      <td
                        key={i}
                        className={`py-2 px-3 ${
                          row.winnerIndex === i ? 'font-semibold text-emerald-400' : 'text-white/70'
                        }`}
                      >
                        {row.winnerIndex === i && <Trophy className="mr-1 inline h-3 w-3" />}
                        {v}
                      </td>
                    ))}
                    <td className="py-2 pl-3 text-xs text-white/55">{row.tip}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 rounded-xl border border-cyan-400/20 bg-cyan-500/5 p-4">
            <p className="text-xs uppercase tracking-wide text-cyan-200/80">Key insight</p>
            <p className="mt-1 text-sm leading-relaxed text-white/80">{result.insights}</p>
          </div>

          <button
            onClick={() => navigate('/app/domain-audit')}
            className="mt-4 inline-flex items-center gap-2 rounded-lg border border-white/15 px-4 py-2 text-sm text-white/80 transition hover:border-orange-400/40 hover:text-white"
          >
            Run a full site audit on your website <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
