import React, { useState } from 'react';
import { ChevronDown, ExternalLink, AlertTriangle, CheckCircle2, Info } from 'lucide-react';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface MetricEvidence {
  /** BRAG ledger evidence ID, e.g. "ev-a1b2c3d" */
  id: string;
  label: string;
  /** Link to /app/citations?ev=<id> or similar */
  href?: string;
  passed: boolean;
}

export interface MetricFix {
  priority: 'critical' | 'high' | 'medium' | 'low';
  action: string;
  owner?: 'content' | 'schema' | 'technical';
}

export interface ScoringCategory {
  name: string;
  /** 0-100 */
  score: number;
  /** Nominal weight in the overall CITE LEDGER formula */
  weight: number;
  grade?: string;
  /** True when this category hard-caps the overall score */
  isHardBlocker?: boolean;
  description?: string;
  evidence?: MetricEvidence[];
  fixes?: MetricFix[];
}

export interface MetricsBreakdownProps {
  categories: ScoringCategory[];
  /** When true the full accordion body renders open by default */
  defaultOpen?: boolean;
  /** Show prioritized fix suggestions */
  showFixes?: boolean;
  /** Show evidence ID links */
  showEvidence?: boolean;
  /** Renders a BRAG ledger link prefix */
  bragBasePath?: string;
  className?: string;
}

// ─── Constants ───────────────────────────────────────────────────────────────

export const SCORING_FAMILY_WEIGHTS: Record<string, number> = {
  'Schema & Structured Data':    18,
  'Entity & Headings':           14,
  'Authority / E-E-A-T':         12,
  'Content Depth & Readability': 12,
  'Technical Trust':             11,
  'AI Interpretability':         10,
  'Prompt Fit':                   9,
  'Citation Signals':             8,
  'Meta & Open Graph':            4,
  'External Authority':           2,
};

// ─── Helpers ─────────────────────────────────────────────────────────────────

function scoreColor(score: number, blocker?: boolean) {
  if (blocker || score < 40) return { bar: 'bg-red-500/75',     text: 'text-red-400',     ring: 'border-red-500/20 bg-red-500/5' };
  if (score < 65)            return { bar: 'bg-orange-400/75',  text: 'text-orange-400',  ring: 'border-orange-500/20 bg-orange-500/5' };
  if (score < 80)            return { bar: 'bg-amber-400/75',   text: 'text-amber-400',   ring: 'border-amber-500/20 bg-amber-500/5' };
  return                            { bar: 'bg-emerald-500/75', text: 'text-emerald-400', ring: 'border-emerald-500/20 bg-emerald-500/5' };
}

function priorityColor(p: MetricFix['priority']) {
  return p === 'critical' ? 'text-red-400 bg-red-500/10 border-red-500/25'
    : p === 'high'        ? 'text-orange-400 bg-orange-500/10 border-orange-500/25'
    : p === 'medium'      ? 'text-amber-400 bg-amber-500/10 border-amber-500/25'
    :                       'text-slate-400 bg-slate-500/10 border-slate-500/25';
}

function ownerLabel(o?: string) {
  return o === 'schema' ? 'Schema' : o === 'technical' ? 'Tech' : 'Content';
}

// ─── Sub-components ──────────────────────────────────────────────────────────

function ProgressBar({ score, blocker }: { score: number; blocker?: boolean }) {
  const c = scoreColor(score, blocker);
  return (
    <div className="h-1.5 w-full rounded-full bg-white/6 overflow-hidden">
      <div
        className={`h-full rounded-full transition-all duration-700 ease-out ${c.bar}`}
        style={{ width: `${Math.max(0, Math.min(100, score))}%` }}
      />
    </div>
  );
}

