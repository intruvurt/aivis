import React from 'react';
import { Link } from 'react-router-dom';
import { Sigma } from 'lucide-react';
import { usePageMeta } from '../../hooks/usePageMeta.js';
import PublicPageFrame from '../../components/PublicPageFrame.js';
import { buildWebPageSchema, buildBreadcrumbSchema, buildFaqSchema } from '../../lib/seoSchema.js';
import METRICS_DOC from '../../seo/citationQualityMetrics.json';

/**
 * Public definition page for the citation quality metrics.
 *
 * Content comes from seo/citationQualityMetrics.json, which the prerender
 * script also reads, so the crawler HTML, the JSON-LD and this page can't
 * drift apart. The page publishes definitions only: no metric values are
 * shown here, by design (see the data policy section).
 */

type MetricStatus = 'live' | 'defined';

interface CitationMetric {
  id: string;
  name: string;
  layer: string;
  definition: string;
  formula: string;
  scale: string;
  status: MetricStatus;
  statusNote: string;
}

const DOC = METRICS_DOC as Omit<typeof METRICS_DOC, 'metrics'> & { metrics: CitationMetric[] };
const BASE_URL = 'https://aivis.biz';
// Trailing slash matches the canonical URL the prerendered page declares.
const PAGE_URL = `${BASE_URL}${DOC.path}/`;

function buildCitationMetricsTermSetSchema(): Record<string, unknown> {
  const pageUrl = PAGE_URL;
  const setId = `${pageUrl}#terms`;
  return {
    '@context': 'https://schema.org',
    '@type': 'DefinedTermSet',
    '@id': setId,
    name: 'AiVIS citation quality metrics',
    description: DOC.description,
    url: pageUrl,
    publisher: { '@id': `${BASE_URL}/#organization` },
    dateModified: DOC.dateModified,
    hasDefinedTerm: [...DOC.metrics, { ...DOC.grade, id: 'citation-quality-grade' }].map(
      (metric) => ({
        '@type': 'DefinedTerm',
        '@id': `${pageUrl}#${metric.id}`,
        name: metric.name,
        termCode: metric.id,
        url: `${pageUrl}#${metric.id}`,
        description: `${metric.definition} Formula: ${metric.formula}. Scale: ${metric.scale}`,
        inDefinedTermSet: setId,
      })
    ),
  };
}

const STATUS_STYLE: Record<MetricStatus, string> = {
  live: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200',
  defined: 'border-amber-400/30 bg-amber-500/10 text-amber-200',
};

