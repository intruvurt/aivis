/**
 * Small, dependency-free charts for the Benchmarks and Analytics pages.
 *
 * Every chart takes real values only. When there is nothing to plot it renders
 * an empty state instead of a placeholder number, so a chart can never show a
 * figure that was not measured.
 *
 * Colour rules (see the dataviz guidance used for these pages):
 * - Score bands use the reserved status colours and always carry a text label,
 *   so the band is never told by colour alone.
 * - Category and platform bars use one hue: they show magnitude, not identity.
 * - The trend is one 2px line with hover points and a native tooltip.
 */
import React, { useId, useState } from 'react';
import { ChevronDown, Info } from 'lucide-react';

// Status palette (validated for dark surfaces): critical, serious, warning, good.
const STATUS = {
  critical: '#dc3c3d',
  serious: '#f18a59',
  warning: '#fbb315',
  good: '#0aac23',
} as const;

type Band = keyof typeof STATUS;

const BAND_LABEL: Record<Band, string> = {
  critical: 'Not citation-ready',
  serious: 'Weak',
  warning: 'Partly ready',
  good: 'Citation-ready',
};

/** Pick a band from the lowest score a bucket label covers ("30-49", "61–80", "70+"). */
export function bandForBucket(bucket: string): Band {
  const lower = Number.parseInt(String(bucket).replace(/[^\d].*$/, ''), 10);
  if (!Number.isFinite(lower)) return 'warning';
  if (lower < 30) return 'critical';
  if (lower < 50) return 'serious';
  if (lower < 70) return 'warning';
  return 'good';
}

export function bandForScore(score: number): Band {
  if (score < 30) return 'critical';
  if (score < 50) return 'serious';
  if (score < 70) return 'warning';
  return 'good';
}

