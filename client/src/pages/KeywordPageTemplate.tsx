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
      answer: `This guide explains the visibility gap behind ${page.title} and maps it to practical fixes for the target website.`,
    },
    {
      question: 'What should I do after reading this page?',
      answer:
        'Audit the target URL, confirm which blocker is present, implement the highest-priority fix, and re-check the page after deployment.',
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
      <article className="max-w-4xl mx-auto px-4 sm:px-8 py-10 sm:py-16">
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
                  {meta.label}
                </p>
                <h1 className="text-3xl sm:text-4xl font-bold tracking-tight mb-4 text-white">
                  {page.title}
                </h1>
                <p className="text-base text-white/65 leading-relaxed max-w-3xl">{page.hook}</p>
                <div className="mt-5 rounded-lg border border-white/10 bg-white/[0.03] p-4">
                  <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#c8a96e]">
                    What This Guide Covers
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-white/75">
                    Use this guide to diagnose {page.primaryKeyword}, identify related
                    {` ${page.secondaryKeyword} `}issues, and prioritize fixes that make the
                    target page clearer to AI answer engines.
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
                  <h2 className="text-xl sm:text-2xl font-semibold mb-4">Frequently Asked Questions</h2>
                  <div className="space-y-2">
                    {mergedFaqs.map((faq, i) => (
                      <FaqAccordion key={i} question={faq.question} answer={faq.answer} />
                    ))}
                  </div>
                </section>
              )}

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
