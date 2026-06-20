/**
 * ProvenanceBadge — the single source-of-truth label for where a number came from.
 *
 * Every metric on the platform is backed by exactly one of three data sources,
 * and the badge makes that source visible and explainable to non-technical users:
 *
 *   MEASURED   — a real AI model was asked a real question and we recorded its
 *                answer. Strongest evidence. (emerald)
 *   OBSERVED   — found in live web search results. Real, but it is search
 *                presence, not an AI model's answer. (blue)
 *   STRUCTURAL — computed from the audited page's own code (schema, headings,
 *                meta, robots). Deterministic and reproducible. (slate)
 *   UNMEASURED — no live test has run for this signal yet. (dashed gray)
 *
 * Never present OBSERVED or STRUCTURAL data as AI citation results.
 */

import React, { useState } from 'react';

export type SignalProvenance = 'measured' | 'observed' | 'structural' | 'unmeasured';

const META: Record<
  SignalProvenance,
  { label: string; className: string; explainer: string }
> = {
  measured: {
    label: 'MEASURED',
    className: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
    explainer:
      'A real AI model was asked this query and we recorded its actual answer. This is direct evidence, not an estimate.',
  },
  observed: {
    label: 'OBSERVED',
    className: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
    explainer:
      'Found in live web search results. This shows search presence — it is real data, but it is not an AI model’s answer.',
  },
  structural: {
    label: 'STRUCTURAL',
    className: 'border-slate-400/40 bg-slate-400/10 text-slate-300',
    explainer:
      'Computed from your page’s own code: schema, headings, meta tags, robots rules. Deterministic — the same page always produces the same score.',
  },
  unmeasured: {
    label: 'NOT YET MEASURED',
    className: 'border-dashed border-white/25 bg-white/[0.03] text-white/45',
    explainer:
      'No live AI-model test has run for this signal yet. Numbers shown are readiness estimates, not measured citation results.',
  },
};

interface Props {
  source: SignalProvenance;
  /** Optional suffix, e.g. "partial" for partially-measured engine sets. */
  qualifier?: string;
  /** Compact mode drops the explainer tooltip chrome (still has title attr). */
  compact?: boolean;
}

export default function ProvenanceBadge({ source, qualifier, compact = false }: Props) {
  const [open, setOpen] = useState(false);
  const meta = META[source];

  return (
    <span className="relative inline-flex">
      <span
        title={compact ? meta.explainer : undefined}
        onMouseEnter={() => !compact && setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-bold uppercase tracking-widest cursor-default select-none ${meta.className}`}
      >
        {meta.label}
        {qualifier ? <span className="opacity-70 normal-case">· {qualifier}</span> : null}
      </span>
      {open && !compact && (
        <span className="absolute left-0 top-full z-50 mt-1.5 w-64 rounded-lg border border-white/15 bg-[#101319] px-3 py-2.5 text-[11px] font-normal normal-case tracking-normal leading-relaxed text-white/75 shadow-2xl">
          {meta.explainer}
        </span>
      )}
    </span>
  );
}

/** Maps the audit's ai_platform_basis field to a badge source + qualifier. */
export function platformBasisToProvenance(
  basis: 'measured' | 'partial' | 'estimated' | 'real' | undefined,
): { source: SignalProvenance; qualifier?: string } {
  if (basis === 'measured' || basis === 'real') return { source: 'measured' };
  if (basis === 'partial') return { source: 'measured', qualifier: 'partial' };
  return { source: 'unmeasured' };
}