function EmptyChart({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-dashed border-white/15 bg-white/[0.02] px-4 py-6 text-center text-sm text-white/55">
      {message}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Score band distribution
// ---------------------------------------------------------------------------

export interface BandItem {
  bucket: string;
  count: number;
}

export function ScoreBandChart({
  items,
  total,
  emptyMessage = 'No scored audits yet.',
}: {
  items: BandItem[];
  total: number;
  emptyMessage?: string;
}) {
  if (!total || items.every((i) => !i.count)) return <EmptyChart message={emptyMessage} />;
  return (
    <div className="space-y-2.5" role="list" aria-label="Score distribution">
      {items.map(({ bucket, count }) => {
        const band = bandForBucket(bucket);
        const pct = total > 0 ? Math.round((count / total) * 100) : 0;
        return (
          <div
            key={bucket}
            role="listitem"
            className="grid grid-cols-[7.5rem_1fr_5.5rem] items-center gap-3"
            title={`${bucket}: ${count.toLocaleString()} of ${total.toLocaleString()} (${pct}%)`}
          >
            <span className="text-xs text-white/70 text-right leading-tight">
              <span className="font-mono text-white/85">{bucket}</span>
              <span className="block text-[10px] text-white/45">{BAND_LABEL[band]}</span>
            </span>
            <div className="h-5 rounded-md bg-white/[0.05] overflow-hidden">
              <div
                className="h-full rounded-r-[4px] transition-[width] duration-700"
                style={{
                  width: `${count > 0 ? Math.max(pct, 1.5) : 0}%`,
                  backgroundColor: STATUS[band],
                }}
              />
            </div>
            <span className="text-xs text-white/70 font-mono tabular-nums">
              {pct}% <span className="text-white/40">({count.toLocaleString()})</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}

// ---------------------------------------------------------------------------
// 0-100 bars (category averages, platform averages)
// ---------------------------------------------------------------------------

export interface ScoreBarItem {
  label: string;
  value: number;
  note?: string;
}

export function ScoreBarChart({
  items,
  emptyMessage = 'Not measured yet.',
  color = '#22d3ee',
}: {
  items: ScoreBarItem[];
  emptyMessage?: string;
  color?: string;
}) {
  const rows = items.filter((i) => Number.isFinite(i.value));
  if (!rows.length) return <EmptyChart message={emptyMessage} />;
  return (
    <div className="space-y-2.5">
      {/* 70 = the citation-ready threshold used across AiVIS */}
      {rows.map((item) => {
        const v = Math.max(0, Math.min(100, Math.round(item.value)));
        return (
          <div
            key={item.label}
            className="grid grid-cols-[minmax(7rem,12rem)_1fr_3rem] items-center gap-3"
            title={`${item.label}: ${v}/100${item.note ? ` (${item.note})` : ''}`}
          >
            <span className="text-xs text-white/75 leading-tight truncate">{item.label}</span>
            <div className="relative h-4 rounded-md bg-white/[0.05] overflow-hidden">
              <div
                className="h-full rounded-r-[4px] transition-[width] duration-700"
                style={{ width: `${Math.max(v, 1)}%`, backgroundColor: color }}
              />
              <span
                aria-hidden="true"
                className="absolute top-0 bottom-0 w-px bg-white/35"
                style={{ left: '70%' }}
              />
            </div>
            <span className="text-xs text-white/80 font-mono tabular-nums text-right">{v}</span>
          </div>
        );
      })}
      <p className="text-[11px] text-white/40 pt-1">
        The thin line marks 70, the score AiVIS treats as citation-ready.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Score trend line
// ---------------------------------------------------------------------------

export interface TrendPoint {
  date: string;
  value: number;
  count?: number;
}

export function ScoreTrendChart({
  points,
  emptyMessage = 'Run at least two audits on different days to see a trend.',
  color = '#22d3ee',
}: {
  points: TrendPoint[];
  emptyMessage?: string;
  color?: string;
}) {
  const [hover, setHover] = useState<number | null>(null);
  const gradientId = useId().replace(/:/g, '');
  const data = points.filter((p) => Number.isFinite(p.value));
  if (data.length < 2) return <EmptyChart message={emptyMessage} />;

  const W = 640;
  const H = 200;
  const PAD_L = 32;
  const PAD_R = 12;
  const PAD_T = 12;
  const PAD_B = 26;
  const innerW = W - PAD_L - PAD_R;
  const innerH = H - PAD_T - PAD_B;
  const x = (i: number) =>
    PAD_L + (data.length === 1 ? innerW / 2 : (i / (data.length - 1)) * innerW);
  const y = (v: number) => PAD_T + innerH - (Math.max(0, Math.min(100, v)) / 100) * innerH;

  const line = data
    .map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`)
    .join(' ');
  const area = `${line} L${x(data.length - 1).toFixed(1)},${y(0)} L${x(0).toFixed(1)},${y(0)} Z`;
  const labelEvery = Math.max(1, Math.ceil(data.length / 6));
  const active = hover !== null ? data[hover] : null;

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full h-auto"
        role="img"
        aria-label={`Score trend over ${data.length} days, from ${data[0].value} to ${data[data.length - 1].value}`}
        onMouseLeave={() => setHover(null)}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.28" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 30, 50, 70, 100].map((g) => (
          <g key={g}>
            <line
              x1={PAD_L}
              x2={W - PAD_R}
              y1={y(g)}
              y2={y(g)}
              stroke={g === 70 ? 'rgba(10,172,35,0.55)' : 'rgba(255,255,255,0.08)'}
              strokeDasharray={g === 70 ? '4 4' : undefined}
            />
            <text
              x={PAD_L - 6}
              y={y(g) + 3}
              textAnchor="end"
              fontSize="10"
              fill="rgba(255,255,255,0.45)"
            >
              {g}
            </text>
          </g>
        ))}
        <path d={area} fill={`url(#${gradientId})`} />
        <path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" />
        {data.map((p, i) => (
          <g key={`${p.date}-${i}`}>
            {i % labelEvery === 0 || i === data.length - 1 ? (
              <text
                x={x(i)}
                y={H - 8}
                textAnchor="middle"
                fontSize="10"
                fill="rgba(255,255,255,0.45)"
              >
                {p.date.length > 7 ? p.date.slice(5) : p.date}
              </text>
            ) : null}
            <circle
              cx={x(i)}
              cy={y(p.value)}
              r={hover === i ? 5 : 3.5}
              fill={hover === i ? color : '#0a0d15'}
              stroke={color}
              strokeWidth={2}
            />
            {/* Hit target larger than the mark */}
            <rect
              x={x(i) - innerW / data.length / 2}
              y={PAD_T}
              width={Math.max(8, innerW / data.length)}
              height={innerH}
              fill="transparent"
              onMouseEnter={() => setHover(i)}
            >
              <title>{`${p.date}: ${p.value}/100${p.count ? ` (${p.count} audit${p.count === 1 ? '' : 's'})` : ''}`}</title>
            </rect>
          </g>
        ))}
      </svg>
      {active ? (
        <div className="pointer-events-none absolute right-2 top-2 rounded-lg border border-white/15 bg-black/80 px-3 py-1.5 text-xs text-white/85">
          <span className="text-white/55">{active.date}</span> · {active.value}/100
          {active.count ? <span className="text-white/55"> · {active.count} audits</span> : null}
        </div>
      ) : null}
      <p className="text-[11px] text-white/40 mt-1">
        Dashed green line = 70, the citation-ready threshold. Each point is the average score of
        audits run that day.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Plain-language explainer
// ---------------------------------------------------------------------------

export interface MetricExplainerItem {
  name: string;
  what: string;
  how: string;
  source: string;
}

export function MetricExplainerList({
  title = 'What these numbers mean',
  items,
  defaultOpen = false,
}: {
  title?: string;
  items: MetricExplainerItem[];
  defaultOpen?: boolean;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className="rounded-2xl border border-white/12 bg-white/[0.03]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left"
      >
        <span className="flex items-center gap-2 text-sm font-semibold text-white">
          <Info className="h-4 w-4 text-cyan-300" />
          {title}
        </span>
        <ChevronDown
          className={`h-4 w-4 text-white/60 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>
      {open ? (
        <dl className="grid gap-3 px-5 pb-5 sm:grid-cols-2">
          {items.map((m) => (
            <div key={m.name} className="rounded-xl border border-white/10 bg-black/20 p-4">
              <dt className="text-sm font-semibold text-white">{m.name}</dt>
              <dd className="mt-1.5 space-y-1.5 text-xs leading-relaxed text-white/70">
                <p>
                  <span className="text-white/45">What it tells you: </span>
                  {m.what}
                </p>
                <p>
                  <span className="text-white/45">How it is calculated: </span>
                  {m.how}
                </p>
                <p>
                  <span className="text-white/45">Where it comes from: </span>
                  {m.source}
                </p>
              </dd>
            </div>
          ))}
        </dl>
      ) : null}
    </section>
  );
}

export { STATUS as METRIC_STATUS_COLORS, bandForScore as metricBandForScore };
