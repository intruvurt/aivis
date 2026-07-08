import { useState } from 'react';
import { useParams, useLocation, Link, Navigate } from 'react-router-dom';
import { ChevronDown, ChevronRight, ArrowRight } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import { buildBreadcrumbSchema, buildFaqSchema } from '../lib/seoSchema.js';
import {
  getPageBySlug,
  getRecommendedInternalLinks,
  CLUSTER_META,
  type KeywordCluster,
} from '../data/keywordPages/index.js';

const VALID_CLUSTERS = new Set<string>(Object.keys(CLUSTER_META));

export default function KeywordPageTemplate() {
  const { slug } = useParams<{ slug: string }>();
  const location = useLocation();

  // Derive cluster from the first path segment: /platforms/wordpress → "platforms"
  const pathCluster = location.pathname.split('/')[1];

  if (!slug || !pathCluster || !VALID_CLUSTERS.has(pathCluster)) {
    return <Navigate to="/" replace />;
  }

  const cluster = pathCluster as KeywordCluster;
  const page = getPageBySlug(cluster, slug);
  if (!page) {
    return <Navigate to="/" replace />;
  }

  const meta = CLUSTER_META[cluster];
  const basePath = `${meta.basePath}/${page.slug}`;

  return <KeywordPageContent page={page} meta={meta} basePath={basePath} />;
}

