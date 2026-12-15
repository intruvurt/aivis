import React from 'react';
import type { AnalysisResponse } from '@aivis/shared-types';
import ProvenanceBadge from './ui/ProvenanceBadge.js';
import type { EvidenceRecord } from './EvidenceProof.js';

/** The H1s as scraped: raw HTML (scored) and after JavaScript, with the collector's notes. */
export function ScrapedHeadingsPanel({ records }: { records?: EvidenceRecord[] }) {
  const rec = records?.find((r) => r.key === 'headings');
  if (!rec) return null;
  const v = (rec.value || {}) as Record<string, unknown>;
  const h1 = Array.isArray(v.h1) ? (v.h1 as string[]) : [];
  const rendered = Array.isArray(v.h1_rendered) ? (v.h1_rendered as string[]) : null;
  const source =
    v.h1_source === 'raw_html'
      ? 'raw HTML (what most AI crawlers read)'
      : 'the selected page capture';
  return (
    <div className="rounded-3xl border border-white/10 bg-white/[0.015] px-4 sm:px-8 py-6">
      <div className="flex items-center gap-2 mb-2">
        <h2 className="text-base font-semibold text-white">H1 headings as scraped</h2>
        <ProvenanceBadge source="observed" />
      </div>
      <p className="text-xs text-white/45 mb-3">Scored from {source}.</p>
      <ul className="space-y-1">
        {h1.length === 0 && <li className="text-sm text-red-300">No H1 found.</li>}
        {h1.map((h, i) => (
          <li key={i} className="text-sm font-mono text-white/85">
            H1 {i + 1}: “{h}”
          </li>
        ))}
      </ul>
      {rendered && (
        <div className="mt-3">
          <p className="text-xs text-white/45">After JavaScript runs:</p>
          <ul className="mt-1 space-y-1">
            {rendered.map((h, i) => (
              <li key={i} className="text-sm font-mono text-white/65">
                H1 {i + 1}: “{h}”
              </li>
            ))}
          </ul>
        </div>
      )}
      {rec.notes.map((n, i) => (
        <p key={i} className="mt-2 text-xs text-amber-200/75 leading-relaxed">
          {n}
        </p>
      ))}
      <p className="mt-2 text-[10px] font-mono text-white/25">{rec.evidence_id}</p>
    </div>
  );
}

/** Live multi-model answer probe: real model answers judged for brand mentions. */
export function LiveProbePanel({
  measurement,
  status,
}: {
  measurement?: AnalysisResponse['citation_measurement'];
  status?: AnalysisResponse['citation_measurement_status'];
}) {
  if (!measurement) {
    if (status === 'running') {
      return (
        <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/5 p-4 text-sm text-cyan-100/80">
          Live AI answer check is running. This report updates by itself when it finishes.
        </div>
      );
    }
    if (status === 'unavailable' || status === 'failed') {
      return (
        <div className="rounded-xl border border-amber-400/20 bg-amber-500/5 p-4 text-sm text-amber-200/80">
          The live AI answer check {status === 'failed' ? 'failed' : 'returned no judged answers'}{' '}
          for this audit. No model citation result is claimed.
        </div>
      );
    }
    return null;
  }
  const models = Object.entries(measurement.per_model_mention_rate_pct || {});
  return (
    <div className="rounded-xl border border-cyan-400/20 bg-cyan-500/5 p-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs uppercase tracking-wide text-cyan-200/80">Live AI answer check</p>
          <p className="mt-1 text-sm text-white/70">
            Real answers from {measurement.models_responded ?? '?'} of{' '}
            {measurement.models_attempted ?? '?'} models, checked for the brand.
            {measurement.reused ? ' Reused from a probe of this URL in the last 24 hours.' : ''}
          </p>
        </div>
        <span className="shrink-0 text-sm font-semibold text-cyan-200">
          {measurement.mention_rate_pct}% mention rate
        </span>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 text-xs">
        <Stat label="Queries tested" value={measurement.queries_tested} />
        <Stat label="Answers judged" value={measurement.answers_judged} />
        <Stat label="Answers naming brand" value={measurement.answers_mentioning} />
        <Stat
          label="Citation rate"
          value={
            measurement.citation_rate_pct == null ? 'n/a' : `${measurement.citation_rate_pct}%`
          }
        />
      </div>
      {models.length > 0 && (
        <ul className="space-y-1 text-xs text-white/70">
          {models.map(([model, pct]) => (
            <li key={model} className="flex justify-between gap-2 font-mono">
              <span className="truncate">{model}</span>
              <span>{pct}%</span>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[10px] font-mono text-white/30">
        {measurement.basis} · test {measurement.citation_test_id} · {measurement.measured_at}
      </p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-white/10 bg-white/5 px-3 py-2">
      <p className="text-white/45">{label}</p>
      <p className="mt-0.5 text-sm font-semibold text-white">{value}</p>
    </div>
  );
}
