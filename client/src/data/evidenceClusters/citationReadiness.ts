import type { EvidencePage } from './types.js';

export const citationReadinessPages: EvidencePage[] = [
  /* ── PILLAR (core) ─────────────────────────────────────────────────────── */
  {
    slug: 'what-is-citation-readiness',
    cluster: 'citation-readiness',
    pillar: 'core',
    title: 'What is Citation Readiness? The Guide to How AI Engines Cite You',
    metaTitle: 'Citation Readiness Explained | AiVIS Cite Ledger',
    metaDescription:
      'Citation readiness is the measurable gap between what your content says and what AI engines report about you. This guide explains the diagnostic framework.',
    gapStatement:
      'Most brands assume AI will cite them if their SEO is good. The evidence shows AI citation and search ranking are independent systems.',
    hook: 'Citation readiness is not an SEO score. It is a structural measurement, the degree to which your content can be parsed, attributed, and reproduced by AI answer engines without hallucination or omission. This guide explains the evidence-based diagnostic framework AiVIS Cite Ledger uses to close that gap.',
    evidenceGaps: [
      {
        aiState: 'AI answer includes brand name but attributes wrong product category',
        correctState: 'Brand entity correctly classified under the right product type',
        fix: 'Add Organization + Product JSON-LD with explicit category fields to homepage and product pages',
      },
      {
        aiState: 'AI answer cites a competitor for a capability your brand owns',
        correctState: 'Your content is the authoritative source for that capability',
        fix: 'Create a dedicated, linkable page for that capability with claim-backed evidence sections',
      },
      {
        aiState: 'AI answers about your brand include outdated pricing or features',
        correctState: 'Current product facts appear consistently across AI responses',
        fix: 'Publish a machine-readable changelog and ensure structured data uses dateModified',
      },
    ],
    sections: [
      {
        heading: 'The Citation Readiness Framework',
        content: [
          'Citation readiness measures three dimensions: structural parsability (can AI extract your content?), entity clarity (does AI know what you are?), and claim verifiability (can AI trace your claims to evidence?).',
          'A site can rank #1 in search and score near-zero on citation readiness. The signals are different. Search rewards content volume and backlink authority. AI citation rewards entity precision, structured data completeness, and traceable claims.',
          'AiVIS Cite Ledger measures all three dimensions in a single scan and produces a 0–100 citation readiness score with gap-specific remediation steps.',
        ],
      },
      {
        heading: 'Why AI Engines Skip Well-Ranked Sites',
        content: [
          "AI answer engines do not crawl in real-time for most queries. They synthesize from pre-training data and retrieval augmentation. If your structured data was missing during training, you are not in the model's mental model of your category.",
          'Even with retrieval-augmented generation (RAG), your content must pass machine-readability gates: robots.txt must allow AI crawlers, structured data must be present, and your entity description must be unambiguous.',
          'The diagnostic step most brands skip: testing the AI directly. Ask five different AI systems to describe your brand. Document every incorrect, missing, or hallucinated claim. That gap is your citation remediation target.',
        ],
      },
      {
        heading: 'Citation Readiness vs. SEO: Key Differences',
        content: [
          'Search engines rank pages. AI answer engines cite entities. The distinction matters because your page may rank for a keyword while your entity remains miscategorised or invisible inside the AI model.',
          'SEO optimises for keyword frequency, backlink count, and click-through rate. Citation readiness optimises for entity definition, claim attribution, and structured data completeness.',
          'Both matter, but the remediation paths are different. Citation readiness gaps require structural fixes (schema, llms.txt, entity disambiguation) rather than content volume increases.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What is a citation readiness score?',
        answer:
          'AiVIS Cite Ledger produces a 0–100 score measuring structural parsability, entity clarity, and claim verifiability across 30+ signals. Anything below 60 indicates material citation risk.',
      },
      {
        question: 'Does good SEO mean good citation readiness?',
        answer:
          'No. Search ranking and AI citation measure different signals. A site can rank page 1 for a target keyword while being invisible or misrepresented inside AI answer engines.',
      },
      {
        question: 'How long does it take to improve citation readiness?',
        answer:
          'Structural fixes like JSON-LD and llms.txt can be deployed in hours. Entity re-training in AI models typically takes weeks to months as models update their retrieval indexes.',
      },
      {
        question: 'Which AI engines does AiVIS Cite Ledger test for citation?',
        answer:
          'AiVIS Cite Ledger tests citation presence across ChatGPT, Claude, Perplexity, and Gemini. Each engine has different retrieval behaviour, a presence gap on one may not appear on another.',
      },
    ],
    internalLinks: [
      { label: 'Run a citation readiness scan', to: '/' },
      { label: 'Schema vs. semantic markup', to: '/citation-readiness/schema-vs-semantic-markup' },
      { label: 'Anatomy of an AI-ready FAQ block', to: '/citation-readiness/ai-ready-faq-block' },
      { label: 'Why AI hallucinations happen', to: '/citation-readiness/ai-hallucination-audit' },
    ],
    ctaText: 'Run your citation readiness scan',
    ctaLink: '/',
  },

  /* ── SUBTOPIC 1 ─────────────────────────────────────────────────────────── */
  {
    slug: 'data-structure-for-ai-citation',
    cluster: 'citation-readiness',
    pillar: 'subtopic',
    title: 'How to Structure Your Data for AI Citation',
    metaTitle: 'Data Structuring for AI Citation | AiVIS Cite Ledger',
    metaDescription:
      'AI engines cite structured content. This guide shows exactly how to organise HTML, schema, and entity data so AI systems can extract and attribute your claims.',
    gapStatement:
      'Unstructured prose produces untraceable citations. AI engines attribute structured claims, not paragraphs.',
    hook: 'AI models prefer content that removes ambiguity from extraction. Every claim without a named entity, every fact without a date, and every capability without a defined scope is a citation leak. This guide closes those leaks systematically.',
    evidenceGaps: [
      {
        aiState: 'AI summarises your page as generic capability without attribution',
        correctState: 'AI attributes specific named features to your brand entity',
        fix: 'Add JSON-LD with specific Product/SoftwareApplication schema including featureList and applicationCategory',
      },
      {
        aiState: 'AI cites your content with no publication date or author',
        correctState: 'Citations include datePublished and author attribution',
        fix: 'Add Article schema with author, datePublished, and dateModified on every editorial page',
      },
    ],
    sections: [
      {
        heading: 'The Three Extraction Layers',
        content: [
          'AI models parse content through three layers: HTML structure (headings, lists, tables), inline semantic markup (schema.org microdata), and out-of-band structured data (JSON-LD in the document head).',
          'JSON-LD is the most reliable layer because it is separate from presentation HTML. It cannot be corrupted by CSS class changes, A/B tests, or frontend rendering issues.',
          'Structure your most important claims in JSON-LD first, then reinforce them with HTML heading hierarchy. Avoid burying key claims in unstructured prose paragraphs.',
        ],
      },
      {
        heading: 'Entity-First Writing',
        content: [
          "Write claims at the entity level, not the keyword level. Instead of 'our tool helps with AI visibility', write 'AiVIS Cite Ledger measures citation readiness across ChatGPT, Claude, Perplexity, and Gemini'.",
          'Every claim should answer: WHO makes this claim? WHAT exactly is claimed? WHEN was this true? WHERE does this apply? Entity-first writing produces citable content.',
          'Use definition lists, comparison tables, and claim-evidence pairs throughout key pages. AI models extract these structures reliably because they have clear semantic boundaries.',
        ],
      },
      {
        heading: 'Common Structuring Errors',
        content: [
          'Claim burying: key differentiators mentioned once in body text, never in headings or structured data. AI models assign low salience to single-mention claims.',
          'Entity ambiguity: using your brand name inconsistently (AiVIS Cite Ledger, AiVIS, aivis.biz) creates separate, competing entities in AI model memory.',
          'Date gaps: undated content is treated as potentially stale by AI retrieval systems. Add dateModified to every page.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Does content format affect AI citation?',
        answer:
          'Yes. Structured formats, definition lists, comparison tables, FAQ blocks, numbered steps, are extracted more reliably by AI models than unstructured prose.',
      },
      {
        question: 'Should I use JSON-LD or Microdata?',
        answer:
          'JSON-LD. It is easier to maintain, cannot be broken by HTML changes, and is the format preferred by Google and AI crawlers including GPTBot and ClaudeBot.',
      },
      {
        question: 'How many JSON-LD types should a page include?',
        answer:
          'A content page typically needs: Organization (all pages), Article or WebPage, BreadcrumbList, and FAQPage (if the page has Q&A content). Avoid stacking unrelated types.',
      },
    ],
    internalLinks: [
      { label: 'Schema vs. semantic markup', to: '/citation-readiness/schema-vs-semantic-markup' },
      {
        label: 'What is citation readiness?',
        to: '/citation-readiness/what-is-citation-readiness',
      },
      { label: 'AI-ready FAQ block anatomy', to: '/citation-readiness/ai-ready-faq-block' },
    ],
    ctaText: 'Scan your data structure',
    ctaLink: '/',
  },

  /* ── SUBTOPIC 2 ─────────────────────────────────────────────────────────── */
  {
    slug: 'schema-vs-semantic-markup',
    cluster: 'citation-readiness',
    pillar: 'subtopic',
    title: 'Schema.org vs Semantic HTML: What AI Engines Actually Use',
    metaTitle: 'Schema.org vs Semantic Markup for AI Citation | AiVIS Cite Ledger',
    metaDescription:
      'Schema.org JSON-LD and semantic HTML serve different AI parsing layers. This guide explains what each layer does and which gaps each one closes.',
    gapStatement:
      'Many sites have semantic HTML but no structured data, or structured data with no semantic reinforcement. Either gap costs citations.',
    hook: 'Schema.org and semantic HTML are not substitutes. They operate at different parsing layers. Understanding which layer closes which gap is the difference between a 40 and an 80 citation readiness score.',
    evidenceGaps: [
      {
        aiState: 'AI reads correct content but attributes it to wrong entity',
        correctState: 'Entity attribution is unambiguous in both layers',
        fix: 'Add Organization JSON-LD with sameAs links to Wikipedia, Wikidata, and Crunchbase',
      },
      {
        aiState: 'AI correctly cites site for one topic but ignores primary capability',
        correctState: 'Primary capability is the dominant entity signal on key pages',
        fix: 'Ensure H1 + primary JSON-LD type align on every product/service page',
      },
    ],
    sections: [
      {
        heading: 'What Semantic HTML Provides',
        content: [
          'Semantic HTML (article, section, h1–h6, figure, nav, aside) gives AI parsers a document outline. It signals what content is primary, what is navigational, and what is supplementary.',
          'A well-structured heading hierarchy lets AI models extract the topic hierarchy of your page without executing JavaScript. This matters for models with render-limited crawlers.',
          "Semantic HTML is the foundation, but it cannot carry entity-level claims. It can say 'this is a heading', but not 'this heading belongs to entity X, published on date Y, by author Z'.",
        ],
      },
      {
        heading: 'What Schema.org JSON-LD Provides',
        content: [
          'JSON-LD carries entity-level claims in a machine-readable format that is independent of your visual HTML. It answers: what type of entity is this page about, who created it, when was it published, and what does it claim?',
          'The critical types for AI citation: Organization (entity identity), Article (editorial attribution), FAQPage (extractable Q&A), BreadcrumbList (context hierarchy), and SoftwareApplication (product description).',
          'JSON-LD is consumed before page rendering in most AI crawl pipelines. If your JSON-LD is missing or malformed, the crawler may not wait for JavaScript to render your semantic HTML.',
        ],
      },
      {
        heading: 'The Two-Layer Strategy',
        content: [
          'Layer 1: Semantic HTML gives AI parsers a reliable content outline. Use h1 for the single primary claim, h2 for major supporting claims, h3 for sub-points. Every page should have exactly one h1.',
          'Layer 2: JSON-LD carries entity attribution. Every page needs Organization (always), plus the type appropriate to its content: Article, FAQPage, Product, or Service.',
          "Inconsistency between layers is a citation risk. If your h1 says 'AI Visibility Tool' but your JSON-LD SoftwareApplication lists a different applicationCategory, AI models receive conflicting signals.",
        ],
      },
    ],
    faqs: [
      {
        question: 'Can I rely on semantic HTML alone for AI citation?',
        answer:
          'Semantic HTML improves parsing reliability but cannot carry entity attribution. Without JSON-LD, AI models cannot reliably identify who made a claim or what entity a page belongs to.',
      },
      {
        question: 'Does schema.org affect SEO and AI citation differently?',
        answer:
          'Yes. For SEO, rich snippet eligibility is the primary benefit. For AI citation, entity identity and claim attribution are the primary benefits. Both matter, address both layers.',
      },
      {
        question: 'What happens if my JSON-LD and HTML content conflict?',
        answer:
          'AI models flag conflicting signals as low-confidence. They may cite neither layer, or default to the HTML content and ignore the JSON-LD. Consistency between layers is mandatory.',
      },
    ],
    internalLinks: [
      {
        label: 'Data structure for AI citation',
        to: '/citation-readiness/data-structure-for-ai-citation',
      },
      { label: 'AI-ready FAQ block anatomy', to: '/citation-readiness/ai-ready-faq-block' },
      { label: 'Entity mapping framework', to: '/authority-signals/entity-mapping-framework' },
    ],
    ctaText: 'Test your schema coverage',
    ctaLink: '/',
  },

  /* ── SUBTOPIC 3 ─────────────────────────────────────────────────────────── */
  {
    slug: 'ai-ready-faq-block',
    cluster: 'citation-readiness',
    pillar: 'subtopic',
    title: 'Anatomy of an AI-Ready FAQ Block',
    metaTitle: 'AI-Ready FAQ Block Design | AiVIS Cite Ledger',
    metaDescription:
      'FAQ blocks with FAQPage JSON-LD are the single highest-yield citation signal available. This guide shows exactly how to build one that AI engines extract reliably.',
    gapStatement:
      'Most FAQ sections are designed for human readers. An AI-ready FAQ is designed for machine extraction, the structure and vocabulary must match AI query patterns.',
    hook: 'FAQPage schema is consistently one of the strongest citation signals in the AiVIS Cite Ledger scoring model. An FAQ block built for AI extraction can close a 15–25 point citation readiness gap in a single deployment. This is the anatomy of one that works.',
    evidenceGaps: [
      {
        aiState: 'AI answers questions about your category but cites generic sources',
        correctState: 'AI cites your FAQ as the authoritative answer to specific questions',
        fix: 'Match FAQ question wording to natural-language AI query patterns, not keyword phrases',
      },
      {
        aiState: 'FAQ schema is present but AI extracts partial or truncated answers',
        correctState: 'Every FAQ answer is complete and self-contained without page context',
        fix: "Rewrite answers to be standalone: no pronouns referring to other content, no 'as mentioned above'",
      },
    ],
    sections: [
      {
        heading: 'Question Design for AI Extraction',
        content: [
          'AI models generate answers by matching their internal query patterns to your FAQ question text. Questions must be phrased as a user would ask them to an AI assistant, not as keyword-optimised headers.',
          "Strong AI-ready question format: 'What is [concept] and how does it work?' or 'Why does [problem] happen and how do I fix it?'. Weak format: '[Keyword] guide' or '[Topic] explained'.",
          'Test your FAQ questions by typing them directly into ChatGPT, Claude, or Perplexity. If the AI answers confidently without citing you, your question wording matches AI query patterns but your content has low authority. If the AI hallucinates, you have a citation gap that FAQ schema can close.',
        ],
      },
      {
        heading: 'Answer Design for Self-Contained Extraction',
        content: [
          "Every FAQ answer must be a complete, standalone response. AI engines extract individual question-answer pairs without the surrounding page context. 'See the section above' breaks extraction.",
          'Keep answers between 40 and 120 words. Shorter answers may be too thin for confident attribution. Longer answers get truncated by AI summarisation. The ideal is a single precise paragraph.',
          'Include the entity name (your brand or product) in at least one answer per FAQ block. This creates an explicit entity-claim association inside the extracted pair.',
        ],
      },
      {
        heading: 'FAQPage JSON-LD Implementation',
        content: [
          'Every FAQ block must have a corresponding FAQPage JSON-LD block in the document head. The mainEntity array should mirror the visible questions exactly, no differences between what users see and what the schema declares.',
          "Validate your FAQPage schema with Google's Rich Results Test. Invalid schema may be parsed but not trusted by AI systems that use Google's validation signals.",
          'Place the FAQPage schema last in your JSON-LD stack (after Organization and Article types). Some parsers process JSON-LD blocks sequentially; placing entity-identity schemas first improves attribution accuracy.',
        ],
      },
    ],
    faqs: [
      {
        question: 'How many FAQs should be on a page for AI citation?',
        answer:
          'Between 4 and 8. Below 4, the FAQ block has low signal density. Above 8, AI summarisation begins to dilute which pairs get extracted. Prioritise the highest-intent questions.',
      },
      {
        question: 'Should FAQ answers be short or long?',
        answer:
          '40–120 words per answer. Long enough to stand alone without context. Short enough to be extracted without summarisation loss. Single-paragraph format is optimal.',
      },
      {
        question: 'Does FAQ schema help on product pages or just blog posts?',
        answer:
          "Both. Product FAQs addressing common purchase-decision questions ('Does it integrate with X?', 'What's included in the trial?') are highly extractable by AI buying-intent queries.",
      },
    ],
    internalLinks: [
      { label: 'Schema vs. semantic markup', to: '/citation-readiness/schema-vs-semantic-markup' },
      { label: 'Why AI hallucinations happen', to: '/citation-readiness/ai-hallucination-audit' },
      {
        label: 'What is citation readiness?',
        to: '/citation-readiness/what-is-citation-readiness',
      },
    ],
    ctaText: 'Check your FAQ citation signals',
    ctaLink: '/',
  },

  /* ── SUBTOPIC 4 ─────────────────────────────────────────────────────────── */
  {
    slug: 'ai-hallucination-audit',
    cluster: 'citation-readiness',
    pillar: 'subtopic',
    title: 'Why AI Hallucinations Happen, and How to Audit Yours',
    metaTitle: 'AI Hallucination Audit Guide | AiVIS Cite Ledger',
    metaDescription:
      'AI hallucinations about your brand are a citation readiness failure. This guide explains the structural causes and provides a five-step audit process.',
    gapStatement:
      'An AI hallucination about your brand is not a model error, it is a structured data gap. The model filled ambiguity with inference. The fix is closing the ambiguity.',
    hook: 'When an AI system invents pricing, fabricates features, or misclassifies your product category, it is not making a random mistake. It is filling a structured data gap with statistical inference. Every hallucination is a traceable citation readiness failure with a specific structural fix.',
    evidenceGaps: [
      {
        aiState: 'AI describes your pricing incorrectly or gives a made-up range',
        correctState: 'Pricing is explicitly declared in machine-readable format on your site',
        fix: 'Add Offer or PriceSpecification schema to pricing pages with exact values and dateModified',
      },
      {
        aiState: "AI attributes a competitor's feature or case study to your brand",
        correctState: 'Your brand entity is clearly disambiguated from competitors',
        fix: 'Add sameAs links to Wikipedia, Wikidata, Crunchbase, and LinkedIn to anchor entity identity',
      },
      {
        aiState: 'AI describes a deprecated product version as current',
        correctState: 'Current product state is the dominant machine-readable signal',
        fix: 'Add dateModified to all product pages and publish a machine-readable changelog',
      },
    ],
    sections: [
      {
        heading: 'The Three Root Causes of Brand Hallucinations',
        content: [
          'Entity ambiguity: your brand name is shared with another entity (different industry, geographic market, or historical company). Without explicit disambiguation via sameAs links, AI models conflate them.',
          'Structured data gaps: you have accurate content, but it is in unstructured prose. AI models cannot reliably extract prose claims, they fill gaps with inference from similar entities in their training data.',
          "Stale data dominance: an older version of your content was more prominent during model training. The model's 'memory' of your brand predates your current product state.",
        ],
      },
      {
        heading: 'The Five-Step Hallucination Audit',
        content: [
          "Step 1: Query five AI systems directly. Ask: 'What does [brand] do?', 'What does [brand] cost?', 'Who uses [brand]?', 'What are [brand]'s main features?', 'How does [brand] compare to [competitor]?'",
          'Step 2: Document every deviation from ground truth. Categorise each as: Entity Confusion (wrong company), Feature Fabrication (invented capability), Pricing Drift (wrong pricing), or Temporal Drift (outdated fact).',
          'Step 3: Map each deviation to its structural cause. Entity Confusion → add sameAs. Feature Fabrication → add explicit Product schema. Pricing Drift → add Offer schema. Temporal Drift → add dateModified.',
          'Step 4: Deploy structured fixes. Do not rewrite prose, AI models weight structured data more heavily than prose for fact extraction.',
          'Step 5: Re-test at 30 and 90 days. AI retrieval indexes update with variable latency. Some fixes appear within days; some require a full retrieval cycle.',
        ],
      },
      {
        heading: 'Hallucination Prevention for New Brands',
        content: [
          'For a new brand with no AI training data, hallucination risk is highest. The model has no internal anchor, it fills the gap from superficially similar entities.',
          'Prevention strategy: establish entity anchors before launching. Create Wikipedia drafts (must meet notability requirements), add Wikidata entries, get cited in credible industry publications.',
          'AiVIS Cite Ledger scans test your current AI presence and flag hallucination vectors before they become established. Running a scan during launch preparation is more effective than remediation after hallucinations propagate.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Are AI hallucinations about my brand permanent?',
        answer:
          'No. AI models update their retrieval indexes and some retrain periodically. Structured data fixes are picked up during retrieval reindexing. Persistent hallucinations require persistent structured evidence.',
      },
      {
        question: 'What is the fastest structural fix for AI hallucinations?',
        answer:
          'Adding explicit sameAs links (Wikipedia, Wikidata, LinkedIn, Crunchbase) to your Organization JSON-LD. This anchors your entity identity across multiple authoritative sources simultaneously.',
      },
      {
        question: 'How do I know if an AI is hallucinating about my brand?',
        answer:
          'Query at least three AI systems with identical questions about your brand. Compare answers against your own ground-truth documentation. Any deviation, fabricated feature, wrong price, wrong category, is a hallucination.',
      },
    ],
    internalLinks: [
      {
        label: 'What is citation readiness?',
        to: '/citation-readiness/what-is-citation-readiness',
      },
      { label: 'Entity mapping framework', to: '/authority-signals/entity-mapping-framework' },
      { label: 'Fixing entity drift', to: '/authority-signals/fixing-entity-drift' },
    ],
    ctaText: 'Audit your AI hallucination risk',
    ctaLink: '/',
  },
];
