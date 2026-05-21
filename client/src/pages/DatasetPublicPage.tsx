/**
 * DatasetPublicPage — Public landing page for /dataset.
 *
 * Schema: Dataset + BreadcrumbList
 * AEO: Direct answer first, dataset description, citation readiness context
 */
import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Database } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta';
import PublicPageFrame from '../components/PublicPageFrame';
import {
  buildWebPageSchema,
  buildBreadcrumbSchema,
  BASE_URL,
  ORGANIZATION_ID,
} from '../lib/seoSchema';

function buildDatasetSchema(): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'Dataset',
    '@id': `${BASE_URL}/dataset#dataset`,
    name: 'AiVIS Cite Ledger Citation Readiness Benchmark Dataset',
    description:
      'Weekly-updated benchmark dataset of AI citation readiness scores across 500+ web entities, measuring citation rates across ChatGPT, Perplexity, and Bing Copilot using the seven weighted dimensions AiVIS Cite Ledger audit methodology. Includes entity clarity, schema coverage, parsability, and trust vector scores.',
    url: `${BASE_URL}/dataset`,
    creator: { '@id': ORGANIZATION_ID },
    publisher: { '@id': ORGANIZATION_ID },
    license: 'https://creativecommons.org/licenses/by/4.0/',
    encodingFormat: 'application/json',
    temporalCoverage: '2026/..',
    spatialCoverage: 'Worldwide',
    measurementMethod: 'Direct AI model probing with CITE LEDGER evidence recording',
    variableMeasured: [
      'Citation rate (% of queries resulting in AI citation)',
      'Entity clarity score (0–100)',
      'Schema coverage score (0–100)',
      'AI parsability score (0–100)',
      'Trust vector score (0–100)',
      'Displacement rate (% of queries where competitor cited instead)',
    ],
    isAccessibleForFree: false,
    conditionsOfAccess: 'Available to Signal and Agency tier subscribers via API',
    includedInDataCatalog: {
      '@type': 'DataCatalog',
      name: 'AiVIS Cite Ledger Data Services',
      url: `${BASE_URL}/dataset`,
    },
  };
}

export default function DatasetPublicPage() {
  usePageMeta({
    title: 'AiVIS Cite Ledger Citation Readiness Dataset — AI Visibility Benchmark Data',
    description:
      'Weekly-updated benchmark dataset of AI citation readiness scores across 500+ entities, measuring citation rates across ChatGPT, Perplexity, and Bing Copilot. Available via API to Signal and Agency tier subscribers.',
    path: '/dataset',
    structuredData: [
      buildDatasetSchema(),
      buildWebPageSchema({
        path: '/dataset',
        name: 'AiVIS Cite Ledger Citation Readiness Benchmark Dataset',
        description:
          'Weekly AI citation readiness benchmark dataset with entity clarity, schema, parsability, and trust vector scores across 500+ web entities.',
        mainEntityId: `${BASE_URL}/dataset#dataset`,
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Dataset', path: '/dataset' },
      ]),
    ],
  });

  return (
    <PublicPageFrame
      icon={Database}
      title="AiVIS Cite Ledger Citation Readiness Dataset"
      subtitle="Weekly-updated AI visibility benchmark — 500+ entities × seven weighted dimensions"
      backTo="/"
    >
      {/* Direct answer */}
      <section className="mb-8 p-5 rounded-xl border border-emerald-500/30 bg-emerald-500/[0.04]">
        <p className="text-white text-base font-medium leading-relaxed">
          The AiVIS Cite Ledger Citation Readiness Dataset is a weekly-updated benchmark of AI
          citation probability scores across 500+ web entities. It measures citation rates against
          ChatGPT, Perplexity, and Bing Copilot using the{' '}
          <Link to="/audit-methodology" className="text-emerald-400 hover:underline font-medium">
            AiVIS Cite Ledger AI visibility audit methodology
          </Link>
          —the seven weighted dimensions citation readiness framework. Each entity record includes
          entity clarity, schema coverage, parsability, trust vector, and displacement scores.
        </p>
      </section>

      {/* What the dataset contains */}
      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-5">What Does the Dataset Contain?</h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          {[
            {
              label: 'Citation rate',
              detail:
                'Percentage of intent-matched queries that result in the entity being cited by each AI engine.',
            },
            {
              label: 'Entity clarity score',
              detail:
                'Composite score (0–100) measuring how unambiguously AI systems identify the entity.',
            },
            {
              label: 'Schema coverage score',
              detail:
                "Percentage of applicable schema.org types present and valid on the entity's key pages.",
            },
            {
              label: 'AI parsability score',
              detail:
                "Measure of how cleanly AI systems can extract accurate claims from the entity's content.",
            },
            {
              label: 'Brand integrity vector score',
              detail:
                'E-E-A-T signal coverage including author identity, publication dates, and source citations.',
            },
            {
              label: 'Displacement rate',
              detail:
                'Percentage of queries where a competitor is cited instead of the target entity.',
            },
          ].map((item) => (
            <div key={item.label} className="p-4 rounded-lg border border-white/10 bg-white/[0.02]">
              <dt className="text-sm font-semibold text-emerald-400 mb-1">{item.label}</dt>
              <dd className="text-slate-400 text-sm leading-relaxed">{item.detail}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* Update frequency */}
      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-4">How Often Is the Dataset Updated?</h2>
        <p className="text-slate-300 leading-relaxed">
          The dataset is updated weekly. Each update run re-probes all 500+ entities across the full
          AI engine set, records new citation events in the CITE LEDGER, and computes updated
          composite scores. Subscribers can access historical weekly snapshots via the API to
          measure citation rate trends over time.
        </p>
      </section>

      {/* Access */}
      <section className="mb-10">
        <h2 className="text-xl font-bold text-white mb-4">How Do I Access the Dataset?</h2>
        <p className="text-slate-300 leading-relaxed mb-4">
          The citation readiness dataset is available to Signal and Agency tier subscribers via the
          AiVIS Cite Ledger REST API. Endpoints support entity lookup by domain, score history
          queries, competitor comparison, and bulk export.
        </p>
        <div className="flex flex-wrap gap-3">
          <Link
            to="/signal-tier"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-orange-500/30 text-orange-400 hover:bg-white/5 text-sm transition-colors"
          >
            Signal tier — API included <ArrowRight className="w-3.5 h-3.5" />
          </Link>
          <Link
            to="/pricing"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg border border-white/10 text-slate-300 hover:text-white hover:border-white/25 text-sm transition-colors"
          >
            Compare all plans <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </section>

      {/* License */}
      <section className="mb-6 p-4 rounded-lg border border-white/10 text-sm text-slate-500">
        <p>
          <strong className="text-slate-400">License:</strong> Creative Commons Attribution 4.0 (CC
          BY 4.0). Attribution required: "AiVIS Cite Ledger Citation Readiness Dataset — aivis.biz".
        </p>
      </section>
    </PublicPageFrame>
  );
}
