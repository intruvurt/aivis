import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import {
  buildCollectionSchema,
  buildItemListSchema,
  buildBreadcrumbSchema,
  buildSharedProductSchema,
} from '../lib/seoSchema.js';
import { ANSWER_LANDING_PAGES } from '../content/answerLandingPages.js';

const PATH = '/answers';
const TITLE = 'AI Visibility Answers — ChatGPT, Perplexity & Google AI Citations';
const DESCRIPTION =
  'Direct answers to the most-searched AI visibility questions: why AI engines skip your site, how to get cited, structured data, llms.txt, and citation checking.';

/**
 * Index of all answer-landing pages. Provides an internal-linking hub and an
 * ItemList schema so the collection is discoverable as a set.
 */
export default function AnswersIndexPage() {
  usePageMeta({
    title: TITLE,
    description: DESCRIPTION,
    path: PATH,
    structuredData: [
      buildCollectionSchema('AI Visibility Answers', DESCRIPTION, PATH),
      buildItemListSchema(
        ANSWER_LANDING_PAGES.map((p) => ({
          name: p.query,
          path: `/answers/${p.slug}`,
        })),
        { path: PATH }
      ),
      buildBreadcrumbSchema([
        { name: 'Home', path: '/' },
        { name: 'Answers', path: PATH },
      ]),
      buildSharedProductSchema(),
    ],
  });

  return (
    <div className="min-h-screen bg-[#05070f] text-white">
      <div className="mx-auto max-w-3xl px-4 py-12 sm:py-16">
        <header className="mb-8">
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-cyan-300/70">
            AI visibility answers
          </p>
          <h1 className="mt-2 text-3xl font-extrabold sm:text-4xl">
            Direct answers about AI citations
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-white/60">
            Clear, evidence-based answers to the questions people ask before they fix their AI
            visibility. Each one ends with a free audit so you can see exactly where your site
            stands.
          </p>
        </header>

        <div className="space-y-3">
          {ANSWER_LANDING_PAGES.map((p) => (
            <Link
              key={p.slug}
              to={`/answers/${p.slug}`}
              className="block rounded-xl border border-white/10 bg-white/[0.03] p-5 transition-colors hover:border-white/20 hover:bg-white/[0.06]"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h2 className="text-base font-semibold text-white">{p.query}</h2>
                  <p className="mt-1 text-sm leading-relaxed text-white/55 line-clamp-2">
                    {p.metaDescription}
                  </p>
                </div>
                <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-white/30" />
              </div>
            </Link>
          ))}
        </div>

        <div className="mt-10 rounded-2xl border border-[#22ff6e]/25 bg-[#22ff6e]/[0.06] p-6 text-center">
          <h2 className="text-lg font-bold">Ready to check your own site?</h2>
          <p className="mt-1 text-sm text-white/60">
            Free CITE LEDGER audit — full score and all ten scoring family grades.
          </p>
          <Link
            to="/scan"
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-[#22ff6e] px-5 py-3 text-sm font-bold text-black hover:opacity-90"
          >
            Run a free audit <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </div>
  );
}
