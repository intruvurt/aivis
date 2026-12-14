import React from 'react';
import { AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { resolveSyntheticLabels } from '../utils/syntheticLabels.js';

interface SyntheticResultBannerProps {
  /** Any result payload carrying `provenance`, `score_source` or `fallback`. */
  result: Parameters<typeof resolveSyntheticLabels>[0];
  /** What the user is looking at, e.g. "audit" or "query set". */
  subject?: string;
  className?: string;
}

/**
 * Renders the verbatim SYNTHETIC labels for fallback results. Renders nothing
 * for clean production results, so it is safe to drop on any result surface.
 */
export default function SyntheticResultBanner({
  result,
  subject = 'result',
  className = '',
}: SyntheticResultBannerProps) {
  const info = resolveSyntheticLabels(result);
  if (!info) return null;

  return (
    <div
      role="alert"
      data-testid="synthetic-result-banner"
      className={[
        'rounded-xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-100',
        className,
      ].join(' ')}
    >
      <div className="flex flex-wrap items-center gap-2">
        <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
        {info.labels.map((label) => (
          <span
            key={label}
            className="rounded-md border border-amber-300/50 bg-amber-400/15 px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wide text-amber-200"
          >
            {label}
          </span>
        ))}
      </div>
      <p className="mt-2 text-xs leading-relaxed text-amber-100/80">
        This {subject} was produced without live AI evidence
        {info.reason ? ` (${info.reason})` : ''}. It is excluded from scoring and the ledger. Re-run
        once providers recover. Check{' '}
        <Link to="/status" className="underline">
          system status
        </Link>
        .
      </p>
    </div>
  );
}