function MetricCard({ metric }: { metric: CitationMetric }) {
  return (
    <article
      id={metric.id}
      aria-labelledby={`${metric.id}-title`}
      className="scroll-mt-24 rounded-xl border border-white/10 bg-white/[0.03] p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
        <h3 id={`${metric.id}-title`} className="text-lg font-semibold text-white">
          {metric.name}
        </h3>
        <span
          className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[metric.status]}`}
        >
          {DOC.statusLabels[metric.status]}
        </span>
      </div>
      <p className="text-slate-200 leading-relaxed mb-4">{metric.definition}</p>
      <dl className="space-y-3 text-sm">
        <div>
          <dt className="text-xs uppercase tracking-wider text-slate-400 mb-1">Formula</dt>
          <dd className="rounded-lg border border-cyan-300/15 bg-cyan-400/5 px-3 py-2 font-mono text-cyan-100 break-words">
            {metric.formula}
          </dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wider text-slate-400 mb-1">Scale</dt>
          <dd className="text-slate-300 leading-relaxed">{metric.scale}</dd>
        </div>
        <div>
          <dt className="text-xs uppercase tracking-wider text-slate-400 mb-1">Data</dt>
          <dd className="text-slate-300 leading-relaxed">{metric.statusNote}</dd>
        </div>
      </dl>
    </article>
  );
}

export default function CitationQualityMetricsPage() {
  usePageMeta({
    title: DOC.title,
    description: DOC.description,
    path: DOC.path,
    ogType: 'article',
    structuredData: [
      buildWebPageSchema({
        path: DOC.path,
        name: DOC.title,
        description: DOC.description,
        mainEntityId: `${PAGE_URL}#terms`,
      }),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Methodology', path: '/methodology' },
        { name: 'Citation quality metrics', path: DOC.path },
      ]),
      buildCitationMetricsTermSetSchema(),
      buildFaqSchema(DOC.faq, { path: DOC.path }),
    ],
  });

  const liveCount = DOC.metrics.filter((m) => m.status === 'live').length;

  return (
    <PublicPageFrame
      icon={Sigma}
      title="How AiVIS grades AI citations"
      subtitle="Thirteen citation quality metrics, each with a definition, a formula and a scale."
      backTo="/methodology"
      maxWidthClass="max-w-5xl"
    >
      <section className="mb-8 rounded-2xl border border-cyan-300/20 bg-cyan-400/6 p-5">
        <p className="text-slate-100 leading-relaxed">{DOC.lead}</p>
        <p className="text-slate-400 text-sm mt-3">Last updated {DOC.dateModified}.</p>
      </section>

      <section aria-labelledby="data-policy" className="mb-10">
        <h2 id="data-policy" className="text-2xl font-bold text-white mb-3">
          Which numbers AiVIS publishes
        </h2>
        <p className="text-slate-300 leading-relaxed">{DOC.dataPolicy}</p>
        <p className="text-slate-300 leading-relaxed mt-3">
          Today {liveCount} of {DOC.metrics.length} metrics are measured in live AiVIS checks. Each
          card below says which.
        </p>
      </section>

      <nav aria-label="Metrics on this page" className="mb-10">
        <ul className="flex flex-wrap gap-2">
          {DOC.metrics.map((m) => (
            <li key={m.id}>
              <a
                href={`#${m.id}`}
                className="inline-block rounded-full border border-white/10 px-3 py-1 text-sm text-slate-300 hover:border-cyan-300/40 hover:text-white"
              >
                {m.name}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      {DOC.layers.map((layer) => (
        <section key={layer.id} aria-labelledby={`layer-${layer.id}`} className="mb-12">
          <h2 id={`layer-${layer.id}`} className="text-2xl font-bold text-white mb-1">
            {layer.name}
          </h2>
          <p className="text-slate-400 mb-5">{layer.summary}</p>
          <div className="grid gap-4">
            {DOC.metrics
              .filter((m) => m.layer === layer.id)
              .map((m) => (
                <MetricCard key={m.id} metric={m} />
              ))}
          </div>
        </section>
      ))}

      <section
        id="citation-quality-grade"
        aria-labelledby="grade-title"
        className="mb-12 scroll-mt-24 rounded-xl border border-white/10 bg-white/[0.03] p-5"
      >
        <h2 id="grade-title" className="text-2xl font-bold text-white mb-3">
          {DOC.grade.name}
        </h2>
        <p className="text-slate-200 leading-relaxed mb-4">{DOC.grade.definition}</p>
        <dl className="space-y-3 text-sm">
          <div>
            <dt className="text-xs uppercase tracking-wider text-slate-400 mb-1">Formula</dt>
            <dd className="rounded-lg border border-cyan-300/15 bg-cyan-400/5 px-3 py-2 font-mono text-cyan-100 break-words">
              {DOC.grade.formula}
            </dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wider text-slate-400 mb-1">Scale</dt>
            <dd className="text-slate-300 leading-relaxed">{DOC.grade.scale}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-wider text-slate-400 mb-1">Data</dt>
            <dd className="text-slate-300 leading-relaxed">{DOC.grade.statusNote}</dd>
          </div>
        </dl>
      </section>

      <section id={DOC.results.id} aria-labelledby="results-title" className="mb-12 scroll-mt-24">
        <h2 id="results-title" className="text-2xl font-bold text-white mb-3">
          {DOC.results.heading}
        </h2>
        <p className="text-slate-300 leading-relaxed mb-5">{DOC.results.intro}</p>
        <div className="overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Mention Inclusion Rate by AI engine</caption>
            <thead className="bg-white/[0.04] text-slate-300">
              <tr>
                {DOC.results.columns.map((c) => (
                  <th key={c} scope="col" className="px-3 py-2 font-medium">
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="text-slate-200">
              {DOC.results.engines.map((row) => (
                <tr key={row.engine} className="border-t border-white/10">
                  <th scope="row" className="px-3 py-2 font-medium text-white">
                    {row.engine}
                  </th>
                  <td className="px-3 py-2">{row.answered}</td>
                  <td className="px-3 py-2">{row.named}</td>
                  <td className="px-3 py-2">{row.mir}</td>
                  <td className="px-3 py-2">{row.unbranded}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="mt-5 space-y-2 list-disc pl-5 text-slate-300 leading-relaxed">
          {DOC.results.overall.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <h3 className="text-lg font-semibold text-white mt-6 mb-2">Weak spots</h3>
        <ul className="space-y-2 list-disc pl-5 text-slate-300 leading-relaxed">
          {DOC.results.weakSpots.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="text-slate-400 text-sm mt-4">{DOC.results.notMeasured}</p>
      </section>

      <section aria-labelledby="metrics-faq" className="mb-12">
        <h2 id="metrics-faq" className="text-2xl font-bold text-white mb-4">
          Questions
        </h2>
        <div className="space-y-5">
          {DOC.faq.map((item) => (
            <div key={item.question}>
              <h3 className="text-lg font-semibold text-white mb-1">{item.question}</h3>
              <p className="text-slate-300 leading-relaxed">{item.answer}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="related" className="mb-6">
        <h2 id="related" className="text-xl font-bold text-white mb-3">
          Related
        </h2>
        <ul className="space-y-2 text-cyan-300">
          <li>
            <Link to="/methodology" className="hover:underline">
              AiVIS audit methodology and scoring families
            </Link>
          </li>
          <li>
            <Link to="/methodology/cite-ledger" className="hover:underline">
              What the Cite Ledger records
            </Link>
          </li>
          <li>
            <Link to="/methodology/brag-evidence-trails" className="hover:underline">
              BRAG evidence trails
            </Link>
          </li>
          <li>
            <a
              href="https://github.com/intruvurt/aivis/tree/main/tools/citation-quality"
              className="hover:underline"
              rel="noopener noreferrer"
            >
              Citation quality schema and scorer (open source)
            </a>
          </li>
        </ul>
      </section>
    </PublicPageFrame>
  );
}
