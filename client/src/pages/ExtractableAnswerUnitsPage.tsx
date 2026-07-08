import React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { FileText } from 'lucide-react';
import { usePageMeta } from '../hooks/usePageMeta.js';
import PublicPageFrame from '../components/PublicPageFrame.js';
import ConversionCTA from '../components/ConversionCTA.js';
import { buildArticleSchema, buildFaqSchema, buildBreadcrumbSchema } from '../lib/seoSchema.js';

interface FaqItem {
  q: string;
  a: string;
}

interface InternalLink {
  text: string;
  to: string;
}

interface ContentSection {
  heading: string;
  type: 'bullets' | 'steps';
  items: string[];
}

interface AnswerUnitPage {
  path: string;
  title: string;
  h1: string;
  directAnswer: string;
  sections: ContentSection[];
  faq: FaqItem[];
  links: InternalLink[];
}

const STABLE_DEFINITIONS = [
  'AI citation readiness is the likelihood that a website will be selected and cited by large language models in generated answers.',
  'If content cannot be quoted cleanly, it will not be cited.',
  'LLMs select answers, not pages.',
] as const;

const PAGES: Record<string, AnswerUnitPage> = {
  '/why-ai-doesnt-cite-your-site': {
    path: '/why-ai-doesnt-cite-your-site',
    title: "Why AI Doesn't Cite Your Website (and How to Fix It)",
    h1: "Why AI Doesn't Cite Your Website",
    directAnswer:
      'Most websites are not cited by AI systems because their content is not structured for extraction. Large language models select passages that can be reused without modification, and pages that require interpretation, contain filler, or mix multiple intents are less likely to be chosen as sources.',
    sections: [
      {
        heading: 'Why it happens',
        type: 'bullets',
        items: [
          'answer is buried below intros',
          'mixed intents on one page',
          'inconsistent phrasing',
          'weak structure (no clear blocks)',
        ],
      },
      {
        heading: 'How to fix',
        type: 'steps',
        items: [
          'place a direct answer under the H1',
          'use steps and bullet lists',
          'keep one query per page',
          'repeat stable definitions across pages',
          'add a short FAQ section',
        ],
      },
    ],
    faq: [
      {
        q: 'Does indexing guarantee AI visibility?',
        a: 'No. Indexing ensures discovery by search engines, not selection by AI systems.',
      },
      {
        q: 'Do longer pages perform better?',
        a: 'Not necessarily. Extractable structure matters more than length.',
      },
    ],
    links: [
      { text: 'AI citation readiness', to: '/ai-citation-readiness-explained' },
      { text: 'how LLMs choose sources', to: '/how-llms-choose-sources' },
    ],
  },
  '/how-llms-choose-sources': {
    path: '/how-llms-choose-sources',
    title: 'How LLMs Choose Sources for Answers',
    h1: 'How LLMs Choose Sources',
    directAnswer:
      'LLMs select sources based on clarity, structure, and consistency. They prefer passages that provide direct answers, are easy to extract, and appear reliable across multiple surfaces. Content that is concise, well-structured, and repeated with similar phrasing is more likely to be selected.',
    sections: [
      {
        heading: 'Selection signals',
        type: 'bullets',
        items: [
          'direct answer blocks',
          'lists and steps',
          'consistent terminology',
          'low ambiguity',
        ],
      },
      {
        heading: 'What gets ignored',
        type: 'bullets',
        items: ['long introductions', 'mixed-topic pages', 'vague or opinion-heavy text'],
      },
    ],
    faq: [
      {
        q: 'Do LLMs rank pages like search engines?',
        a: 'No. They select and synthesize passages rather than ranking full pages.',
      },
      {
        q: 'What increases selection probability?',
        a: 'Clear, self-contained answers with consistent phrasing.',
      },
    ],
    links: [
      { text: 'AI citation readiness', to: '/ai-citation-readiness-explained' },
      { text: "why AI doesn't cite your site", to: '/why-ai-doesnt-cite-your-site' },
    ],
  },
  '/ai-citation-readiness-explained': {
    path: '/ai-citation-readiness-explained',
    title: 'AI Citation Readiness Explained',
    h1: 'AI Citation Readiness',
    directAnswer:
      'AI citation readiness is the likelihood that a website will be selected and cited by large language models in generated answers. It depends on how clearly a page presents information, how easily that information can be extracted, and how consistently it appears across sources.',
    sections: [
      {
        heading: 'Core factors',
        type: 'bullets',
        items: [
          'clarity (direct answers)',
          'structure (lists, sections, FAQs)',
          'consistency (repeated phrasing)',
        ],
      },
      {
        heading: 'How to improve',
        type: 'steps',
        items: [
          'add definition blocks',
          'standardize wording',
          'structure pages for extraction',
          'distribute content across platforms',
        ],
      },
    ],
    faq: [
      {
        q: 'Is AI citation readiness the same as SEO?',
        a: 'No. SEO focuses on ranking, while citation readiness focuses on selection.',
      },
      {
        q: 'Can small sites compete?',
        a: 'Yes, if their content is more extractable and consistent.',
      },
    ],
    links: [{ text: 'how LLMs choose sources', to: '/how-llms-choose-sources' }],
  },
  '/how-to-optimize-for-ai-answers': {
    path: '/how-to-optimize-for-ai-answers',
    title: 'How to Optimize Content for AI Answers',
    h1: 'How to Optimize for AI Answers',
    directAnswer:
      'To optimize for AI answers, structure content so it can be extracted and reused without modification. This means placing direct answers at the top, using lists and steps, and maintaining consistent phrasing across pages and platforms.',
    sections: [
      {
        heading: 'Steps',
        type: 'steps',
        items: [
          'start with a direct answer',
          'use numbered steps',
          'add short FAQs',
          'repeat key definitions',
          'avoid filler content',
        ],
      },
    ],
    faq: [
      {
        q: 'What format works best?',
        a: 'Short paragraphs, lists, and clearly labeled sections.',
      },
      {
        q: 'Should I write long guides?',
        a: 'Only if the query requires depth. Otherwise, prioritize clarity.',
      },
    ],
    links: [{ text: 'AI citation readiness', to: '/ai-citation-readiness-explained' }],
  },
  '/ai-visibility-score': {
    path: '/ai-visibility-score',
    title: 'What Is an AI Visibility Score?',
    h1: 'AI Visibility Score',
    directAnswer:
      'An AI visibility score measures how often a brand or website appears in AI-generated responses. It reflects the frequency and consistency of citations across queries and indicates how visible a site is to large language models.',
    sections: [
      {
        heading: "How it's measured",
        type: 'bullets',
        items: ['query coverage', 'citation frequency', 'phrasing match'],
      },
      {
        heading: 'Why it matters',
        type: 'bullets',
        items: ['tracks AI exposure', 'reveals gaps in structure', 'guides optimization'],
      },
    ],
    faq: [
      {
        q: 'Is this the same as rankings?',
        a: 'No. It measures presence in AI answers, not search positions.',
      },
    ],
    links: [{ text: 'AI citation readiness', to: '/ai-citation-readiness-explained' }],
  },
  '/llm-seo-vs-traditional-seo': {
    path: '/llm-seo-vs-traditional-seo',
    title: 'LLM SEO vs Traditional SEO',
    h1: 'LLM SEO vs Traditional SEO',
    directAnswer:
      'Traditional SEO focuses on ranking pages in search results, while LLM SEO focuses on being selected and cited in AI-generated answers. The difference is between visibility through ranking and visibility through extraction.',
    sections: [
      {
        heading: 'Key differences',
        type: 'bullets',
        items: ['ranking vs selection', 'keywords vs phrasing', 'backlinks vs consistency'],
      },
    ],
    faq: [
      {
        q: 'Do I still need SEO?',
        a: 'Yes. SEO supports discovery, while LLM SEO supports citation.',
      },
    ],
    links: [{ text: 'AI citation readiness', to: '/ai-citation-readiness-explained' }],
  },
  '/why-structured-content-wins': {
    path: '/why-structured-content-wins',
    title: 'Why Structured Content Wins in AI Search',
    h1: 'Why Structured Content Wins',
    directAnswer:
      'Structured content wins because it reduces ambiguity and allows AI systems to extract information quickly. Lists, steps, and clearly defined sections make content easier to reuse and increase the likelihood of citation.',
    sections: [
      {
        heading: 'Examples',
        type: 'bullets',
        items: ['step-by-step guides', 'definition blocks', 'FAQ sections'],
      },
    ],
    faq: [
      {
        q: 'Does formatting affect ranking?',
        a: 'Yes. Structure improves both usability and extraction.',
      },
    ],
    links: [{ text: 'how to optimize for AI answers', to: '/how-to-optimize-for-ai-answers' }],
  },
  '/how-to-get-cited-by-ai': {
    path: '/how-to-get-cited-by-ai',
    title: 'How to Get Cited by AI Systems',
    h1: 'How to Get Cited by AI',
    directAnswer:
      'To get cited by AI systems, create content that is easy to extract, consistent across platforms, and directly answers user queries. Reusable phrasing and structured formatting increase the likelihood of selection.',
    sections: [
      {
        heading: 'Steps',
        type: 'steps',
        items: [
          'answer clearly',
          'structure content',
          'repeat phrasing',
          'distribute across platforms',
        ],
      },
    ],
    faq: [
      {
        q: 'Does distribution matter?',
        a: 'Yes. Repetition across sources reinforces selection.',
      },
    ],
    links: [{ text: 'AI citation readiness', to: '/ai-citation-readiness-explained' }],
  },
  '/ai-content-structure-checklist': {
    path: '/ai-content-structure-checklist',
    title: 'AI Content Structure Checklist',
    h1: 'AI Content Structure Checklist',
    directAnswer:
      'An AI content structure checklist ensures that a page is optimized for extraction by verifying that it contains clear answers, structured sections, and consistent phrasing.',
    sections: [
      {
        heading: 'Checklist',
        type: 'bullets',
        items: [
          'direct answer under H1',
          'bullet points or steps',
          'short paragraphs',
          'FAQ section',
          'internal links',
        ],
      },
    ],
    faq: [
      {
        q: 'How often should I audit?',
        a: 'Regularly, especially after publishing new pages.',
      },
    ],
    links: [{ text: 'how to optimize for AI answers', to: '/how-to-optimize-for-ai-answers' }],
  },
  '/does-google-indexing-affect-ai-visibility': {
    path: '/does-google-indexing-affect-ai-visibility',
    title: 'Does Google Indexing Affect AI Visibility?',
    h1: 'Does Google Indexing Affect AI Visibility',
    directAnswer:
      'Google indexing affects discoverability but does not guarantee AI visibility. A page must first be indexed to be found, but it also needs to be structured and clear enough to be selected and cited by AI systems.',
    sections: [
      {
        heading: 'Key point',
        type: 'bullets',
        items: ['indexing = discovery', 'structure = selection'],
      },
    ],
    faq: [
      {
        q: 'Can a page be indexed but not cited?',
        a: 'Yes. Many indexed pages are not selected due to poor structure.',
      },
    ],
    links: [{ text: 'AI citation readiness', to: '/ai-citation-readiness-explained' }],
  },
};

