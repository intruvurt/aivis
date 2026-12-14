/**
 * Answer-landing page content — programmatic SEO for high-intent AI-visibility
 * queries that people search BEFORE they know AiVIS exists.
 *
 * Each entry is answer-first: the H1 restates the query, the lead block answers
 * it in ≤60 words (snippet-extractable), then sections expand. Every page ends
 * with a free-scan CTA. Content is honest and non-fabricated — no invented stats.
 *
 * Routed at /answers/:slug and listed in the sitemap.
 */

export interface AnswerSection {
  heading: string;
  /** Paragraphs — plain strings, rendered as <p> */
  body: string[];
  /** Optional ordered list rendered after the body */
  steps?: string[];
}

export interface AnswerLandingEntry {
  slug: string;
  /** Targeted query, used in <title> and H1 */
  query: string;
  metaTitle: string; // ≤60 chars ideally
  metaDescription: string; // 150-160 chars
  /** Answer-first lead block — the direct answer, ≤60 words */
  lead: string;
  sections: AnswerSection[];
  faq: Array<{ question: string; answer: string }>;
  /** Related slugs for internal linking */
  related: string[];
  /** Keyword for the page (single canonical phrase) */
  keyword: string;
}

export const ANSWER_LANDING_PAGES: AnswerLandingEntry[] = [
  {
    slug: 'why-is-my-site-not-cited-by-chatgpt',
    query: 'Why is my site not cited by ChatGPT?',
    keyword: 'why is my site not cited by ChatGPT',
    metaTitle: 'Why ChatGPT Won’t Cite Your Site (And How to Fix It)',
    metaDescription:
      'ChatGPT skips most sites because they lack the structural signals it needs to extract and trust content. Here are the real reasons and how to fix each one.',
    lead: 'ChatGPT does not cite your site because it cannot confidently extract a self-contained answer, confirm your entity identity, or verify the claim against structured data. Ranking on Google is not enough — AI answer engines reward extractable, evidence-backed, schema-declared content, not keyword volume.',
    sections: [
      {
        heading: 'The four reasons ChatGPT skips a source',
        body: [
          'When ChatGPT (with browsing) builds an answer, it discards far more pages than it cites. A page is usually skipped for one of these reasons:',
        ],
        steps: [
          'No machine-readable identity — missing or malformed JSON-LD means ChatGPT must guess who you are, and often guesses wrong or omits you.',
          'The answer is buried — if the relevant fact is not in the first few hundred words or a clearly bounded block, extraction confidence drops.',
          'Thin or narrative content — when a competing source states the same fact with more specificity and evidence, the denser source wins.',
          'Weak trust signals — no author, no dates, no sources, or a crawler block at robots.txt level removes the page from consideration entirely.',
        ],
      },
      {
        heading: 'How to check what ChatGPT actually sees',
        body: [
          'You cannot ask ChatGPT directly why it ignored you — no answer engine exposes its retrieval ranking. What you can do is audit the observable page state that drives those decisions: schema validity, entity clarity, answer-block structure, heading hierarchy, and crawler access.',
          'A CITE LEDGER audit scores all ten of these families against your live page and shows exactly which one is blocking citation, with the evidence behind each finding.',
        ],
      },
    ],
    faq: [
      {
        question: 'Does ranking on Google mean ChatGPT will cite me?',
        answer:
          'No. A page can rank #1 on Google and never be cited by ChatGPT. Google ranking optimizes for keyword relevance and links; AI citation depends on extractability, entity clarity, and structured evidence — different signals entirely.',
      },
      {
        question: 'How do I know which fix matters most for my site?',
        answer:
          'Run an audit that scores each dimension separately. The lowest-scoring dimension is usually the binding constraint — fixing it moves the composite score the most.',
      },
      {
        question: 'How long until ChatGPT cites me after fixing the issues?',
        answer:
          'It depends on recrawl frequency and query competition. Structural fixes (schema, headings, answer blocks) take effect as soon as the page is re-fetched; entity and authority signals build over a longer window.',
      },
    ],
    related: [
      'how-to-get-cited-by-perplexity',
      'structured-data-for-ai-answer-engines',
      'ai-seo-audit-tool',
    ],
  },
  {
    slug: 'how-to-get-cited-by-perplexity',
    query: 'How to get cited by Perplexity',
    keyword: 'how to get cited by Perplexity',
    metaTitle: 'How to Get Cited by Perplexity: A Structural Checklist',
    metaDescription:
      'Perplexity cites sources it can retrieve, parse, and trust on live search. Here is the structural checklist that increases your odds of being cited.',
    lead: 'To get cited by Perplexity, your page must be retrievable on live search, answer the query in a bounded block near the top, and carry trust signals Perplexity can verify. Perplexity favors semantically relevant, evidence-dense sources over keyword-stuffed pages and includes inline source-domain grounding.',
    sections: [
      {
        heading: 'The Perplexity citation checklist',
        body: [
          'Perplexity synthesizes answers from live retrieval and grounds them with inline source links. To be one of those sources:',
        ],
        steps: [
          'Answer the query in the first section — Perplexity prefers sources that resolve the question near the opening, not after a long preamble.',
          'Increase factual density — specific, dated, sourced claims outcompete vague summaries.',
          'Declare your entity — JSON-LD Organization/Article schema tells Perplexity who and what the page is about.',
          'Keep the page parseable — server-rendered, fast-loading HTML beats JavaScript-dependent content that resolves slowly.',
          'Earn topical authority — a focused page on a single question outranks a sprawling page that mentions it in passing.',
        ],
      },
      {
        heading: 'What Perplexity does NOT reward',
        body: [
          'Keyword repetition, thin affiliate-style pages, and content that delays the answer all reduce citation probability. Perplexity’s retrieval is semantic — it matches meaning, not exact keywords — so writing for a phrase rather than for the underlying question is counterproductive.',
        ],
      },
    ],
    faq: [
      {
        question: 'Does Perplexity use the same signals as Google?',
        answer:
          'Partly. Both value authority and relevance, but Perplexity weights answer-proximity, factual density, and parseability more heavily because it synthesizes a direct answer rather than returning ten blue links.',
      },
      {
        question: 'Can I see whether Perplexity would cite my page?',
        answer:
          'You can audit the structural signals Perplexity depends on — answer-block placement, schema, factual density, parseability — and get a readiness score per dimension, which is what a CITE LEDGER audit measures.',
      },
    ],
    related: [
      'why-is-my-site-not-cited-by-chatgpt',
      'chatgpt-citation-checker',
      'structured-data-for-ai-answer-engines',
    ],
  },
  {
    slug: 'ai-seo-audit-tool',
    query: 'What is an AI SEO audit tool?',
    keyword: 'AI SEO audit tool',
    metaTitle: 'AI SEO Audit Tool: What It Checks and Why It Matters',
    metaDescription:
      'An AI SEO audit tool measures whether AI answer engines can read, trust, and cite your site — not just whether you rank on Google. Here is what it analyzes.',
    lead: 'An AI SEO audit tool measures how well AI answer engines like ChatGPT, Perplexity, Claude, and Google AI can extract, trust, and cite your content. Unlike a traditional SEO audit that checks keyword ranking and backlinks, an AI SEO audit scores citation-readiness: schema, entity clarity, answer structure, and evidence signals.',
    sections: [
      {
        heading: 'What an AI SEO audit checks that traditional SEO does not',
        body: [
          'Traditional SEO audits and AI visibility audits overlap on technical health but diverge on what drives results:',
        ],
        steps: [
          'Entity clarity — can an AI confidently identify who you are from the page alone?',
          'Answer extractability — are key facts in bounded, quotable blocks?',
          'Evidence density — are claims dated, sourced, and verifiable?',
          'Schema coverage — is the page’s identity and intent machine-declared in JSON-LD?',
          'Crawler access for AI bots — GPTBot, ClaudeBot, PerplexityBot, Google-Extended specifically.',
        ],
      },
      {
        heading: 'Why this is now a separate discipline',
        body: [
          'AI answer engines do not rank pages — they extract fragments and synthesize an answer, then optionally cite the sources. A page can rank #1 on Google and contribute nothing to an AI answer. As more search shifts to answer engines, citation-readiness becomes a distinct, measurable thing that traditional SEO tools do not evaluate.',
        ],
      },
    ],
    faq: [
      {
        question: 'Is an AI SEO audit a replacement for a normal SEO audit?',
        answer:
          'No — it is complementary. Traditional SEO still drives organic ranking; an AI SEO audit covers the additional citation-readiness signals that answer engines depend on. The strongest sites score well on both.',
      },
      {
        question: 'What does a good AI visibility score look like?',
        answer:
          'On the CITE LEDGER 0-100 scale, 70+ indicates citation-ready structure across the ten weighted scoring families. Below 50 usually means structural barriers are preventing extraction.',
      },
    ],
    related: ['why-is-my-site-not-cited-by-chatgpt', 'chatgpt-citation-checker', 'llms-txt-guide'],
  },
  {
    slug: 'structured-data-for-ai-answer-engines',
    query: 'Structured data for AI answer engines',
    keyword: 'structured data for AI answer engines',
    metaTitle: 'Structured Data for AI Answer Engines: A Practical Guide',
    metaDescription:
      'Which schema.org types actually help AI answer engines understand and cite your content — and how to implement them for maximum citation readiness.',
    lead: 'Structured data (JSON-LD schema) gives AI answer engines a machine-readable declaration of what a page is, who published it, and how its facts connect. The highest-impact types for AI citation are Organization, Article/TechArticle, FAQPage, and Product, with sameAs links anchoring your entity to known registries.',
    sections: [
      {
        heading: 'The schema types that move the needle',
        body: ['Not all schema is equally useful for AI citation. Prioritize in this order:'],
        steps: [
          'Organization + sameAs — anchors your brand entity to Wikidata, LinkedIn, Crunchbase, and other registries AI models trust.',
          'Article / TechArticle — declares authorship, publish/modified dates, and topic, which feed trust and freshness signals.',
          'FAQPage — maps question-answer pairs directly to the query intent answer engines resolve.',
          'Product / SoftwareApplication — for commercial pages, declares offers, ratings, and category.',
          'BreadcrumbList — clarifies site structure and topical hierarchy.',
        ],
      },
      {
        heading: 'Common schema mistakes that waste the effort',
        body: [
          'A reference to schema.org in a meta field is not implemented schema. Schema must be valid JSON-LD in a script block, server-rendered so crawlers see it without executing JavaScript, and internally consistent (matching @id anchors across types). A single malformed block can invalidate the whole graph.',
        ],
      },
    ],
    faq: [
      {
        question: 'Does adding schema guarantee AI citation?',
        answer:
          'No — schema is necessary but not sufficient. It removes the entity-ambiguity blocker, but the content still needs extractable answers and evidence density to be cited.',
      },
      {
        question: 'Should schema be server-rendered?',
        answer:
          'Yes. If JSON-LD is injected only by client-side JavaScript, many AI crawlers that do not execute JS will never see it. Server-render or prerender the schema into the initial HTML.',
      },
    ],
    related: ['ai-seo-audit-tool', 'why-is-my-site-not-cited-by-chatgpt', 'llms-txt-guide'],
  },
  {
    slug: 'llms-txt-guide',
    query: 'What is llms.txt and do I need it?',
    keyword: 'llms.txt guide',
    metaTitle: 'llms.txt Guide: What It Is and How to Write One',
    metaDescription:
      'llms.txt is a proposed standard for guiding AI crawlers to your most important content. Here is what it does, how to write one, and whether it helps citation.',
    lead: 'llms.txt is a plain-text file at your site root that guides AI crawlers and language models to your most important, citation-worthy content — similar in spirit to robots.txt but oriented toward LLM retrieval rather than blocking. It does not guarantee citation, but it can route models toward authoritative pages and away from boilerplate.',
    sections: [
      {
        heading: 'What goes in an llms.txt file',
        body: ['A useful llms.txt is concise and points to your highest-value content:'],
        steps: [
          'A short description of what your site/organization is.',
          'Links to your most authoritative, answer-dense pages with one-line descriptions.',
          'Optional guidance on which pages are canonical when conflicting information exists elsewhere.',
          'Contact or attribution preferences.',
        ],
      },
      {
        heading: 'Does llms.txt actually help?',
        body: [
          'Adoption by major answer engines is still emerging, so treat llms.txt as a low-cost, forward-looking signal rather than a guaranteed lever. Its real value today is as one part of a broader technical-trust posture — alongside clean robots.txt rules for AI bots, a valid sitemap, and server-rendered schema. On its own it will not make a thin page citable.',
        ],
      },
    ],
    faq: [
      {
        question: 'Is llms.txt the same as robots.txt?',
        answer:
          'No. robots.txt controls crawler access (allow/disallow); llms.txt is a content-guidance file pointing models to your best pages. They are complementary — robots.txt should still explicitly allow the AI bots you want citing you.',
      },
      {
        question: 'Where does llms.txt go?',
        answer:
          'At your domain root, served as text/plain: https://yoursite.com/llms.txt — the same location convention as robots.txt.',
      },
    ],
    related: [
      'structured-data-for-ai-answer-engines',
      'ai-seo-audit-tool',
      'why-is-my-site-not-cited-by-chatgpt',
    ],
  },
  {
    slug: 'chatgpt-citation-checker',
    query: 'ChatGPT citation checker',
    keyword: 'ChatGPT citation checker',
    metaTitle: 'ChatGPT Citation Checker: Test If AI Can Cite Your Site',
    metaDescription:
      'A ChatGPT citation checker audits whether your page has the structural signals ChatGPT needs to extract, trust, and cite it. Run a free check in under a minute.',
    lead: 'A ChatGPT citation checker analyzes whether your page carries the signals ChatGPT relies on to cite a source: extractable answer blocks, valid schema, clear entity identity, and AI-crawler access. Because no answer engine exposes its citation ranking publicly, a checker measures the observable page state that drives those decisions rather than querying ChatGPT directly.',
    sections: [
      {
        heading: 'What a citation checker can and cannot tell you',
        body: [
          'It can tell you, with evidence, which structural signals are present or missing on your page — schema validity, answer-block placement, heading hierarchy, entity clarity, crawler access, and content depth. Those are the factors that determine extractability and trust.',
          'It cannot tell you the exact moment ChatGPT will cite you, because citation also depends on query competition and the model’s live retrieval set, which no external tool can observe. Honest tools measure readiness, not a guaranteed outcome.',
        ],
      },
      {
        heading: 'How to use the result',
        body: [
          'Treat the per-dimension scores as a prioritized fix list. Start with the lowest-scoring dimension — it is usually the binding constraint — then re-check after each change to confirm the score moved.',
        ],
      },
    ],
    faq: [
      {
        question: 'Is the check free?',
        answer:
          'Yes — you can run a full citation-readiness audit with a 0-100 score and all ten family scores for free, no account required for the first audit.',
      },
      {
        question: 'Does the checker actually query ChatGPT?',
        answer:
          'It audits the structural signals ChatGPT depends on. Higher tiers additionally run first-party citation probes against the real engines to measure mention rates, but the core readiness score is based on observable page evidence.',
      },
    ],
    related: [
      'why-is-my-site-not-cited-by-chatgpt',
      'ai-seo-audit-tool',
      'how-to-get-cited-by-perplexity',
    ],
  },
];

export function getAnswerLandingBySlug(slug: string): AnswerLandingEntry | undefined {
  return ANSWER_LANDING_PAGES.find((p) => p.slug === slug);
}

export const ANSWER_LANDING_SLUGS = ANSWER_LANDING_PAGES.map((p) => p.slug);
