import React from 'react';
import type { AnalysisResponse } from '@aivis/shared-types';

export type EvidenceRecord = NonNullable<AnalysisResponse['evidence_records']>[number];

const STATUS_STYLE: Record<string, string> = {
  present: 'text-emerald-300 border-emerald-400/30',
  partial: 'text-amber-300 border-amber-400/30',
  absent: 'text-red-300 border-red-400/30',
  error: 'text-amber-300 border-amber-400/30',
};

/** Render a collected value as readable lines: lists as quoted items, objects as key: value. */
export function formatEvidenceValue(value: unknown): string[] {
  if (value === null || value === undefined) return ['Not found on the page'];
  if (typeof value === 'string') return [value];
  if (typeof value === 'number' || typeof value === 'boolean') return [String(value)];
  if (Array.isArray(value)) {
    if (value.length === 0) return ['(none)'];
    return value.map((v) => (typeof v === 'string' ? `“${v}”` : JSON.stringify(v)));
  }
  return Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== null && v !== undefined)
    .map(([k, v]) => {
      const shown = Array.isArray(v)
        ? v.length === 0
          ? '(none)'
          : v.map((x) => (typeof x === 'string' ? `“${x}”` : JSON.stringify(x))).join(', ')
        : typeof v === 'object'
          ? JSON.stringify(v)
          : String(v);
      return `${k.replace(/_/g, ' ')}: ${shown}`;
    });
}

/**
 * The proof behind a finding: for each evidence ID, what was collected from
 * the site, its status and the collector's notes. IDs with no stored record
 * are listed as such rather than hidden.
 */
export default function EvidenceProof({
  ids,
  records,
}: {
  ids: string[];
  records?: EvidenceRecord[] | null;
}) {
  if (!ids.length) return null;
  const byId = new Map((records || []).map((r) => [r.evidence_id, r]));
  return (
    <div className="space-y-2">
      {ids.map((id) => {
        const rec = byId.get(id);
        if (!rec) {
          return (
            <div key={id} className="text-[11px] font-mono text-white/40">
              {id}: details not stored for this audit
            </div>
          );
        }
        return (
          <div key={id} className="rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-white/80">{rec.label}</span>
              <span
                className={`text-[10px] uppercase tracking-wide border rounded px-1.5 py-0.5 ${STATUS_STYLE[rec.status] || 'text-white/50 border-white/20'}`}
              >
                {rec.status}
              </span>
            </div>
            <ul className="mt-1 space-y-0.5">
              {formatEvidenceValue(rec.value).map((line, i) => (
                <li key={i} className="text-[11px] font-mono text-white/65 break-words">
                  {line}
                </li>
              ))}
            </ul>
            {rec.notes.map((n, i) => (
              <p key={i} className="mt-1 text-[11px] text-amber-200/70 leading-relaxed">
                {n}
              </p>
            ))}
            <p className="mt-1 text-[10px] font-mono text-white/25">
              {rec.evidence_id}
              {rec.source ? ` · ${rec.source}` : ''}
            </p>
          </div>
        );
      })}
    </div>
  );
}
