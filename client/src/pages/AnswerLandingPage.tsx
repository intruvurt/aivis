import { useParams, Link, Navigate } from 'react-router-dom';
import { ArrowRight, Sparkles } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import {
  buildTechArticleSchema,
  buildFaqSchema,
  buildBreadcrumbSchema,
  buildSharedProductSchema,
} from '../lib/seoSchema.js';
import { getAnswerLandingBySlug, ANSWER_LANDING_PAGES } from '../content/answerLandingPages.js';

/**
 * Renders a single answer-landing page from the content config at /answers/:slug.
 * Answer-first layout: lead block restates and answers the query, then sections
 * expand, FAQ + related links, and a free-scan CTA. Full schema for extraction.
 */
export default function AnswerLandingPage() {
  const { slug } = useParams<{ slug: string }>();
  const entry = slug ? getAnswerLandingBySlug(slug) : undefined;

  // Always call the hook (rules of hooks) — feed safe values when entry missing.
  const path = `/answers/${slug ?? ''}`;
  usePageMeta({
    title: entry?.metaTitle ?? 'Answer, AiVIS Cite Ledger',
    description: entry?.metaDescription ?? '',
    path,
    structuredData: entry
      ? [
          buildTechArticleSchema({
            title: entry.metaTitle,
            description: entry.metaDescription,
            path,
          }),
          buildFaqSchema(entry.faq, { path }),
          buildBreadcrumbSchema([
            { name: 'Home', path: '/' },
            { name: 'Answers', path: '/answers' },
            { name: entry.query, path },
          ]),
          buildSharedProductSchema(),
        ]
      : [],
  });

  if (!entry) {
    return <Navigate to="/answers" replace />;
  }

  const related = entry.related
    .map((s) => ANSWER_LANDING_PAGES.find((p) => p.slug === s))
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  return (
    <div className="min-h-screen bg-[#05070f] text-white">
      <article className="mx-auto max-w-3xl px-4 py-12 sm:py-16">
        {/* Breadcrumb */}
        <nav className="mb-6 text-xs text-white/40">
          <Link to="/" className="hover:text-white/70">
            Home
          </Link>
          <span className="mx-1.5">/</span>
          <Link to="/answers" className="hover:text-white/70">
            Answers
          </Link>
        </nav>

        {/* Answer-first hero */}
        <header className="mb-8">
          <h1 className="text-3xl font-extrabold leading-tight sm:text-4xl">{entry.query}</h1>
          <div className="mt-5 rounded-2xl border border-[#22ff6e]/25 bg-[#22ff6e]/[0.06] p-5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#7dffaf]/70 mb-2">
              Short answer
            </p>
            <p className="text-base leading-relaxed text-white/85">{entry.lead}</p>
          </div>
        </header>

        {/* Sections */}
        <div className="space-y-8">
          {entry.sections.map((section) => (
            <section key={section.heading}>
              <h2 className="text-xl font-bold text-white mb-3">{section.heading}</h2>
              {section.body.map((p, i) => (
                <p key={i} className="text-[15px] leading-relaxed text-white/70 mb-3">
                  {p}
                </p>
              ))}
              {section.steps && (
                <ol className="mt-2 space-y-2">
                  {section.steps.map((step, i) => (
                    <li key={i} className="flex gap-3 text-[15px] leading-relaxed text-white/75">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-white/8 text-[11px] font-bold text-[#7dffaf]">
                        {i + 1}
                      </span>
                      <span>{step}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          ))}
        </div>

        {/* Scan CTA */}
        <section className="my-10 rounded-2xl border border-cyan-400/25 bg-cyan-400/[0.06] p-6 text-center">
          <Sparkles className="mx-auto h-6 w-6 text-cyan-400" />
          <h2 className="mt-2 text-lg font-bold">See where your site stands</h2>
          <p className="mt-1 text-sm text-white/60">
            Run a free CITE LEDGER audit — full 0-100 score and all ten scoring family grades, no
            account required.
          </p>
          <Link
            to="/scan"
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#22ff6e] px-5 py-3 text-sm font-bold text-black hover:opacity-90"
          >
            Run a free audit <ArrowRight className="h-4 w-4" />
          </Link>
        </section>

        {/* FAQ */}
        <section className="mt-10">
          <h2 className="text-xl font-bold text-white mb-4">Frequently asked</h2>
          <div className="space-y-4">
            {entry.faq.map((f) => (
              <div
                key={f.question}
                className="rounded-xl border border-white/10 bg-white/[0.03] p-4"
              >
                <h3 className="text-sm font-semibold text-white mb-1.5">{f.question}</h3>
                <p className="text-sm leading-relaxed text-white/60">{f.answer}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Related */}
        {related.length > 0 && (
          <section className="mt-10 border-t border-white/8 pt-6">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-white/40 mb-3">
              Related answers
            </h2>
            <ul className="space-y-2">
              {related.map((r) => (
                <li key={r.slug}>
                  <Link
                    to={`/answers/${r.slug}`}
                    className="inline-flex items-center gap-1.5 text-sm text-cyan-300/80 hover:text-cyan-200"
                  >
                    {r.query} <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </article>
    </div>
  );
}
