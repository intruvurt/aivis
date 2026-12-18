/**
 * Shows how much of the score was actually checked. A 90 at 60% coverage is not
 * the same as a fully checked 90, so the coverage sits beside the score.
 */
export interface ScoringCoverageInput {
  coverage_pct: number;
  evaluated_weight: number;
  applicable_weight: number;
  /** Display labels of in-scope dimensions where no checks ran. */
  unverified_dimensions?: string[];
  /** Families the audit declared out of scope. Their weight is not counted. */
  not_applicable_families?: string[];
}

export interface CoverageSummary {
  complete: boolean;
  headline: string;
  detail: string;
}

export function summarizeScoringCoverage(c: ScoringCoverageInput): CoverageSummary {
  const pct = Number.isFinite(c.coverage_pct) ? Math.max(0, Math.min(100, Math.round(c.coverage_pct))) : 0;
  const unverified = (c.unverified_dimensions ?? []).filter(Boolean);
  const complete = pct >= 100 && unverified.length === 0;
  const headline = `Checks cover ${pct}% of the score`;
  const detail = complete
    ? 'Every in-scope dimension was checked.'
    : unverified.length > 0
      ? `Not checked, so not counted as passed: ${unverified.join(', ')}.`
      : 'Some checks did not run. The score reflects only the checks that ran.';
  return { complete, headline, detail };
}

export default function ScoringCoverageNote({ coverage }: { coverage: ScoringCoverageInput | null | undefined }) {
  if (!coverage) return null;
  const summary = summarizeScoringCoverage(coverage);
  return (
    <div className="mt-3 text-sm" data-testid="scoring-coverage">
      <p className={summary.complete ? 'text-emerald-200/90' : 'text-amber-200/90'}>
        <span className="font-semibold">{summary.headline}.</span>{' '}
        <span className="text-white/70">{summary.detail}</span>
      </p>
    </div>
  );
}
