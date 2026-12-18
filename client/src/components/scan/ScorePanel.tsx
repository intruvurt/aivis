/**
 * ScorePanel.tsx
 *
 * Animated score reveal: SVG arc ring (count-up) + three layer cells
 * with staggered entrance. Fixed schema, zero layout freedom.
 */

import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import type { LayerScores } from '../../machines/scanMachine.js';

interface Props {
  overall: number;
  /** A layer the scan did not measure is null and shows as "not measured", never a made-up 50. */
  scores: { [K in keyof LayerScores]: number | null };
}

// ── Color map ─────────────────────────────────────────────────────────────────

function scoreColor(v: number): string {
  if (v >= 80) return '#10b981';
  if (v >= 60) return '#34d399';
  if (v >= 40) return '#f59e0b';
  if (v >= 20) return '#f97316';
  return '#ef4444';
}

function scoreTailwind(v: number): string {
  if (v >= 80) return 'text-emerald-400';
  if (v >= 60) return 'text-green-400';
  if (v >= 40) return 'text-amber-400';
  if (v >= 20) return 'text-orange-400';
  return 'text-red-400';
}

function scoreLabel(v: number): string {
  if (v >= 80) return 'Strong';
  if (v >= 65) return 'Good';
  if (v >= 50) return 'Moderate';
  if (v >= 35) return 'Weak';
  return 'Critical';
}

function layerBarColor(v: number): string {
  if (v >= 80) return 'from-emerald-500 to-emerald-400';
  if (v >= 60) return 'from-green-500 to-green-400';
  if (v >= 40) return 'from-amber-500 to-amber-400';
  if (v >= 20) return 'from-orange-500 to-orange-400';
  return 'from-red-600 to-red-400';
}

// ── Count-up hook ─────────────────────────────────────────────────────────────

function useCountUp(target: number, durationMs = 900): number {
  const [value, setValue] = useState(0);
  const raf = useRef<number>(0);

  useEffect(() => {
    const start = performance.now();
    const from = 0;

    function tick(now: number) {
      const elapsed = now - start;
      const progress = Math.min(elapsed / durationMs, 1);
      // ease-out cubic
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(Math.round(from + (target - from) * eased));
      if (progress < 1) raf.current = requestAnimationFrame(tick);
    }

    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [target, durationMs]);

  return value;
}

// ── SVG Arc ring ──────────────────────────────────────────────────────────────

const RADIUS = 42;
const STROKE = 6;
const CIRC = 2 * Math.PI * RADIUS;
const SIZE = (RADIUS + STROKE) * 2 + 4;

function ArcRing({ value, color }: { value: number; color: string }) {
  const displayed = useCountUp(value);
  const dash = (displayed / 100) * CIRC;

  return (
    <div
      className="relative flex items-center justify-center"
      style={{ width: SIZE, height: SIZE }}
    >
      <svg
        width={SIZE}
        height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="absolute inset-0"
        style={{ transform: 'rotate(-90deg)' }}
      >
        {/* Track */}
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          stroke="rgba(255,255,255,0.06)"
          strokeWidth={STROKE}
        />
        {/* Filled arc */}
        <motion.circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          stroke={color}
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={CIRC}
          initial={{ strokeDashoffset: CIRC }}
          animate={{ strokeDashoffset: CIRC - dash }}
          transition={{ duration: 0.9, ease: [0.16, 1, 0.3, 1] }}
          style={{ filter: `drop-shadow(0 0 6px ${color}88)` }}
        />
      </svg>
      {/* Number */}
      <div className="relative flex flex-col items-center leading-none select-none">
        <span className="text-3xl font-black tabular-nums" style={{ color }}>
          {displayed}
        </span>
        <span
          className="text-[9px] font-bold uppercase tracking-widest mt-0.5"
          style={{ color, opacity: 0.65 }}
        >
          {scoreLabel(value)}
        </span>
      </div>
    </div>
  );
}

// ── Layer bar cell ────────────────────────────────────────────────────────────

function LayerCell({
  label,
  value: rawValue,
  delay,
}: {
  label: string;
  value: number | null;
  delay: number;
}) {
  const measured = typeof rawValue === 'number' && Number.isFinite(rawValue);
  const value = measured ? (rawValue as number) : 0;
  const displayed = useCountUp(value, 800);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay }}
      className="flex flex-col gap-1.5 p-3 rounded-xl bg-white/[0.03] border border-white/8"
    >
      <div className="flex items-end justify-between">
        <span
          className={`text-xl font-black tabular-nums leading-none ${
            measured ? scoreTailwind(value) : 'text-white/40'
          }`}
          title={measured ? undefined : 'Not measured in this scan'}
        >
          {measured ? displayed : '—'}
        </span>
        <span className="text-[9px] font-semibold uppercase tracking-widest text-white/30 pb-0.5">
          {label}
        </span>
      </div>
      {/* Progress bar */}
      <div className="relative w-full h-1 rounded-full bg-white/8 overflow-hidden">
        <motion.div
          className={`h-full rounded-full bg-gradient-to-r ${layerBarColor(value)}`}
          initial={{ width: '0%' }}
          animate={{ width: `${value}%` }}
          transition={{ duration: 0.8, delay: delay + 0.1, ease: [0.16, 1, 0.3, 1] }}
        />
      </div>
    </motion.div>
  );
}

// ── Public component ──────────────────────────────────────────────────────────

export function ScorePanel({ overall, scores }: Props) {
  const color = scoreColor(overall);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.3 }}
      className="flex items-center gap-5 mb-6"
    >
      {/* Arc ring — overall */}
      <div className="shrink-0">
        <ArcRing value={overall} color={color} />
      </div>

      {/* Layer cells */}
      <div className="grid grid-cols-3 gap-2 flex-1">
        <LayerCell label="Crawl" value={scores.crawl} delay={0.12} />
        <LayerCell label="Semantic" value={scores.semantic} delay={0.2} />
        <LayerCell label="Authority" value={scores.authority} delay={0.28} />
      </div>
    </motion.div>
  );
}
