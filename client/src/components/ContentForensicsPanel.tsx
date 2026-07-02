import React, { useState } from 'react';
import type { ContentForensicsReport, ForensicRecord, ForensicVerdict } from '@aivis/shared-types';

/**
 * ContentForensicsPanel — surfaces the deterministic deep-read of the page's
 * actual copy: what it says, how it reads, whether it delivers what its own
 * meta description promises, and where it repeats itself unnaturally.
 *
 * Every record is replayable: it shows the measured values, the fixed
 * threshold it was judged against, manual replay steps, and the SHA-256 of
 * the exact text slice analyzed. Additive panel — renders nothing when the
 * report is absent, so older audits are unaffected.
 */

const VERDICT_STYLES: Record<ForensicVerdict, { chip: string; label: string; dot: string }> = {
  clear: {
    chip: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/20',
    label: 'Clear',
    dot: 'bg-emerald-400',
  },
  caution: {
    chip: 'bg-amber-500/15 text-amber-300 border border-amber-500/25',
    label: 'Caution',
    dot: 'bg-amber-400',
  },
  flag: {
    chip: 'bg-red-500/15 text-red-300 border border-red-500/20',
    label: 'Flagged',
    dot: 'bg-red-400',
  },
};

function shortHash(hash: string): string {
  return hash ? `${hash.slice(0, 10)}…${hash.slice(-6)}` : '';
}

function MeasuredGrid({ measured }: { measured: ForensicRecord['measured'] }) {
  const entries = Object.entries(measured);
  if (entries.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-x-4 gap-y-1 mb-2">
      {entries.map(([key, value]) => (
        <span key={key} className="text-[10px] font-mono text-white/45">
          <span className="text-white/30">{key.replace(/_/g, ' ')}:</span>{' '}
          <span className="text-white/70">{String(value)}</span>
        </span>
      ))}
    </div>
  );
}

function RecordCard({ record }: { record: ForensicRecord }) {
  const [open, setOpen] = useState(false);
  const v = VERDICT_STYLES[record.verdict] ?? VERDICT_STYLES.caution;

  return (
    <div className="rounded-lg border border-white/10 bg-white/[0.02] p-3">
      <div className="flex items-start justify-between gap-2 mb-1.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${v.dot}`} aria-hidden="true" />
          <p className="text-sm font-semibold text-white/85 truncate">{record.name}</p>
          <span className="text-[10px] font-mono text-white/35 shrink-0">{record.id}</span>
        </div>
        <span className={`text-[10px] font-bold px-2 py-0.5 rounded whitespace-nowrap ${v.chip}`}>
          {v.label}
        </span>
      </div>

      <MeasuredGrid measured={record.measured} />

      <p className="text-xs text-white/65 leading-relaxed">{record.explanation}</p>

      {record.excerpts && record.excerpts.length > 0 && (
        <div className="mt-2 space-y-1">
          {record.excerpts.map((excerpt, i) => (
            <blockquote
              key={i}
              className="text-[11px] italic border-l-2 border-white/10 pl-2.5 text-white/50"
            >
              {excerpt}
            </blockquote>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="mt-2 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/40 hover:text-white/70 transition-colors"
        aria-expanded={open ? 'true' : 'false'}
      >
        {open ? '− Hide replay' : '+ Replay this record'}
      </button>

      {open && (
        <div className="mt-2 rounded-md border border-white/8 bg-black/20 p-2.5 space-y-1.5">
          <p className="text-[11px] text-white/55 leading-relaxed">
            <span className="font-semibold text-white/70">Rule:</span> {record.threshold}
          </p>
          <p className="text-[11px] text-white/55 leading-relaxed">
            <span className="font-semibold text-white/70">Replay:</span> {record.replay}
          </p>
          <p className="text-[10px] font-mono text-white/35 break-all">
            input sha256: {record.input_sha256}
          </p>
        </div>
      )}
    </div>
  );
}

export default function ContentForensicsPanel({ report }: { report: ContentForensicsReport }) {
  if (!report?.records?.length) return null;

  return (
    <div className="max-w-full rounded-xl border border-white/15 bg-white/[0.02] px-4 py-3.5 shadow-[0_12px_24px_rgba(0,0,0,0.15)]">
      <div className="flex items-center justify-between gap-3 mb-1">
        <div>
          <p className="text-[10px] uppercase tracking-[0.18em] text-white/45 mb-1">
            Proof: Content Forensics
          </p>
          <p className="text-sm font-semibold text-white/85">Deep Read of the Actual Page Copy</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {report.summary.clear > 0 && (
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded ${VERDICT_STYLES.clear.chip}`}
            >
              {report.summary.clear} clear
            </span>
          )}
          {report.summary.caution > 0 && (
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded ${VERDICT_STYLES.caution.chip}`}
            >
              {report.summary.caution} caution
            </span>
          )}
          {report.summary.flag > 0 && (
            <span
              className={`text-[10px] font-bold px-2 py-0.5 rounded ${VERDICT_STYLES.flag.chip}`}
            >
              {report.summary.flag} flagged
            </span>
          )}
        </div>
      </div>

      <p className="text-xs text-white/60 mb-3">
        Six replayable reads of what this page actually says — depth, readability, whether the copy
        delivers its own meta-description promise, repeated lines, term stuffing, and naming
        consistency. Each record carries its thresholds, measurements, and the hash of the exact
        text analyzed, so any finding can be independently reproduced.
      </p>

      <div className="space-y-2">
        {report.records.map((record) => (
          <RecordCard key={record.id} record={record} />
        ))}
      </div>

      <p className="mt-3 text-[10px] font-mono text-white/30 break-all">
        body sha256: {shortHash(report.body_sha256)} · {report.version}
      </p>
    </div>
  );
}
