import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Copy,
  ExternalLink,
  FileJson,
  Layers3,
  Sparkles,
  Target,
  TriangleAlert,
  Wand2,
} from 'lucide-react';
import type {
  CompetitorComparison as ComparisonType,
  CompetitorFixPayload,
} from '@aivis/shared-types';
import Spinner from './Spinner.js';
import { API_URL } from '../config.js';
import apiFetch from '../utils/api.js';
import { toSafeHref } from '../utils/safeHref.js';

interface CompetitorComparisonProps {
  yourUrl: string;
  token?: string;
  userTier?: string;
}

type CompetitorFixJobResponse = {
  success?: boolean;
  queued?: boolean;
  jobId?: string;
  status?: string;
  source?: 'ai' | 'template';
  fixes?: CompetitorFixPayload | null;
  error?: string;
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

function humanizeJobStatus(status: string | undefined): string {
  switch (status) {
    case 'waiting':
    case 'queued':
      return 'Queued for competitor fix generation...';
    case 'active':
      return 'Generating competitor-matched fixes...';
    case 'delayed':
      return 'Retry scheduled for competitor fix generation...';
    case 'prioritized':
      return 'Prioritized for competitor fix generation...';
    default:
      return 'Processing competitor fix job...';
  }
}

function humanizeGap(value: string): string {
  return value.replace(/_/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase());
}

function joinReadable(items: string[], limit = 3): string {
  const slice = items.slice(0, limit).map((item) => humanizeGap(item));
  if (slice.length <= 1) return slice[0] || 'clear answer structure';
  if (slice.length === 2) return `${slice[0]} and ${slice[1]}`;
  return `${slice[0]}, ${slice[1]}, and ${slice[2]}`;
}

function buildAnswerFormula(
  yourUrl: string,
  topCompetitor: ComparisonType['competitor_insights']['top_competitors'][number] | undefined,
  missingList: string[],
  aiFixSummary: string
): string {
  const domain = (() => {
    try {
      return new URL(yourUrl).hostname.replace(/^www\./i, '').toLowerCase();
    } catch {
      return yourUrl
        .replace(/^https?:\/\//i, '')
        .replace(/\/.*/, '')
        .replace(/^www\./i, '');
    }
  })();

  const competitorText = topCompetitor?.domain
    ? `competitors like ${topCompetitor.domain}`
    : 'competitors';
  const competitorStrength = topCompetitor?.strengths?.[0]
    ? topCompetitor.strengths[0].toLowerCase()
    : 'clear answer blocks';
  const missingText =
    missingList.length > 0
      ? joinReadable(missingList)
      : 'clear definition, FAQ, and schema alignment';

  return `AI cites ${competitorText} when they make the answer easy to extract. ${domain} should add ${missingText} and keep the visible answer formula aligned with ${competitorStrength}. ${aiFixSummary}`;
}

function buildSchemaBlueprint(
  comparison: ComparisonType,
  fixes: CompetitorFixPayload | null
): Record<string, unknown> {
  if (fixes?.schema && typeof fixes.schema === 'object') {
    return fixes.schema;
  }

  const missing = comparison.competitor_insights.gaps.missing;
  const faqNeeded = missing.includes('faq_section') || missing.includes('structured_answers');

  if (faqNeeded) {
    return {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: comparison.competitor_insights.recommended_actions.slice(0, 3).map((action) => ({
        '@type': 'Question',
        name: action,
        acceptedAnswer: {
          '@type': 'Answer',
          text: action,
        },
      })),
    };
  }

  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: `${comparison.your_url} AI citation playbook`,
    description: comparison.competitor_insights.ai_behavior.fix,
    about: {
      '@type': 'WebPage',
      url: comparison.your_url,
    },
  };
}

export default function CompetitorComparison({ yourUrl, token }: CompetitorComparisonProps) {
  const [comparison, setComparison] = useState<ComparisonType | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fixes, setFixes] = useState<CompetitorFixPayload | null>(null);
  const [fixesLoading, setFixesLoading] = useState(false);
  const [fixesError, setFixesError] = useState<string | null>(null);
  const [fixesStatus, setFixesStatus] = useState<string | null>(null);
  const [copiedFormula, setCopiedFormula] = useState(false);
  const mountedRef = useRef(true);

  // These must live here — before any early returns — to satisfy Rules of Hooks.
  const insights = comparison?.competitor_insights ?? null;
  const topCompetitors = useMemo(() => insights?.top_competitors?.slice(0, 3) ?? [], [insights]);
  const missingList = useMemo(
    () => [...(insights?.gaps?.missing ?? []), ...(insights?.gaps?.weak ?? [])],
    [insights]
  );
  const quoteableFormula = useMemo(
    () =>
      insights && topCompetitors[0]
        ? buildAnswerFormula(yourUrl, topCompetitors[0], missingList, insights.ai_behavior.fix)
        : '',
    [yourUrl, topCompetitors, missingList, insights]
  );
  const schemaBlueprint = useMemo(
    () => (comparison && fixes ? buildSchemaBlueprint(comparison, fixes) : null),
    [comparison, fixes]
  );

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!yourUrl || !token) return;
    const controller = new AbortController();
    void fetchComparison(controller.signal);
    return () => controller.abort();
  }, [yourUrl, token]);

  async function fetchComparison(signal?: AbortSignal) {
    if (!yourUrl || !token) return;

    try {
      setLoading(true);
      setError(null);
      const response = await apiFetch(
        `${API_URL}/api/competitors/comparison?url=${encodeURIComponent(yourUrl)}`,
        { signal }
      );
      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error((errorData as any).error || 'Failed to fetch comparison');
      }
      const data = await response.json();
      setComparison(data.comparison as ComparisonType);
      setFixes(null);
      setFixesError(null);
      setFixesStatus(null);
    } catch (err: any) {
      if (err?.name === 'AbortError') return;
      setError(String(err?.message || 'Failed to fetch comparison'));
    } finally {
      setLoading(false);
    }
  }

  async function generateFixes() {
    if (!comparison || fixesLoading) return;
    if (!comparison.feature_gate.can_generate_fixes) {
      setFixesError('Upgrade to Signal to unlock automated fix generation.');
      return;
    }

    try {
      setFixesLoading(true);
      setFixes(null);
      setFixesError(null);
      setFixesStatus(null);
      const response = await apiFetch(`${API_URL}/api/competitors/generate-fix`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          url: comparison.your_url,
          gaps: comparison.competitor_insights.gaps.missing,
          competitor_format: comparison.competitor_insights.ai_behavior.competitor_format,
        }),
      });

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error((errorData as any).error || 'Failed to generate fixes');
      }

      const data = (await response.json()) as CompetitorFixJobResponse;

      if (response.status === 202 || data.queued) {
        const jobId = String(data.jobId || '').trim();
        if (!jobId) {
          throw new Error('Competitor fix job was queued without a job id');
        }

        for (let attempt = 0; attempt < 50; attempt += 1) {
          const jobResponse = await apiFetch(
            `${API_URL}/api/competitors/generate-fix/${encodeURIComponent(jobId)}`
          );
          const jobData = (await jobResponse.json().catch(() => ({}))) as CompetitorFixJobResponse;

          if (!jobResponse.ok) {
            throw new Error(jobData.error || 'Failed to fetch competitor fix status');
          }

          if (jobData.status === 'completed' && jobData.fixes) {
            if (!mountedRef.current) return;
            setFixes(jobData.fixes);
            setFixesStatus(
              jobData.source === 'ai'
                ? 'Competitor fix plan generated with AI.'
                : 'Competitor fix plan generated from the template fallback.'
            );
            return;
          }

          if (jobData.status === 'failed') {
            throw new Error(jobData.error || 'Failed to generate fixes');
          }

          if (mountedRef.current) {
            setFixesStatus(humanizeJobStatus(jobData.status));
          }
          await sleep(1500);
        }

        throw new Error('Competitor fix generation timed out. Try again in a moment.');
      }

      setFixes(data.fixes as CompetitorFixPayload);
      setFixesStatus(
        data.source === 'ai'
          ? 'Competitor fix plan generated with AI.'
          : 'Competitor fix plan generated from the template fallback.'
      );
    } catch (err: any) {
      setFixesStatus(null);
      setFixesError(String(err?.message || 'Failed to generate fixes'));
    } finally {
      setFixesLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-8 text-center">
        <Spinner className="inline-block h-8 w-8" />
        <p className="mt-4 text-sm text-white/60">Loading competitor advantage insights...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-white/10 bg-charcoal p-6">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-white/75" />
          <div>
            <p className="text-sm font-semibold text-white">
              Unable to load competitor intelligence
            </p>
            <p className="mt-1 text-xs text-white/60">{error}</p>
          </div>
        </div>
      </div>
    );
  }

  if (!comparison || comparison.competitors.length === 0) {
    return (
      <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-8 text-center">
        <p className="text-sm text-white/70">
          Add at least one competitor to see why they are being cited and what to fix next.
        </p>
      </div>
    );
  }

  if (!insights) {
    return (
      <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-8 text-center">
        <p className="text-sm text-white/70">
          Competitor advantage insights are not available yet.
        </p>
      </div>
    );
  }

  async function copyFormula() {
    try {
      await navigator.clipboard.writeText(quoteableFormula);
      setCopiedFormula(true);
      window.setTimeout(() => setCopiedFormula(false), 1600);
    } catch {
      setCopiedFormula(false);
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-white/10 bg-slate-950/80 p-5 sm:p-6">
        <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-charcoal-deep px-3 py-1 text-[11px] uppercase tracking-wide text-white/70">
          <Sparkles className="h-3.5 w-3.5" />
          Competitor Intelligence
        </p>
        <div className="mt-3 grid gap-4 lg:grid-cols-[1.2fr_0.8fr] lg:items-start">
          <div>
            <h3 className="text-2xl font-semibold text-white sm:text-[2rem]">
              Why competitors are being cited instead of your page.
            </h3>
            <p className="mt-3 max-w-3xl text-sm leading-7 text-white/65">
              This view turns competitor benchmarking into an ongoing monitoring engine: compare
              gaps, surface score drift, and use evidence-backed fix paths to reclaim AI citation
              share.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-charcoal p-4">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[10px] uppercase tracking-[0.2em] text-white/45">
                Quotable answer formula
              </p>
              <button
                type="button"
                onClick={copyFormula}
                className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-charcoal-deep px-3 py-1.5 text-xs text-white/75 transition-colors hover:text-white"
              >
                {copiedFormula ? (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copiedFormula ? 'Copied' : 'Copy'}
              </button>
            </div>
            <p className="mt-3 text-sm leading-7 text-white/80">{quoteableFormula}</p>
          </div>
        </div>
      </section>

      <section className="rounded-2xl border border-white/10 bg-charcoal/90 p-5 sm:p-6">
        <p className="text-[10px] uppercase tracking-[0.2em] text-white/45">
          Out-cite this competitor in four moves
        </p>
        <div className="mt-3 grid gap-3 md:grid-cols-4">
          {[
            'Set the baseline URL and keep the comparison target stable.',
            'Review the quoted answer formula before generating fixes.',
            'Enable scheduled competitor refreshes to keep this view current.',
            'Apply the fix pass and re-run comparison after content changes.',
          ].map((step, index) => (
            <div key={step} className="rounded-xl border border-white/10 bg-charcoal-deep p-4">
              <p className="text-[11px] uppercase tracking-wide text-white/45">Step {index + 1}</p>
              <p className="mt-2 text-sm leading-6 text-white/75">{step}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h4 className="text-lg font-semibold text-white">Where competitors are winning</h4>
          <p className="text-xs text-white/45">
            Evidence-led summary of the signals that make them easier for AI to cite
          </p>
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {topCompetitors.map((competitor) => (
            <article
              key={competitor.domain}
              className="rounded-2xl border border-white/10 bg-charcoal p-4 shadow-[0_0_0_1px_rgba(255,255,255,0.02)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-white">{competitor.domain}</p>
                  <p className="mt-1 text-xs text-white/60">
                    Being cited for: {competitor.cited_for[0] || 'informational queries'}
                  </p>
                </div>
                <a
                  href={toSafeHref(`https://${competitor.domain}`) || undefined}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-white/60 hover:text-white"
                  aria-label={`Open ${competitor.domain}`}
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
              </div>

              <div className="mt-4 space-y-2">
                {competitor.strengths.slice(0, 3).map((strength) => (
                  <p key={strength} className="text-xs text-emerald-200/90">
                    - {strength}
                  </p>
                ))}
              </div>

              <div className="mt-4 rounded-xl border border-red-400/20 bg-red-500/10 p-3">
                <p className="text-[11px] uppercase tracking-wide text-red-200/85">
                  What you are missing
                </p>
                <ul className="mt-2 space-y-1 text-xs text-red-100/85">
                  {insights.gaps.missing.slice(0, 2).map((gap) => (
                    <li key={`${competitor.domain}-${gap}`}>- {humanizeGap(gap)}</li>
                  ))}
                </ul>
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-amber-400/20 bg-amber-500/10 p-5 sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h4 className="text-lg font-semibold text-amber-100">
              Why competitors are displacing you:
            </h4>
            <ol className="mt-3 space-y-2 text-sm text-amber-50/90">
              {missingList.slice(0, 3).map((item) => (
                <li key={item}>{humanizeGap(item)}</li>
              ))}
            </ol>
          </div>
          <div className="hidden rounded-xl border border-white/10 bg-black/10 px-3 py-2 text-right text-[11px] text-amber-50/80 md:block">
            <p className="uppercase tracking-wide text-amber-100/70">Fix posture</p>
            <p className="mt-1 max-w-[16rem]">
              Add a visible definition, then align FAQ and schema to that exact wording.
            </p>
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={generateFixes}
            disabled={fixesLoading}
            className="inline-flex items-center gap-2 rounded-full bg-white/90 px-5 py-2.5 text-sm font-semibold text-charcoal transition hover:bg-white disabled:opacity-60"
          >
            {fixesLoading ? 'Generating Fixes...' : 'Fix My Page to Match Competitors'}
            <ArrowRight className="h-4 w-4" />
          </button>
          <div className="rounded-full border border-white/10 bg-charcoal-deep px-4 py-2 text-xs text-white/70">
            {comparison.feature_gate.can_generate_fixes
              ? 'Signal-ready fix generation'
              : 'Preview only'}
          </div>
          {comparison.feature_gate.preview_limited && (
            <p className="mt-2 text-xs text-amber-100/80">
              Signal unlocks full action list and automated fix generation.
            </p>
          )}
          {fixesStatus && !fixesError && (
            <p className="mt-2 text-xs text-white/70">{fixesStatus}</p>
          )}
          {fixesError && <p className="mt-2 text-xs text-red-100">{fixesError}</p>}
        </div>
      </section>

      <section className="rounded-2xl border border-white/10 bg-charcoal p-5 sm:p-6">
        <div className="flex items-center gap-2">
          <Layers3 className="h-4 w-4 text-white/75" />
          <h4 className="text-lg font-semibold text-white">Schema recipe and comparison</h4>
        </div>
        <div className="mt-4 grid gap-4 lg:grid-cols-[0.95fr_1.05fr]">
          <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-4">
            <div className="flex items-center gap-2">
              <FileJson className="h-4 w-4 text-white/70" />
              <p className="text-[11px] uppercase tracking-wide text-white/45">Schema preview</p>
            </div>
            <pre className="mt-3 overflow-x-auto whitespace-pre-wrap break-words rounded-xl border border-white/10 bg-black/20 p-3 text-xs leading-6 text-white/80">
              {JSON.stringify(schemaBlueprint, null, 2)}
            </pre>
          </div>

          <div className="rounded-2xl border border-white/10 bg-charcoal-deep p-4">
            <div className="flex items-center gap-2">
              <Target className="h-4 w-4 text-white/75" />
              <h4 className="text-lg font-semibold text-white">AI behavior insight</h4>
            </div>
            <p className="mt-3 text-sm text-white/80">{insights.ai_behavior.summary}</p>
            <div className="mt-4 grid gap-3 md:grid-cols-3">
              <div className="rounded-xl border border-white/10 bg-charcoal p-3 text-xs text-white/75">
                <p className="text-[11px] uppercase tracking-wide text-white/50">
                  Competitor format
                </p>
                <p className="mt-1 text-sm text-white">{insights.ai_behavior.competitor_format}</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-charcoal p-3 text-xs text-white/75">
                <p className="text-[11px] uppercase tracking-wide text-white/50">Your format</p>
                <p className="mt-1 text-sm text-white">{insights.ai_behavior.your_format}</p>
              </div>
              <div className="rounded-xl border border-white/10 bg-charcoal p-3 text-xs text-white/75">
                <p className="text-[11px] uppercase tracking-wide text-white/50">Fix</p>
                <p className="mt-1 text-sm text-white">{insights.ai_behavior.fix}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {fixes && (
        <section className="rounded-2xl border border-emerald-400/20 bg-emerald-500/10 p-6">
          <div className="flex items-center gap-2 text-emerald-100">
            <Wand2 className="h-4 w-4" />
            <h4 className="text-lg font-semibold">Generated fixes</h4>
          </div>

          <div className="mt-4 space-y-4 text-sm text-emerald-50/95">
            <div className="rounded-xl border border-emerald-300/20 bg-black/20 p-4">
              <p className="text-[11px] uppercase tracking-wide text-emerald-100/70">
                Definition block
              </p>
              <p className="mt-2">{fixes.definition_block}</p>
            </div>

            <div className="rounded-xl border border-emerald-300/20 bg-black/20 p-4">
              <p className="text-[11px] uppercase tracking-wide text-emerald-100/70">FAQ section</p>
              <ul className="mt-2 space-y-2">
                {fixes.faq_section.map((item) => (
                  <li key={item.question}>
                    <p className="font-semibold">{item.question}</p>
                    <p className="text-emerald-50/85">{item.answer}</p>
                  </li>
                ))}
              </ul>
            </div>

            <div className="rounded-xl border border-emerald-300/20 bg-black/20 p-4">
              <p className="text-[11px] uppercase tracking-wide text-emerald-100/70">
                JSON-LD schema
              </p>
              <pre className="mt-2 overflow-x-auto whitespace-pre-wrap break-words text-xs text-emerald-50/90">
                {JSON.stringify(fixes.schema, null, 2)}
              </pre>
            </div>
          </div>
        </section>
      )}

      <section className="rounded-2xl border border-white/10 bg-charcoal p-5 sm:p-6">
        <h4 className="text-lg font-semibold text-white">Simple comparison</h4>
        <div className="mt-4 overflow-hidden rounded-xl border border-white/10">
          <table className="min-w-full divide-y divide-white/10 text-sm">
            <thead className="bg-charcoal-deep text-white/70">
              <tr>
                <th className="px-4 py-2 text-left font-medium">Signal</th>
                <th className="px-4 py-2 text-left font-medium">You</th>
                <th className="px-4 py-2 text-left font-medium">Competitor</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10 bg-charcoal">
              {insights.comparison.map((row) => (
                <tr key={row.label}>
                  <td className="px-4 py-2 text-white">{row.label}</td>
                  <td className="px-4 py-2 text-white/80">{row.you ? 'Yes' : 'No'}</td>
                  <td className="px-4 py-2 text-white/80">{row.competitor ? 'Yes' : 'No'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {comparison.category_comparison.length > 0 && (
        <section className="rounded-2xl border border-white/10 bg-charcoal p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h4 className="text-lg font-semibold text-white">Category comparison</h4>
            <p className="text-xs text-white/50">Score by category vs. competitors</p>
          </div>
          <div className="mt-4 overflow-x-auto rounded-xl border border-white/10 bg-charcoal-deep">
            <table className="min-w-full text-sm">
              <thead className="bg-charcoal-deep text-white/70">
                <tr>
                  <th className="px-4 py-3 text-left">Category</th>
                  <th className="px-4 py-3 text-left">You</th>
                  {comparison.competitors.map((comp) => (
                    <th key={comp.url} className="px-4 py-3 text-left">
                      {comp.nickname || new URL(comp.url).hostname}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10 bg-charcoal">
                {comparison.category_comparison.map((row) => (
                  <tr key={row.category} className="border-t border-white/10">
                    <td className="px-4 py-3 text-white">{row.category}</td>
                    <td className="px-4 py-3 text-white/80">{row.your_score}</td>
                    {comparison.competitors.map((comp) => (
                      <td key={`${comp.url}-${row.category}`} className="px-4 py-3 text-white/80">
                        {typeof row.competitor_scores[comp.nickname] === 'number'
                          ? row.competitor_scores[comp.nickname]
                          : ','}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {comparison.opportunities.length > 0 && (
        <section className="rounded-2xl border border-white/10 bg-charcoal p-5 sm:p-6">
          <div className="flex items-center justify-between gap-3">
            <h4 className="text-lg font-semibold text-white">Opportunity feed</h4>
            <p className="text-xs text-white/50">Where competitors are doing it better</p>
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {comparison.opportunities.slice(0, 4).map((opportunity) => (
              <div
                key={opportunity.title}
                className="rounded-2xl border border-white/10 bg-charcoal-deep p-4"
              >
                <p className="text-sm font-semibold text-white">{opportunity.title}</p>
                <p className="mt-2 text-sm text-white/70">{opportunity.description}</p>
                <p className="mt-4 text-xs uppercase tracking-[0.18em] text-white/45">
                  Competitors doing this
                </p>
                <p className="mt-2 text-sm text-white/65">
                  {opportunity.competitor_doing_it.join(', ')}
                </p>
                <p className="mt-3 text-xs text-emerald-200">Impact: {opportunity.impact}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {comparison.your_advantages.length > 0 && (
        <section className="rounded-2xl border border-white/10 bg-charcoal p-5 sm:p-6">
          <h4 className="text-lg font-semibold text-white">Your strongest defensive signals</h4>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {comparison.your_advantages.slice(0, 4).map((advantage) => (
              <div
                key={advantage.title}
                className="rounded-2xl border border-white/10 bg-charcoal-deep p-4"
              >
                <p className="text-sm font-semibold text-white">{advantage.title}</p>
                <p className="mt-2 text-sm text-white/70">{advantage.description}</p>
                <p className="mt-3 text-xs text-sky-300">{advantage.lead_amount}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      {comparison.feature_gate.preview_limited && (
        <section className="rounded-2xl border border-white/10 bg-charcoal p-4 text-xs text-white/65">
          <div className="flex items-start gap-2">
            <TriangleAlert className="mt-0.5 h-4 w-4 text-white/70" />
            <p>
              Alignment includes competitor advantage diagnostics. Signal unlocks complete action
              depth and one-click fix generation.
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
