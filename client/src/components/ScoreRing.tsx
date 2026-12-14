import React, { useEffect, useRef, useState } from 'react';

interface ScoreRingProps {
  score: number; // 0-100
  size?: number; // SVG diameter in px, default 120
  strokeWidth?: number;
  label?: string; // line below score, e.g. "Citation Ready"
  sublabel?: string; // second line, e.g. score_source
  animate?: boolean;
  className?: string;
}

function scoreColor(score: number): { stroke: string; text: string; glow: string } {
  if (score >= 80) return { stroke: '#10b981', text: 'text-emerald-400', glow: '#10b98133' };
  if (score >= 65) return { stroke: '#f4b860', text: 'text-amber-400', glow: '#f4b86033' };
  if (score >= 40) return { stroke: '#f97316', text: 'text-orange-400', glow: '#f9731633' };
  return { stroke: '#ef4444', text: 'text-red-400', glow: '#ef444433' };
}

function scoreLabel(score: number): string {
  if (score >= 80) return 'Citation ready';
  if (score >= 65) return 'Improving';
  if (score >= 40) return 'Needs work';
  return 'Critical gaps';
}

export default function ScoreRing({
  score,
  size = 120,
  strokeWidth = 9,
  label,
  sublabel,
  animate = true,
  className = '',
}: ScoreRingProps) {
  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
  const [displayed, setDisplayed] = useState(animate ? 0 : clampedScore);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    if (!animate) {
      setDisplayed(clampedScore);
      return;
    }
    const duration = 900;
    const start = performance.now();
    const from = 0;
    const to = clampedScore;
    const tick = (now: number) => {
      const t = Math.min((now - start) / duration, 1);
      const ease = 1 - Math.pow(1 - t, 3);
      setDisplayed(Math.round(from + (to - from) * ease));
      if (t < 1) frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current) cancelAnimationFrame(frameRef.current);
    };
  }, [clampedScore, animate]);

  const r = (size - strokeWidth) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circumference = 2 * Math.PI * r;
  const progress = (displayed / 100) * circumference;
  const colors = scoreColor(clampedScore);

  return (
    <div className={`flex flex-col items-center ${className}`}>
      <div className="relative" style={{ width: size, height: size }}>
        {/* Glow */}
        <div
          className="absolute inset-0 rounded-full blur-xl opacity-40 pointer-events-none"
          style={{ background: colors.glow }}
        />

        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="block -rotate-90"
        >
          {/* Track */}
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke="rgba(255,255,255,0.06)"
            strokeWidth={strokeWidth}
          />
          {/* Progress arc */}
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke={colors.stroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={circumference - progress}
            style={{ transition: 'none' }}
          />
        </svg>

        {/* Center number */}
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span
            className={`font-bold leading-none tabular-nums ${colors.text}`}
            style={{ fontSize: size * 0.27 }}
          >
            {displayed}
          </span>
          <span className="text-white/35 font-medium mt-0.5" style={{ fontSize: size * 0.1 }}>
            /100
          </span>
        </div>
      </div>

      {/* Labels */}
      <p className={`mt-2 text-sm font-semibold ${colors.text}`}>
        {label ?? scoreLabel(clampedScore)}
      </p>
      {sublabel && (
        <p className="mt-0.5 text-xs text-white/35 text-center max-w-[140px]">{sublabel}</p>
      )}
    </div>
  );
}

/** Skeleton shown while data is loading */
export function ScoreRingSkeleton({ size = 120 }: { size?: number }) {
  return (
    <div className="flex flex-col items-center animate-pulse">
      <div className="rounded-full bg-white/5" style={{ width: size, height: size }} />
      <div className="mt-2 h-3 w-24 rounded bg-white/5" />
    </div>
  );
}
