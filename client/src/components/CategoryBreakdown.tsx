import React from 'react';

// Category weights matching AiVIS scoring system
export const CATEGORY_WEIGHTS: Record<string, number> = {
  'Schema & Structured Data':      18,
  'Entity & Headings':             14,
  'Authority / E-E-A-T':           12,
  'Content Depth & Readability':   12,
  'Technical Trust':               11,
  'AI Interpretability':           10,
  'Prompt Fit':                     9,
  'Citation Signals':               8,
  'Meta & Open Graph':              4,
  'External Authority':             2,
};

export interface CategoryGrade {
  category: string;
  score: number;       // 0-100
  weight?: number;     // override from API
  grade?: string;      // A / B+ / C- etc
  gap?: number;        // potential points to gain
  blocker?: boolean;
}

interface CategoryBreakdownProps {
  grades: CategoryGrade[];
  /** Show the potential score lift CTA */
  showLift?: boolean;
  className?: string;
}

function barColor(score: number, blocker?: boolean) {
  if (blocker || score < 40) return 'bg-red-500/70';
  if (score < 65)            return 'bg-orange-400/70';
  if (score < 80)            return 'bg-amber-400/70';
  return                          'bg-emerald-500/70';
}

function textColor(score: number, blocker?: boolean) {
  if (blocker || score < 40) return 'text-red-400';
  if (score < 65)            return 'text-orange-400';
  if (score < 80)            return 'text-amber-400';
  return                          'text-emerald-400';
}

export default function CategoryBreakdown({
  grades,
  showLift = true,
  className = '',
}: CategoryBreakdownProps) {
  if (!grades.length) return null;

  // Sort: blockers first, then by score ascending (worst first)
  const sorted = [...grades].sort((a, b) => {
    if (a.blocker && !b.blocker) return -1;
    if (!a.blocker && b.blocker) return 1;
    return a.score - b.score;
  });

  // Estimate score lift from top-3 gaps
  const topGaps = sorted
    .filter(g => g.score < 80)
    .slice(0, 3)
    .map(g => {
      const weight = (g.weight ?? CATEGORY_WEIGHTS[g.category] ?? 5) / 100;
      return Math.round((80 - g.score) * weight);
    });
  const liftEstimate = topGaps.reduce((s, n) => s + n, 0);

  return (
    <div className={className}>
      <div className="flex items-center justify-between mb-3">
        <p className="text-xs font-semibold uppercase tracking-widest text-white/40">
          Score breakdown
        </p>
        {showLift && liftEstimate > 0 && (
          <span className="text-xs font-semibold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
            Fix top gaps → +~{liftEstimate}pts
          </span>
        )}
      </div>

      <div className="space-y-2.5">
        {sorted.map((g) => {
          const weight = g.weight ?? CATEGORY_WEIGHTS[g.category] ?? 5;
          return (
            <div key={g.category}>
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-white/65 flex items-center gap-1.5">
                  {g.blocker && (
                    <span className="inline-block w-1.5 h-1.5 rounded-full bg-red-500 shrink-0" title="Hard blocker" />
                  )}
                  {g.category}
                  <span className="text-white/25">{weight}%</span>
                </span>
                <span className={`text-xs font-bold tabular-nums ${textColor(g.score, g.blocker)}`}>
                  {g.grade ?? g.score}
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-white/6 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all duration-700 ease-out ${barColor(g.score, g.blocker)}`}
                  style={{ width: `${g.score}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** Skeleton */
export function CategoryBreakdownSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="space-y-2.5 animate-pulse">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i}>
          <div className="flex justify-between mb-1">
            <div className="h-3 w-36 rounded bg-white/6" />
            <div className="h-3 w-6 rounded bg-white/6" />
          </div>
          <div className="h-1.5 rounded-full bg-white/6">
            <div className="h-full rounded-full bg-white/8" style={{ width: `${40 + i * 10}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Derive CategoryGrade[] from the AnalysisResponse fields available.
 * Handles both `category_grades` (new) and `strict_rubric` (legacy).
 */
export function deriveCategoryGrades(result: any): CategoryGrade[] {
  // Prefer explicit category_grades array
  if (Array.isArray(result?.category_grades) && result.category_grades.length > 0) {
    return result.category_grades.map((g: any) => ({
      category: g.category ?? g.name ?? 'Unknown',
      score: typeof g.score === 'number' ? Math.round(g.score) : 0,
      weight: g.weight,
      grade: g.grade,
      blocker: Boolean(g.is_blocker ?? g.blocker),
      gap: g.gap,
    }));
  }

  // Fall back to strict_rubric dimensions
  const rubric = result?.strict_rubric;
  if (rubric?.dimensions && Array.isArray(rubric.dimensions)) {
    return rubric.dimensions.map((d: any) => ({
      category: d.name ?? d.dimension ?? 'Unknown',
      score: typeof d.score === 'number' ? Math.round(d.score) : 0,
      weight: d.weight,
      grade: d.grade,
      blocker: Boolean(d.is_hard_blocker ?? d.blocker),
    }));
  }

  return [];
}
