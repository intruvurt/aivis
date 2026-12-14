/**
 * CitationEngineTrendChart
 *
 * Per-engine citation trend tracking. Plots how often the given URL is mentioned
 * on each AI answer engine (ChatGPT, Perplexity, Claude, Google AI) over time,
 * using GET /api/analytics/citation-trends. Surfacing/observability only, this
 * reads recorded citation-test history and never affects the deterministic
 * CITE LEDGER score.
 *
 * Renders nothing when there is no trend history yet, so it stays out of the way
 * until a user has run citation tests.
 */

import { useCallback, useEffect, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  TrendingUp,
  TrendingDown,
  Minus,
  LineChart as LineChartIcon,
  RefreshCw,
} from 'lucide-react';
import { apiFetch } from '../utils/api.js';
import { API_URL } from '../config.js';
import { PLATFORM_PALETTE } from '../constants/uiPalette.js';

type Engine = 'chatgpt' | 'perplexity' | 'claude' | 'google_ai';

const ENGINES: Engine[] = ['chatgpt', 'perplexity', 'claude', 'google_ai'];
const ENGINE_LABEL: Record<Engine, string> = {
  chatgpt: 'ChatGPT',
  perplexity: 'Perplexity',
  claude: 'Claude',
  google_ai: 'Google AI',
};

interface SeriesPoint {
  sampled_at: string;
  mention_rate: number;
  total_queries: number;
  mentioned_count: number;
  platforms: Record<string, number>;
}

interface PerEngine {
  engine: Engine;
  latest: number;
  first: number;
  delta: number;
  direction: 'up' | 'down' | 'flat';
}

interface TrendResponse {
  success: boolean;
  url: string;
  engines: Engine[];
  series: SeriesPoint[];
  per_engine: PerEngine[];
  overall: {
    latest_mention_rate: number;
    first_mention_rate: number;
    delta: number;
    direction: 'up' | 'down' | 'flat';
    snapshots: number;
  } | null;
}

function DirectionIcon({ direction }: { direction: 'up' | 'down' | 'flat' }) {
  if (direction === 'up') return <TrendingUp className="h-3.5 w-3.5 text-emerald-400" />;
  if (direction === 'down') return <TrendingDown className="h-3.5 w-3.5 text-red-400" />;
  return <Minus className="h-3.5 w-3.5 text-white/40" />;
}

function deltaColor(direction: 'up' | 'down' | 'flat'): string {
  if (direction === 'up') return 'text-emerald-400';
  if (direction === 'down') return 'text-red-400';
  return 'text-white/45';
}

export default function CitationEngineTrendChart({ url }: { url: string }) {
  const [data, setData] = useState<TrendResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!url) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch(
        `${API_URL}/api/analytics/citation-trends?url=${encodeURIComponent(url)}&limit=60`
      );
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error((body as { error?: string })?.error || `HTTP ${res.status}`);
      }
      setData((await res.json()) as TrendResponse);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load citation trends');
    } finally {
      setLoading(false);
    }
  }, [url]);

  useEffect(() => {
    void load();
  }, [load]);

  // Stay invisible until there's something to show (≥2 snapshots makes a trend).
  if (loading) {
    return (
      <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-5 animate-pulse">
        <div className="h-4 w-48 rounded bg-white/8" />
        <div className="mt-4 h-48 rounded-xl bg-white/5" />
      </div>
    );
  }
  if (error) {
    return (
      <div className="rounded-2xl border border-red-500/20 bg-red-500/5 p-4 flex items-center justify-between gap-3">
        <p className="text-xs text-red-300/80">Citation trends unavailable: {error}</p>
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
  if (!data || !data.overall || data.series.length < 2) return null;

  // Shape chart rows: one row per snapshot, one numeric key per engine.
  const chartData = data.series.map((point) => {
    const row: Record<string, string | number> = {
      date: point.sampled_at.slice(0, 10),
    };
    for (const engine of ENGINES) row[engine] = point.platforms[engine] ?? 0;
    return row;
  });

  return (
    <section className="rounded-2xl border border-white/10 bg-charcoal-deep p-5">
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <div className="flex items-center gap-2">
          <LineChartIcon className="h-4 w-4 text-cyan-400 shrink-0" />
          <h3 className="text-sm font-semibold text-white">Per-engine citation trend</h3>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-white/45">Overall mention rate</span>
          <span className="font-semibold text-white/85">
            {data.overall.latest_mention_rate.toFixed(1)}%
          </span>
          <span className={`inline-flex items-center gap-1 ${deltaColor(data.overall.direction)}`}>
            <DirectionIcon direction={data.overall.direction} />
            {data.overall.delta >= 0 ? '+' : ''}
            {data.overall.delta.toFixed(1)}%
          </span>
        </div>
      </div>

      {/* Per-engine delta chips */}
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {data.per_engine.map((pe) => (
          <div
            key={pe.engine}
            className="rounded-xl border border-white/8 bg-white/[0.03] px-3 py-2"
            style={{ borderColor: PLATFORM_PALETTE[pe.engine]?.border }}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-white/70">
                {ENGINE_LABEL[pe.engine]}
              </span>
              <DirectionIcon direction={pe.direction} />
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span
                className="text-lg font-bold"
                style={{ color: PLATFORM_PALETTE[pe.engine]?.fill }}
              >
                {pe.latest}
              </span>
              <span className={`text-[11px] ${deltaColor(pe.direction)}`}>
                {pe.delta >= 0 ? '+' : ''}
                {pe.delta}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Multi-line trend */}
      <div className="h-56 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={chartData} margin={{ top: 6, right: 12, left: -16, bottom: 0 }}>
            <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
            <XAxis
              dataKey="date"
              tick={{ fill: 'rgba(255,255,255,0.5)', fontSize: 10 }}
              tickLine={false}
              axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
              minTickGap={24}
            />
            <YAxis
              tick={{ fill: 'rgba(255,255,255,0.5)', fontSize: 10 }}
              tickLine={false}
              axisLine={{ stroke: 'rgba(255,255,255,0.1)' }}
              allowDecimals={false}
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
            />
            <Legend
              formatter={(value: string) => ENGINE_LABEL[value as Engine] ?? value}
              wrapperStyle={{ fontSize: 11 }}
            />
            {ENGINES.map((engine) => (
              <Line
                key={engine}
                type="monotone"
                dataKey={engine}
                stroke={PLATFORM_PALETTE[engine]?.fill}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4 }}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>

      <p className="mt-3 text-[11px] text-white/30">
        Mentions per engine across your recorded citation tests ({data.overall.snapshots}{' '}
        snapshots). Observability only, does not affect your CITE LEDGER score.
      </p>
    </section>
  );
}