/* ── Inner component (hooks are safe here, always rendered) ── */
function KeywordPageContent({
  page,
  meta,
  basePath,
}: {
  page: NonNullable<ReturnType<typeof getPageBySlug>>;
  meta: (typeof CLUSTER_META)[KeywordCluster];
  basePath: string;
}) {
  const relatedLinks = getRecommendedInternalLinks(page, 8);
  const fallbackFaqs = [
    {
      question: `What does this ${meta.label.toLowerCase()} page diagnose?`,
      answer: `This page explains the extractability gap behind ${page.title} and maps it to corrective actions that increase citation probability.`,
    },
    {
      question: 'What should I do after reading this page?',
      answer:
        'Run a live AiVIS Cite Ledger audit on the target URL, confirm which blocker appears in your evidence trail, then implement the highest-priority fix and re-audit.',
    },
  ];
  const mergedFaqs = page.faqs.length > 0 ? page.faqs : fallbackFaqs;

  usePageMeta({
    title: page.metaTitle,
    description: page.metaDescription,
    path: basePath,
    structuredData: [
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: meta.label, path: meta.basePath },
        { name: page.title, path: basePath },
      ]),
      buildFaqSchema(mergedFaqs, { path: basePath }),
    ],
  });

  return (
    <div className="min-h-screen bg-[#0d0d0f] text-[#f0ede8]">
      <div className="flex min-h-screen">
        <aside className="hidden lg:flex lg:w-[220px] lg:min-w-[220px] flex-col border-r border-white/10 bg-[#141417]">
          <div className="px-5 py-4 border-b border-white/10">
            <p className="text-sm font-semibold tracking-wide">
              AiVIS Cite Ledger<span className="text-[#c8a96e]">.biz</span>
            </p>
            <p className="text-[10px] uppercase tracking-[0.16em] text-white/35 mt-1">
              Cite Ledger
            </p>
          </div>
          <nav className="px-3 py-4 space-y-1 text-sm">
            <Link
              to="/app/analyze"
              className="block px-3 py-2 rounded-md text-white/70 hover:text-white hover:bg-white/[0.05] transition"
            >
              Run Scan
            </Link>
            <Link
              to="/app/citations"
              className="block px-3 py-2 rounded-md text-white/70 hover:text-white hover:bg-white/[0.05] transition"
            >
              Citation Ledger
            </Link>
            <Link
              to="/app/reverse-engineer"
              className="block px-3 py-2 rounded-md text-[#4db8a0] hover:bg-[#4db8a0]/10 transition"
            >
              Reverse Engineer
            </Link>
            <Link
              to={meta.basePath}
              className="block px-3 py-2 rounded-md text-[#c8a96e] bg-[#c8a96e]/10 border-l-2 border-[#c8a96e]"
            >
              {meta.label}
            </Link>
          </nav>
          <div className="mt-auto p-4 border-t border-white/10">
            <div className="rounded-lg border border-white/15 bg-white/[0.02] px-3 py-2.5">
              <p className="text-[10px] uppercase tracking-[0.12em] text-white/35">Featured</p>
              <p className="text-xs text-white/70 mt-1">Evidence-backed platform diagnostics</p>
            </div>
          </div>
        </aside>

        <div className="flex-1 flex flex-col min-w-0">
          <header className="h-[52px] border-b border-white/10 bg-[#141417] px-4 sm:px-6 flex items-center justify-between gap-3">
            <div className="w-full max-w-md">
              <div className="h-9 rounded-lg border border-white/10 bg-[#1c1c21] px-3 text-xs text-white/45 flex items-center">
                Search scans, citations, alerts...
              </div>
            </div>
            <Link
              to="/app/analyze"
              className="inline-flex items-center gap-2 rounded-lg bg-[#c8a96e] px-4 py-2 text-xs font-semibold text-[#1a1208] hover:opacity-90 transition"
            >
              Run Audit
            </Link>
          </header>

          <div className="flex-1 overflow-y-auto">
            <article className="max-w-4xl mx-auto px-4 sm:px-8 py-10 sm:py-14">
              <nav
                aria-label="Breadcrumb"
                className="text-xs text-white/45 mb-6 flex items-center gap-1.5 flex-wrap"
              >
                <Link to="/" className="hover:text-white/80 transition-colors">
                  Home
                </Link>
                <ChevronRight className="w-3.5 h-3.5" />
                <Link to={meta.basePath} className="hover:text-white/80 transition-colors">
                  {meta.label}
                </Link>
                <ChevronRight className="w-3.5 h-3.5" />
                <span className="text-white/65">{page.title}</span>
              </nav>

              <div className="mb-10">
                <p className="text-[10px] uppercase tracking-[0.14em] text-[#c8a96e] mb-2">
                  Platform brief
                </p>
                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight mb-4 text-white">
                  {page.title}
                </h1>
                <p className="text-base text-white/65 leading-relaxed max-w-3xl">{page.hook}</p>
                <div className="mt-5 rounded-lg border border-white/10 bg-white/[0.03] p-4">
                  <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#c8a96e]">
                    Page Summary
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-white/75">
                    This page covers {page.primaryKeyword} and {page.secondaryKeyword} with a
                    gap-to-fix structure designed for machine extraction and citation workflows.
                  </p>
                  <p className="mt-1 text-xs text-white/45">
                    Canonical: https://aivis.biz{basePath}
                  </p>
                </div>
              </div>

              {page.sections.map((section, i) => (
                <section
                  key={i}
                  className="mb-7 rounded-xl border border-white/10 bg-[#141417] p-5 sm:p-6"
                >
                  <h2 className="text-xl sm:text-2xl font-semibold mb-3 text-white/95">
                    {section.heading}
                  </h2>
                  {section.content.map((para, j) => (
                    <p
                      key={j}
                      className="text-white/70 leading-relaxed mb-3 last:mb-0 text-sm sm:text-[15px]"
                    >
                      {para}
                    </p>
                  ))}
                </section>
              ))}

              {mergedFaqs.length > 0 && (
                <section className="mt-10 mb-10">
                  <h2 className="text-xl sm:text-2xl font-semibold mb-4">Route FAQ</h2>
                  <div className="space-y-2">
                    {mergedFaqs.map((faq, i) => (
                      <FaqAccordion key={i} question={faq.question} answer={faq.answer} />
                    ))}
                  </div>
                </section>
              )}

              <section className="mt-10 mb-10 rounded-xl border border-white/10 bg-[#141417] p-5 sm:p-6">
                <h2 className="text-base font-semibold text-white/85">Citation Sources</h2>
                <ul className="mt-3 space-y-2 text-sm text-white/70">
                  {[
                    'https://aivis.biz/methodology',
                    'https://aivis.biz/faq',
                    'https://schema.org',
                  ].map((source) => (
                    <li key={source}>
                      <a
                        href={source}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="underline decoration-white/20 underline-offset-2 hover:text-white"
                      >
                        {source}
                      </a>
                    </li>
                  ))}
                </ul>
              </section>

              {relatedLinks.length > 0 && (
                <section className="mt-10 mb-10">
                  <h2 className="text-base font-semibold mb-3 text-white/55">Related</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {relatedLinks.map((link, i) => (
                      <Link
                        key={i}
                        to={link.to}
                        className="group flex items-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-white/70 hover:text-white hover:border-white/25 transition-all"
                      >
                        <ArrowRight className="w-4 h-4 text-white/35 group-hover:text-white/75 transition-colors" />
                        {link.label}
                      </Link>
                    ))}
                  </div>
                </section>
              )}

              <div className="rounded-xl border border-[#c8a96e]/25 bg-[#c8a96e]/[0.06] p-6 sm:p-8 text-center">
                <Link
                  to={page.ctaLink}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#c8a96e] text-[#1a1208] font-semibold px-6 py-3 text-sm hover:opacity-90 transition-colors"
                >
                  {page.ctaText}
                  <ArrowRight className="w-4 h-4" />
                </Link>
              </div>
            </article>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── FAQ accordion item ── */
function FaqAccordion({ question, answer }: { question: string; answer: string }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-lg border border-white/10 bg-[#141417]">
      <button
        onClick={() => setOpen(!open)}
        className="w-full flex items-center justify-between gap-4 px-5 py-4 text-left text-sm font-medium text-white/90 hover:text-white hover:bg-white/[0.03] transition-colors"
      >
        {question}
        <ChevronDown
          className={`w-4 h-4 shrink-0 text-white/45 transition-transform ${
            open ? 'rotate-180' : ''
          }`}
        />
      </button>
      {open && (
        <div className="px-5 pb-4 border-t border-white/10 pt-3 text-sm text-white/65 leading-relaxed">
          {answer}
        </div>
      )}
    </div>
  );
}
