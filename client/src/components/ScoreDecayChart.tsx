/**
 * ScoreDecayChart
 *
 * Plots historical visibility scores from the score_trends table and surfaces
 * a 30-day linear decay forecast. Uses GET /api/analytics/score-trends.
 * Stays invisible until at least 2 data points exist.
 */

import { useCallback, useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { TrendingUp, TrendingDown, Minus, Activity, RefreshCw } from 'lucide-react';
import { apiFetch } from '../utils/api.js';
import { API_URL } from '../config.js';

interface SeriesPoint {
  date: string;
  score: number;
  trend_basis: string;
  category_scores: Record<string, number>;
}

interface Summary {
  first_score: number;
  latest_score: number;
  delta: number;
  direction: 'up' | 'down';
  days_span: number;
  decay_rate_per_day: number;
  snapshots: number;
}

interface Forecast {
  score_in_30d: number;
  confidence: number;
}

interface TrendsResponse {
  success: boolean;
  url: string;
  series: SeriesPoint[];
  summary: Summary | null;
  forecast: Forecast | null;
  category_trends: Record<string, { first: number; latest: number; delta: number }>;
}

function DirectionIcon({ direction }: { direction: 'up' | 'down' | 'flat' }) {
  if (direction === 'up') return <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />;
  if (direction === 'down') return <TrendingDown className="h-3.5 w-3.5 text-red-400" />;
  return <Minus className="h-3.5 w-3.5 text-white/40" />;
}

function deltaColor(d: number): string {
  if (d > 0) return 'text-emerald-400';
  if (d < 0) return 'text-red-400';
  return 'text-white/45';
}

const CATEGORY_COLORS: Record<string, string> = {
  citations: '#56C3B6',
  schema: '#7C6CF0',
  content: '#F0A14A',
  technical: '#E05A77',
  authority: '#4AB8F0',
};

function categoryColor(key: string): string {
  return CATEGORY_COLORS[key] ?? '#ffffff55';
}

export default function ScoreDecayChart({ url }: { url: string }) {
  const [data, setData] = useState<TrendsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!url) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(
        `${API_URL}/api/analytics/score-trends?url=${encodeURIComponent(url)}&limit=90`
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string })?.error || `HTTP ${res.status}`);
      }
      setData((await res.json()) as TrendsResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load score trends');
    } finally {
      setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-5 animate-pulse">
        <div className="h-4 w-48 rounded bg-white/8" />
        <div className="mt-4 h-52 rounded-xl bg-white/5" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded-2xl border border-red-500/20 bg-red-500/5 p-4 flex items-center justify-between gap-3">
        <p className="text-xs text-red-300/80">Score trends unavailable: {error}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 text-xs text-white/55 hover:text-white/85"
        >
          <RefreshCw className="h-3.5 w-3.5" /> Retry
        </button>
      </div>
    );
  }
  if (!data || !data.summary || data.series.length < 2) return null;

  const { summary, forecast, category_trends } = data;
  const direction = summary.direction;

  // Build chart rows. Add a forecast point if we have enough data.
  const chartData: Array<Record<string, string | number | null>> = data.series.map((p) => ({
    date: p.date,
    score: p.score,
    forecasted: null,
  }));
  if (forecast && data.series.length >= 3) {
    const lastDate = new Date(data.series[data.series.length - 1].date);
    lastDate.setDate(lastDate.getDate() + 30);
    chartData.push({
      date: lastDate.toISOString().slice(0, 10),
      score: null,
      forecasted: forecast.score_in_30d,
    });
  }

  const categoryKeys = Object.keys(category_trends).slice(0, 5);

  return (
    <section className="rounded-2xl border border-white/10 bg-charcoal-deep p-5">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-cyan-400 shrink-0" />
          <h3 className="text-sm font-semibold text-white">Visibility score trend</h3>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-white/45">{summary.days_span}d span</span>
          <span className="font-bold text-white/90 text-sm">{summary.latest_score}</span>
          <span className={`inline-flex items-center gap-1 ${deltaColor(summary.delta)}`}>
            <DirectionIcon direction={direction} />
            {summary.delta >= 0 ? '+' : ''}
            {summary.delta}
          </span>
        </div>
      </div>

      {/* Score line chart */}
      <div className="h-52 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartData} margin={{ top: 6, right: 12, left: -16, bottom: 0 }}>
            <defs>
              <linearGradient id="scoreGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#56C3B6" stopOpacity={0.3} />
                <stop offset="95%" stopColor="#56C3B6" stopOpacity={0} />
              </linearGradient>
              <linearGradient id="forecastGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor="#F0A14A" stopOpacity={0.2} />
                <stop offset="95%" stopColor="#F0A14A" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
            <XAxis
              dataKey="date"
              tick={{ fill: 'rgba(255,255,255,0.5)', fontSize: 10 }}
              tickLine={false}
              axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
              minTickGap={28}
            />
            <YAxis
              domain={[0, 100]}
              tick={{ fill: 'rgba(255,255,255,0.5)', fontSize: 10 }}
              tickLine={false}
              axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
              width={28}
            />
            <Tooltip
              contentStyle={{
                background: 'rgba(24,18,15,0.96)',
                border: '1px solid rgba(86,195,182,0.24)',
                borderRadius: 12,
                fontSize: 12,
              }}
              labelStyle={{ color: 'rgba(255,255,255,0.6)' }}
              formatter={(value, name) => [
                value,
                name === 'score' ? 'Visibility Score' : '30d Forecast',
              ]}
            />
            {summary.decay_rate_per_day > 0.2 && (
              <ReferenceLine
                y={summary.latest_score}
                stroke="rgba(240,161,74,0.4)"
                strokeDasharray="4 3"
                label={{
                  value: 'now',
                  position: 'insideTopRight',
                  fill: 'rgba(240,161,74,0.6)',
                  fontSize: 10,
                }}
              />
            )}
            <Area
              type="monotone"
              dataKey="score"
              stroke="#56C3B6"
              strokeWidth={2}
              fill="url(#scoreGrad)"
              dot={false}
              activeDot={{ r: 4 }}
              connectNulls={false}
            />
            {forecast && data.series.length >= 3 && (
              <Area
                type="monotone"
                dataKey="forecasted"
                stroke="#F0A14A"
                strokeWidth={2}
                strokeDasharray="5 4"
                fill="url(#forecastGrad)"
                dot={{ r: 4, fill: '#F0A14A' }}
                connectNulls={false}
              />
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>

      {/* Forecast callout */}
      {forecast && data.series.length >= 3 && (
        <div className="mt-3 flex items-center justify-between rounded-xl border border-amber-400/15 bg-amber-400/5 px-3 py-2">
          <div>
            <p className="text-[11px] text-white/50">30-day forecast</p>
            <p className="text-sm font-bold text-amber-300">{forecast.score_in_30d} / 100</p>
          </div>
          <div className="text-right">
            <p className="text-[11px] text-white/50">Confidence</p>
            <p className="text-sm font-bold text-white/70">
              {(forecast.confidence * 100).toFixed(0)}%
            </p>
          </div>
          {forecast.score_in_30d < summary.latest_score - 10 && (
            <div className="rounded-lg bg-red-500/10 border border-red-500/20 px-2 py-1">
              <p className="text-[10px] text-red-400 font-semibold">DECAY ALERT</p>
            </div>
          )}
        </div>
      )}

      {/* Category trend chips */}
      {categoryKeys.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {categoryKeys.map((k) => {
            const ct = category_trends[k];
            return (
              <div
                key={k}
                className="flex items-center gap-1.5 rounded-lg border border-white/8 bg-white/[0.03] px-2.5 py-1"
              >
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: categoryColor(k) }}
                />
                <span className="text-[11px] text-white/60 capitalize">{k}</span>
                <span className={`text-[11px] font-medium ${deltaColor(ct.delta)}`}>
                  {ct.delta >= 0 ? '+' : ''}
                  {ct.delta.toFixed(1)}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <p className="mt-3 text-[11px] text-white/30">
        {summary.snapshots} score snapshots · {summary.days_span} days· Forecast uses historical
        data to estimate future performance.
      </p>
    </section>
  );
}