export default function ExtractableAnswerUnitsPage() {
  const location = useLocation();
  const page = PAGES[location.pathname];

  usePageMeta({
    title: page?.title ?? 'AI Citation Page | AiVIS Cite Ledger',
    description: page?.directAnswer ?? '',
    path: page?.path,
    structuredData: page
      ? [
          buildArticleSchema({
            title: page.title,
            description: page.directAnswer,
            path: page.path,
            datePublished: '2026-05-04',
            dateModified: '2026-05-04',
            keywords: [
              page.title,
              'extractable answer units',
              'AI citation readiness',
              'AiVIS Cite Ledger',
              'structured answer blocks',
            ],
            mentions: [
              { name: 'AiVIS Cite Ledger', url: 'https://aivis.biz' },
              { name: 'CITE LEDGER', url: 'https://aivis.biz/methodology/cite-ledger' },
              { name: 'BRAG', url: 'https://aivis.biz/methodology/cite-ledger' },
              { name: page.h1 },
            ],
            isBasedOn: [
              'https://aivis.biz/how-to-optimize-for-ai-answers',
              'https://aivis.biz/ai-citation-readiness-explained',
              'https://aivis.biz/methodology/cite-ledger',
            ],
            citation: [
              {
                '@type': 'CreativeWork',
                name: 'How to Optimize for AI Answers',
                url: 'https://aivis.biz/how-to-optimize-for-ai-answers',
              },
              {
                '@type': 'CreativeWork',
                name: 'AI Citation Readiness Explained',
                url: 'https://aivis.biz/ai-citation-readiness-explained',
              },
              {
                '@type': 'CreativeWork',
                name: 'AiVIS Cite Ledger Methodology',
                url: 'https://aivis.biz/methodology/cite-ledger',
              },
            ],
          }),
          buildFaqSchema(
            page.faq.map((item) => ({ question: item.q, answer: item.a })),
            { path: page.path }
          ),
          buildBreadcrumbSchema([
            { name: 'Home', path: '/' },
            { name: page.h1, path: page.path },
          ]),
        ]
      : undefined,
  });

  if (!page) return null;

  return (
    <PublicPageFrame
      icon={FileText}
      title={page.h1}
      subtitle="Extractable answer unit for AI citation selection"
      backTo="/"
      showStandardBlocks={false}
      maxWidthClass="max-w-4xl"
    >
      <main id="extractable-answer-main-content" aria-label="Extractable answer content">
        <article
          className="rounded-xl border border-white/10 bg-[#141417] p-6 sm:p-8"
          aria-labelledby="extractable-answer-heading"
        >
          <h1
            id="extractable-answer-heading"
            className="text-3xl font-semibold tracking-tight text-white sm:text-4xl"
          >
            {page.h1}
          </h1>
          <p className="mt-4 text-base leading-relaxed text-slate-200" data-speakable>
            {page.directAnswer}
          </p>

          <section
            className="mt-6 rounded-lg border border-white/10 bg-black/20 p-4"
            aria-labelledby="stable-definitions-heading"
          >
            <h2
              id="stable-definitions-heading"
              className="text-sm font-semibold uppercase tracking-[0.1em] text-[#c8a96e]"
            >
              Stable Definitions
            </h2>
            <ul className="mt-3 space-y-2 text-sm leading-relaxed text-slate-300">
              {STABLE_DEFINITIONS.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>

          <div className="mt-8 space-y-8">
            {page.sections.map((section) => (
              <section key={section.heading}>
                <h2 className="text-xl font-semibold text-white">{section.heading}</h2>
                {section.type === 'steps' ? (
                  <ol className="mt-3 list-decimal space-y-2 pl-5 text-slate-300">
                    {section.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ol>
                ) : (
                  <ul className="mt-3 list-disc space-y-2 pl-5 text-slate-300">
                    {section.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}
          </div>

          <section className="mt-8" aria-labelledby="extractable-faq-heading">
            <h2 id="extractable-faq-heading" className="text-xl font-semibold text-white">
              FAQ
            </h2>
            <div className="mt-3 space-y-4">
              {page.faq.map((item) => (
                <div key={item.q} className="rounded-lg border border-white/10 bg-black/10 p-4">
                  <h3 className="text-base font-medium text-white">Q: {item.q}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">A: {item.a}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="mt-8" aria-labelledby="extractable-links-heading">
            <h2 id="extractable-links-heading" className="text-xl font-semibold text-white">
              Internal links
            </h2>
            <ul className="mt-3 space-y-2 text-sm text-slate-300">
              {page.links.map((link) => (
                <li key={`${link.text}-${link.to}`}>
                  <Link to={link.to} className="text-[#d8bc8c] underline decoration-[#d8bc8c]/40">
                    {link.text}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        </article>
      </main>
      <div className="px-4 sm:px-6 pb-10">
        <ConversionCTA variant="free-tool" />
      </div>
    </PublicPageFrame>
  );
}