function EvidenceTag({
  ev,
  bragBasePath,
}: {
  ev: MetricEvidence;
  bragBasePath?: string;
}) {
  const href = ev.href ?? (bragBasePath ? `${bragBasePath}?ev=${ev.id}` : undefined);
  const classes = ev.passed
    ? 'border-emerald-500/25 bg-emerald-500/8 text-emerald-300'
    : 'border-rose-500/25 bg-rose-500/8 text-rose-300';

  const content = (
    <>
      <span className="font-mono text-[9px] opacity-60 mr-1">{ev.id}</span>
      {ev.label}
      {href && <ExternalLink className="w-2.5 h-2.5 ml-1 opacity-50 shrink-0" />}
    </>
  );

  return href ? (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none transition hover:opacity-80 ${classes}`}
    >
      {content}
    </a>
  ) : (
    <span className={`inline-flex items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none ${classes}`}>
      {content}
    </span>
  );
}

function FixRow({ fix }: { fix: MetricFix }) {
  return (
    <li className="flex items-start gap-2 text-[12px] leading-snug text-white/80">
      <span className={`mt-0.5 shrink-0 inline-flex items-center rounded border px-1 py-px text-[8px] font-bold uppercase tracking-widest ${priorityColor(fix.priority)}`}>
        {fix.priority}
      </span>
      <span className="flex-1">{fix.action}</span>
      {fix.owner && (
        <span className="shrink-0 text-[9px] uppercase tracking-wider text-white/25 font-semibold mt-0.5">
          {ownerLabel(fix.owner)}
        </span>
      )}
    </li>
  );
}

// ─── Main accordion row ───────────────────────────────────────────────────────

function CategoryRow({
  cat,
  defaultOpen,
  showFixes,
  showEvidence,
  bragBasePath,
}: {
  cat: ScoringCategory;
  defaultOpen: boolean;
  showFixes: boolean;
  showEvidence: boolean;
  bragBasePath?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const c = scoreColor(cat.score, cat.isHardBlocker);
  const hasBody = (showFixes && cat.fixes?.length) || (showEvidence && cat.evidence?.length) || cat.description;

  return (
    <div className={`rounded-xl border transition-colors ${open && hasBody ? c.ring : 'border-white/6 bg-transparent'}`}>
      <button
        type="button"
        onClick={() => hasBody && setOpen((o) => !o)}
        aria-expanded={open}
        className={`w-full flex items-center gap-3 px-3 py-2.5 text-left ${hasBody ? 'cursor-pointer' : 'cursor-default'}`}
      >
        {/* Blocker dot */}
        {cat.isHardBlocker && (
          <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" aria-label="Hard blocker" />
        )}

        {/* Name + weight */}
        <span className="flex-1 min-w-0 text-sm text-white/80 leading-tight">
          {cat.name}
          <span className="ml-1.5 text-[10px] text-white/30 font-medium">{cat.weight}%</span>
        </span>

        {/* Score + grade */}
        <span className={`shrink-0 text-sm font-bold tabular-nums ${c.text}`}>
          {cat.grade ?? cat.score}
        </span>
        <span className={`shrink-0 text-[10px] text-white/30 font-medium w-7 text-right`}>
          /100
        </span>

        {/* Chevron */}
        {hasBody && (
          <ChevronDown
            className={`w-3.5 h-3.5 text-white/30 shrink-0 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
          />
        )}
      </button>

      {/* Progress bar always visible */}
      <div className="px-3 pb-2.5 -mt-1.5">
        <ProgressBar score={cat.score} blocker={cat.isHardBlocker} />
        <div className="flex justify-between mt-0.5">
          <span className="text-[9px] text-white/20">0</span>
          <span className={`text-[9px] font-semibold ${c.text}`}>{cat.score}%</span>
          <span className="text-[9px] text-white/20">100</span>
        </div>
      </div>

      {/* Accordion body */}
      {open && hasBody && (
        <div className="px-3 pb-3 space-y-3 border-t border-white/5 pt-3">
          {cat.description && (
            <p className="text-[12px] text-white/55 leading-relaxed flex gap-1.5">
              <Info className="w-3 h-3 shrink-0 mt-0.5 text-white/25" />
              {cat.description}
            </p>
          )}

          {showEvidence && cat.evidence && cat.evidence.length > 0 && (
            <div>
              <p className="text-[9px] uppercase tracking-widest text-white/30 font-bold mb-1.5">
                Evidence
              </p>
              <div className="flex flex-wrap gap-1.5">
                {cat.evidence.map((ev) => (
                  <EvidenceTag key={ev.id} ev={ev} bragBasePath={bragBasePath} />
                ))}
              </div>
            </div>
          )}

          {showFixes && cat.fixes && cat.fixes.length > 0 && (
            <div>
              <p className="text-[9px] uppercase tracking-widest text-white/30 font-bold mb-1.5">
                Fix suggestions
              </p>
              <ul className="space-y-1.5">
                {cat.fixes.map((f, i) => (
                  <FixRow key={i} fix={f} />
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ─── MetricsBreakdown ────────────────────────────────────────────────────────

export default function MetricsBreakdown({
  categories,
  defaultOpen = false,
  showFixes = true,
  showEvidence = true,
  bragBasePath = '/app/citations',
  className = '',
}: MetricsBreakdownProps) {
  if (!categories.length) {
    return (
      <div className={`rounded-xl border border-dashed border-white/10 py-10 text-center ${className}`}>
        <p className="text-sm text-white/40">No scoring data available yet. Run an audit to see category breakdown.</p>
      </div>
    );
  }

  // Blockers first, then worst score first
  const sorted = [...categories].sort((a, b) => {
    if (a.isHardBlocker && !b.isHardBlocker) return -1;
    if (!a.isHardBlocker && b.isHardBlocker) return 1;
    return a.score - b.score;
  });

  const blockerCount = sorted.filter((c) => c.isHardBlocker).length;
  const passingCount = sorted.filter((c) => c.score >= 80).length;

  // Potential lift: top-3 gaps to 80
  const liftPts = sorted
    .filter((c) => c.score < 80)
    .slice(0, 3)
    .reduce((sum, c) => {
      const w = (c.weight ?? SCORING_FAMILY_WEIGHTS[c.name] ?? 5) / 100;
      return sum + Math.round((80 - c.score) * w);
    }, 0);

  return (
    <div className={`space-y-2 ${className}`}>
      {/* Summary strip */}
      <div className="flex flex-wrap items-center gap-3 mb-3 text-xs">
        {blockerCount > 0 && (
          <span className="inline-flex items-center gap-1 text-red-400 font-semibold">
            <AlertTriangle className="w-3 h-3" />
            {blockerCount} hard blocker{blockerCount > 1 ? 's' : ''}
          </span>
        )}
        <span className="text-white/40">
          <span className="text-emerald-400 font-semibold">{passingCount}</span>
          /{sorted.length} passing
        </span>
        {liftPts > 0 && (
          <span className="ml-auto text-emerald-400 font-semibold">
            Fix top gaps → +~{liftPts}pts
          </span>
        )}
      </div>

      {sorted.map((cat) => (
        <CategoryRow
          key={cat.name}
          cat={cat}
          defaultOpen={defaultOpen}
          showFixes={showFixes}
          showEvidence={showEvidence}
          bragBasePath={bragBasePath}
        />
      ))}
    </div>
  );
}

// ─── Skeleton ────────────────────────────────────────────────────────────────

export function MetricsBreakdownSkeleton({ rows = 10 }: { rows?: number }) {
  return (
    <div className="space-y-2 animate-pulse">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="rounded-xl border border-white/6 px-3 py-3">
          <div className="flex items-center gap-3 mb-2">
            <div className="h-3 flex-1 rounded bg-white/6" />
            <div className="h-3 w-8 rounded bg-white/6" />
          </div>
          <div className="h-1.5 rounded-full bg-white/6">
            <div className="h-full rounded-full bg-white/10" style={{ width: `${35 + i * 6}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

// ─── Adapter: convert raw AnalysisResponse data to ScoringCategory[] ─────────

export function adaptAnalysisToCategories(result: any): ScoringCategory[] {
  // Prefer explicit category_grades from API
  if (Array.isArray(result?.category_grades) && result.category_grades.length > 0) {
    return result.category_grades.map((g: any): ScoringCategory => ({
      name:          g.category ?? g.name ?? 'Unknown',
      score:         typeof g.score === 'number' ? Math.round(g.score) : 0,
      weight:        g.weight ?? SCORING_FAMILY_WEIGHTS[g.category ?? g.name ?? ''] ?? 5,
      grade:         g.grade,
      isHardBlocker: Boolean(g.is_blocker ?? g.blocker),
      description:   g.description,
      evidence: Array.isArray(g.evidence)
        ? g.evidence.map((e: any): MetricEvidence => ({
            id:     e.id ?? `ev-${Math.random().toString(36).slice(2, 9)}`,
            label:  e.label ?? e.description ?? 'Evidence',
            href:   e.href,
            passed: Boolean(e.passed ?? e.present),
          }))
        : undefined,
      fixes: Array.isArray(g.fixes)
        ? g.fixes.map((f: any): MetricFix => ({
            priority: f.priority ?? 'medium',
            action:   f.action ?? f.description ?? '',
            owner:    f.owner,
          }))
        : undefined,
    }));
  }

  // Fall back to strict_rubric.dimensions (legacy)
  const dims = result?.strict_rubric?.dimensions;
  if (Array.isArray(dims) && dims.length > 0) {
    return dims.map((d: any): ScoringCategory => ({
      name:          d.name ?? d.dimension ?? 'Unknown',
      score:         typeof d.score === 'number' ? Math.round(d.score) : 0,
      weight:        d.weight ?? SCORING_FAMILY_WEIGHTS[d.name ?? ''] ?? 5,
      grade:         d.grade,
      isHardBlocker: Boolean(d.is_hard_blocker ?? d.blocker),
      description:   d.description,
    }));
  }

  return [];
}
