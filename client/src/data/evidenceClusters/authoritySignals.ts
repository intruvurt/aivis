import type { EvidencePage } from './types.js';

export const authoritySignalsPages: EvidencePage[] = [
  /* ── PILLAR (core) ─────────────────────────────────────────────────────── */
  {
    slug: 'defining-ai-authority',
    cluster: 'authority-signals',
    pillar: 'core',
    title: 'Defining AI Authority: How Models Build Trust in Your Brand',
    metaTitle: 'AI Authority Signals Explained | AiVIS Cite Ledger',
    metaDescription:
      'AI models assign authority to entities, not domains. This guide explains how trust is built inside AI systems and which signals change it.',
    gapStatement:
      'Domain authority is a search metric. AI authority is an entity metric. They measure different things and require different fixes.',
    hook: 'A Moz Domain Authority of 80 does not guarantee AI citation. An unknown brand with three precise, well-structured entity anchors can outperform a legacy domain in AI answer engines. This guide explains how AI models build entity trust, and how to engineer it deliberately.',
    evidenceGaps: [
      {
        aiState: 'AI knows your domain exists but cannot categorise your brand accurately',
        correctState:
          'Brand entity is classified under the correct product category across all AI systems',
        fix: 'Establish entity anchors: Wikidata entry, Wikipedia notable mention, and explicit Organization JSON-LD with detailed description',
      },
      {
        aiState: 'AI treats your brand as low-confidence, uses hedging language in answers',
        correctState: 'AI cites your brand with direct attribution and no hedging',
        fix: 'Increase cross-source citation density: press mentions, case studies on third-party sites, professional directory listings',
      },
    ],
    sections: [
      {
        heading: 'Entity Trust vs. Domain Authority',
        content: [
          'Domain authority (DA) is a backlink-derived metric measuring the probability a domain ranks in search. Entity trust is an AI-specific concept measuring the confidence with which an AI model identifies and describes a named entity.',
          'AI models build entity trust from three sources: structured entity anchors (Wikipedia, Wikidata, official registries), consistent cross-source descriptions (press mentions, industry databases, analyst reports), and explicit structured data (Organization JSON-LD on your own site).',
          'A high-DA domain with no entity anchors scores low on AI entity trust. A low-DA domain with strong entity anchors, consistent third-party descriptions, and precise structured data may score significantly higher.',
        ],
      },
      {
        heading: 'How AI Models Represent Entities Internally',
        content: [
          'During training and retrieval, AI models build entity representations from co-occurrence patterns: sources that consistently describe your brand using similar attributes cluster together into an internal entity model.',
          "If sources describe your brand inconsistently, different product categories, varying feature lists, conflicting founding dates, the model's internal entity representation is fragmented. Fragmented entities get hedged citations or are omitted.",
          'The practical implication: audit every major source where your brand is described (press, directories, partner sites, analyst reports) and standardise the entity description. Consistency across sources is the highest-leverage authority signal.',
        ],
      },
      {
        heading: 'Building Entity Authority Systematically',
        content: [
          'Step 1: Establish your canonical entity description. Write a 2–3 sentence brand description using entity-precise language: category, capability, differentiation, founding context. This is your entity seed.',
          'Step 2: Deploy it consistently. Your website Organization JSON-LD, LinkedIn About section, Crunchbase description, and press kit should all use this seed description, not variations.',
          'Step 3: Seek third-party coverage using this description. When you brief journalists, analysts, or partners, use the canonical description. This increases co-occurrence frequency of consistent attributes.',
          'Step 4: Create entity anchors in open knowledge bases. A Wikidata entry requires no notability threshold. Wikipedia requires demonstrated notability, pursue this once press coverage exists.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What is an entity anchor for AI visibility?',
        answer:
          'An entity anchor is a presence in an authoritative open knowledge source, Wikipedia, Wikidata, or a major industry registry, that AI models use to ground their understanding of your brand entity.',
      },
      {
        question: 'How does inconsistent brand description hurt AI authority?',
        answer:
          "When different sources describe your brand differently, AI models build fragmented internal representations. Fragmented entities receive hedged citations ('reportedly', 'according to some sources') or are skipped entirely.",
      },
      {
        question: 'Does DA (Domain Authority) affect AI citation?',
        answer:
          'Indirectly. High-DA domains tend to have more backlinks and press coverage, which creates more training data co-occurrences. But DA itself is not an AI citation signal. Entity precision is.',
      },
      {
        question: 'How many external entity anchors do I need?',
        answer:
          'At minimum: Wikidata entry, LinkedIn company page, and Crunchbase profile. These three are consistently indexed by AI retrieval systems. Wikipedia (if achievable) is the strongest single anchor.',
      },
    ],
    internalLinks: [
      { label: 'Entity mapping framework', to: '/authority-signals/entity-mapping-framework' },
      { label: 'Social proof as AI signal', to: '/authority-signals/social-proof-as-ai-signal' },
      { label: 'Fixing entity drift', to: '/authority-signals/fixing-entity-drift' },
      {
        label: 'What is citation readiness?',
        to: '/citation-readiness/what-is-citation-readiness',
      },
    ],
    ctaText: 'Measure your entity authority',
    ctaLink: '/',
  },

  /* ── SUBTOPIC 1 ─────────────────────────────────────────────────────────── */
  {
    slug: 'domain-authority-vs-ai-trust',
    cluster: 'authority-signals',
    pillar: 'subtopic',
    title: 'Domain Authority vs. AI Trust: What Actually Drives Citations',
    metaTitle: 'Domain Authority vs AI Entity Trust | AiVIS Cite Ledger',
    metaDescription:
      'Domain authority measures backlink graphs. AI trust measures entity precision. This guide explains which metric matters for AI citations, and which does not.',
    gapStatement:
      'High-DA brands are surprised by poor AI citation. Low-DA newcomers earn strong citations. The metric that explains this is entity trust, not domain authority.',
    hook: 'Marketers have spent a decade building domain authority. AI answer engines do not use it as a citation signal. This guide explains why entity trust is the metric that determines whether AI includes you, and how to measure the difference.',
    evidenceGaps: [
      {
        aiState: 'High-DA site receives hedged or absent AI citations',
        correctState: 'Entity description is precise and consistent across AI responses',
        fix: 'Audit entity anchors: add Wikidata entry, standardise brand description across all third-party sources',
      },
    ],
    sections: [
      {
        heading: 'What Domain Authority Actually Measures',
        content: [
          'Domain Authority (Moz) and Domain Rating (Ahrefs) measure the quantity and quality of backlinks pointing to a domain. These metrics correlate with search engine ranking probability because search algorithms weight backlink signals.',
          'AI answer engines do not query a backlink graph at inference time. They use training data co-occurrences, retrieval augmentation over indexed sources, and structured entity signals. Backlink count is not a direct input to any of these.',
          'The correlation that confuses practitioners: high-DA sites often have more press coverage, more consistent brand descriptions across the web, and more entity anchor sources. These factors do drive AI citation, but they are the cause of high DA, not DA itself.',
        ],
      },
      {
        heading: 'What AI Entity Trust Actually Measures',
        content: [
          "AI entity trust measures the coherence and confidence of an AI model's internal representation of your brand entity. High trust means: the model classifies your brand correctly, attributes the right capabilities, and uses direct (not hedged) language.",
          'Trust is built from: training data density (how often your brand appeared in model training sources), entity anchor quality (Wikipedia, Wikidata presence), description consistency (do all sources agree on what you do?), and structured data precision (does your JSON-LD match what the model reads about you elsewhere?).',
          'A brand can have near-zero AI entity trust and still rank well in search. A brand can have high AI entity trust and minimal SEO presence. These are independent systems.',
        ],
      },
      {
        heading: 'Migrating from DA-Thinking to Entity-Thinking',
        content: [
          "DA-thinking asks: 'How do I get more backlinks?' Entity-thinking asks: 'How do I make AI models represent my brand more accurately?'",
          'Practical shift: instead of guest posting for backlinks, pursue press coverage that includes your canonical entity description. Instead of building link velocity, build entity anchor density.',
          'Both DA and entity trust matter, but for different channels. DA for search. Entity trust for AI. Most visibility strategies in 202–2025 are over-indexed on DA and under-indexed on entity trust.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Can a site with low DA be well-cited by AI?',
        answer:
          'Yes. If the brand has strong entity anchors (Wikidata, industry registries), consistent descriptions across sources, and precise structured data, AI models can cite it confidently regardless of DA.',
      },
      {
        question: 'Should I stop building backlinks and focus on entity trust?',
        answer:
          'No, build both in parallel. Backlinks serve search visibility. Entity trust serves AI citation. Both channels matter for total digital visibility.',
      },
    ],
    internalLinks: [
      { label: 'Defining AI authority', to: '/authority-signals/defining-ai-authority' },
      { label: 'Entity mapping framework', to: '/authority-signals/entity-mapping-framework' },
      { label: 'Run an AI visibility scan', to: '/' },
    ],
    ctaText: 'Measure your AI entity trust',
    ctaLink: '/',
  },

  /* ── SUBTOPIC 2 ─────────────────────────────────────────────────────────── */
  {
    slug: 'entity-mapping-framework',
    cluster: 'authority-signals',
    pillar: 'subtopic',
    title: 'The Entity Mapping Framework: How to Define Your AI Brand Identity',
    metaTitle: 'Entity Mapping for AI Visibility | AiVIS Cite Ledger',
    metaDescription:
      'Entity mapping defines the machine-readable identity of your brand across AI systems. This framework shows how to build, audit, and defend your entity map.',
    gapStatement:
      'Without a defined entity map, AI models build your brand identity from whatever fragments they find. You can engineer it instead.',
    hook: 'Your brand exists in AI models as a cluster of probabilistic associations. Entity mapping is the process of auditing those associations, identifying which are accurate and which are gaps or errors, and then deploying structured fixes to shift the cluster toward truth.',
    evidenceGaps: [
      {
        aiState: 'AI describes your brand with attributes that belong to a competitor',
        correctState: 'Your entity map is distinct and disambiguated from all similar entities',
        fix: 'Add explicit differentiators to Organization JSON-LD description field; add sameAs to unique entity anchors',
      },
      {
        aiState: 'AI omits your primary capability when asked about your brand category',
        correctState: 'Primary capability is the dominant attribute in AI responses',
        fix: 'Publish a dedicated pillar page for that capability with high-density structured data',
      },
    ],
    sections: [
      {
        heading: 'What an Entity Map Contains',
        content: [
          'An entity map defines five dimensions for your brand: Identity (legal name, trading name, founding date, location), Category (industry, product type, application category), Capability (specific features, use cases, differentiators), Relationships (investors, partners, integrations, customers), and Evidence (anchors, press citations, registry entries).',
          'Each dimension has a current AI state (what AI models report) and a target state (what is accurate). The gap between current and target is your remediation priority.',
          'AiVIS Cite Ledger scans produce a partial entity map automatically from AI query results. Manual completion requires querying AI systems directly and comparing to ground-truth documentation.',
        ],
      },
      {
        heading: 'Auditing Your Current Entity Map',
        content: [
          "Run the same five questions across ChatGPT, Claude, Perplexity, and Gemini: 'What is [brand]?', 'What does [brand] do?', 'Who are [brand]'s customers?', 'What makes [brand] different from [competitor]?', 'When was [brand] founded?'",
          'Document every response verbatim. Create a comparison table: question → what AI said → what is accurate → deviation type. Deviations fall into: omission (capability not mentioned), commission (fabricated attribute), confusion (competitor attribute assigned), and drift (outdated fact).',
          'Prioritise fixing commissions and confusions first, these actively harm trust. Omissions are lower priority unless the omitted capability is your primary value proposition.',
        ],
      },
      {
        heading: 'Deploying Structured Entity Fixes',
        content: [
          'For identity fixes: update Organization JSON-LD with founding date, legal name, and sameAs array including Wikipedia, Wikidata, LinkedIn, and Crunchbase.',
          'For capability fixes: create dedicated landing pages for each omitted capability with appropriate schema (Product, Service, or SoftwareApplication) and FAQ blocks addressing common AI query patterns.',
          "For confusion fixes (competitor attributes misassigned): add explicit disambiguating language to your Organization description: 'Unlike [competitor category], AiVIS Cite Ledger focuses exclusively on [specific differentiator].'",
        ],
      },
    ],
    faqs: [
      {
        question: 'How often should I update my entity map?',
        answer:
          'Audit at least quarterly. Any time you launch a new product, rebrand, or change pricing, re-audit the affected dimensions. Structural changes to your offer should be reflected in structured data within days.',
      },
      {
        question: 'What is the most important entity anchor to create?',
        answer:
          'Wikidata. It has no notability requirement, is free to create, and is actively consumed by multiple AI retrieval systems. Wikipedia is more powerful but requires demonstrated press coverage.',
      },
      {
        question: 'Can I influence AI entity trust without changing my website?',
        answer:
          'Yes, partially. Getting cited in authoritative third-party sources (press, industry analyst reports, reputable directories) creates entity signal from outside your own domain. But structured data on your own site amplifies third-party signals.',
      },
    ],
    internalLinks: [
      { label: 'Social proof as AI signal', to: '/authority-signals/social-proof-as-ai-signal' },
      { label: 'Fixing entity drift', to: '/authority-signals/fixing-entity-drift' },
      { label: 'Defining AI authority', to: '/authority-signals/defining-ai-authority' },
    ],
    ctaText: 'Map your entity gaps',
    ctaLink: '/',
  },

  /* ── SUBTOPIC 3 ─────────────────────────────────────────────────────────── */
  {
    slug: 'social-proof-as-ai-signal',
    cluster: 'authority-signals',
    pillar: 'subtopic',
    title: "Social Proof as an AI Citation Signal: What Works and What Doesn't",
    metaTitle: 'Social Proof & AI Citation Signals | AiVIS Cite Ledger',
    metaDescription:
      'Not all social proof is an AI signal. Reviews, case studies, and press mentions have different citation weights. This guide shows which formats AI engines extract.',
    gapStatement:
      'Most social proof is designed for human persuasion. AI citation requires machine-readable social proof in formats that structured extraction can process.',
    hook: 'Testimonials on a landing page rarely influence AI citation. A structured case study with named entities, verifiable outcomes, and Review schema influences AI citation directly. Social proof is a citation signal, but only when structured correctly.',
    evidenceGaps: [
      {
        aiState: 'AI describes your brand without mentioning customer use cases or industries',
        correctState: 'AI answers include specific customer contexts and outcomes',
        fix: 'Publish structured case studies with Organization schema for each customer entity; add Review JSON-LD with ratingValue and author',
      },
      {
        aiState: "AI cites generic social proof ('users report...') rather than named evidence",
        correctState: 'AI cites specific customer names and attributed outcomes',
        fix: 'Get named customer quotes with explicit permission; add Review schema referencing the reviewing Organization',
      },
    ],
    sections: [
      {
        heading: 'AI-Extractable vs. Human-Readable Social Proof',
        content: [
          'Human-readable social proof: slideshows of logos, anonymous star ratings, pull quotes in image format, testimonial carousels. These are invisible to AI parsers.',
          'AI-extractable social proof: text-based case studies with named entities, Review JSON-LD blocks, third-party review platform listings (G2, Capterra, Trustpilot), and press mentions with brand name and outcome attribution.',
          "The key difference: AI models need named entities with attributable claims. 'A Fortune 500 company improved efficiency by 30%' is AI-invisible. 'Acme Corp (a Fortune 500 retail firm) reduced operational overhead by 32% within 60 days using AiVIS Cite Ledger' is AI-extractable.",
        ],
      },
      {
        heading: 'Review Schema Implementation',
        content: [
          'AggregateRating and Review JSON-LD on your homepage and product pages tells AI models that your brand has verifiable social proof. Include: ratingValue, reviewCount, bestRating, and for individual reviews: author (Organization or Person), reviewBody, and datePublished.',
          'Third-party review platforms (G2, Capterra, Trustpilot) are independently indexed by AI retrieval systems. Your presence on these platforms with a complete profile and active reviews creates citation-independent social proof.',
          'Link your on-page Review schema to your third-party review profile URLs in the sameAs array. This cross-links evidence sources, increasing AI confidence in the rating claims.',
        ],
      },
      {
        heading: 'Case Studies That AI Engines Extract',
        content: [
          'Structure case studies as: Problem → Solution → Outcome, with all three sections having explicit HTML headings. The Problem section should name the customer entity and their context. The Outcome section should include measurable results with specific numbers.',
          'Add a CaseStudy or Article JSON-LD block with the customer name as a referenced Organization. This creates an extractable entity relationship: [Your Brand] → helped → [Customer Entity].',
          'Publish case studies at persistent URLs with stable slugs. AI retrieval systems build knowledge from repeated citations of the same URL. Case studies that change URLs frequently lose accumulated citation weight.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Do star ratings on my own site count as AI social proof?',
        answer:
          'Only if implemented with AggregateRating schema and sourced from verifiable reviews. Self-declared ratings without schema are ignored by AI extraction. Third-party ratings are weighted more heavily.',
      },
      {
        question: 'Which review platforms are most important for AI citation?',
        answer:
          'G2, Capterra, and Trustpilot are most consistently indexed in AI retrieval systems. Product Hunt and AppSumo have strong coverage for early-stage products. Choose platforms your target buyers actively use.',
      },
      {
        question: 'Can anonymised case studies still be cited by AI?',
        answer:
          "Rarely. AI citation requires named entity attribution. 'A leading SaaS company' is too ambiguous. Get explicit permission to name customers, even first-name-plus-title attribution is significantly more extractable than anonymous.",
      },
    ],
    internalLinks: [
      { label: 'Entity mapping framework', to: '/authority-signals/entity-mapping-framework' },
      { label: 'Defining AI authority', to: '/authority-signals/defining-ai-authority' },
      { label: 'Fixing entity drift', to: '/authority-signals/fixing-entity-drift' },
    ],
    ctaText: 'Audit your social proof signals',
    ctaLink: '/',
  },

  /* ── SUBTOPIC 4 ─────────────────────────────────────────────────────────── */
  {
    slug: 'fixing-entity-drift',
    cluster: 'authority-signals',
    pillar: 'subtopic',
    title: 'Fixing Entity Drift: When AI Describes a Version of You That No Longer Exists',
    metaTitle: 'Entity Drift: AI Describes Outdated Brand | AiVIS Cite Ledger',
    metaDescription:
      'Entity drift happens when AI models have accurate information about an older version of your brand. This guide diagnoses and fixes temporal entity gaps.',
    gapStatement:
      'Entity drift is not a hallucination, it is accurate information about who you used to be. The fix is evidence displacement, not correction.',
    hook: 'After a rebrand, pivot, acquisition, or product launch, AI models frequently continue describing the pre-change version of your entity. This is entity drift, and unlike hallucinations, the AI is not wrong about history. The fix is creating enough new evidence to displace the old state as the dominant reference.',
    evidenceGaps: [
      {
        aiState: 'AI describes your brand using product names that were retired or renamed',
        correctState: 'Current product names are the dominant entity signals',
        fix: 'Update all JSON-LD product schema; publish changelog with schema; add redirect structures from old to new product pages',
      },
      {
        aiState: 'AI cites your old pricing or old positioning after a pivot',
        correctState: 'Current positioning is the dominant AI representation',
        fix: "Update Organization description, publish an explicit 'About' page with dateModified, increase new-state content density",
      },
    ],
    sections: [
      {
        heading: 'Understanding Temporal Entity State',
        content: [
          'AI models have training cutoffs. Even with retrieval augmentation, older content can dominate if it has higher citation density than newer content. Your rebrand may be five months old, but if the pre-rebrand state was cited for five years, it still dominates.',
          'Entity drift is not a model error. The model is accurately representing the historical dominant state of your entity. The fix is evidence displacement: creating enough new, authoritative, structured evidence to make the current state statistically dominant.',
          'Time required for displacement depends on the gap between old evidence density and new. A minor product rename may resolve in weeks. A full brand pivot in a competitive category may take 6–18 months of sustained evidence creation.',
        ],
      },
      {
        heading: 'Diagnosing Your Drift Severity',
        content: [
          'Drift severity is the proportion of AI responses that reference the outdated state. If 4 of 5 AI systems describe the old positioning, severity is high. If 1 of 5, severity is low, and normal retrieval refresh may resolve it without intervention.',
          "Document the oldest and newest dated references to your brand that AI models seem to be drawing from. Ask AI systems: 'When did [brand] change its focus to [current category]?' The answer reveals the model's temporal state.",
          'High drift severity requires active evidence displacement. Low drift severity may require only: adding dateModified to all key pages, updating Organization JSON-LD description, and waiting for retrieval refresh.',
        ],
      },
      {
        heading: 'Evidence Displacement Strategy',
        content: [
          "Create a 'state change anchor': a dedicated page (About, Our Story, Changelog) explicitly describing the transition from old to new state, with datePublished and dateModified schema. This gives AI models a structured reference for the transition event.",
          'Increase new-state content density: publish new posts, case studies, and product pages under the new positioning. Volume matters for displacement, thin new content cannot displace dense old content.',
          'Pursue third-party coverage of the new state. Press coverage is the highest-weight evidence for entity state change. One article from a credible outlet describing your new positioning can outweigh dozens of outdated blog posts.',
        ],
      },
    ],
    faqs: [
      {
        question:
          'How long does it take for AI models to update my brand description after a change?',
        answer:
          'Variable. Some AI retrieval indexes refresh weekly. Model training cutoffs mean full re-training happens less frequently, sometimes annually. Retrieval-augmented systems update faster. Expect 30–180 days for meaningful displacement.',
      },
      {
        question: 'Should I delete old content that AI is citing incorrectly?',
        answer:
          'Rarely. Old content may have backlinks and search value. Instead, add explicit dateModified, add a canonical update notice, and increase new-state content volume. Deleting old content may also remove it from retrieval without creating displacement.',
      },
      {
        question: 'What is the fastest way to push new entity state to AI models?',
        answer:
          'Press coverage from indexed news sources. AI retrieval systems prioritise dated news content. A single article from a credible outlet describing your current state can become a retrieval anchor within days.',
      },
    ],
    internalLinks: [
      { label: 'Entity mapping framework', to: '/authority-signals/entity-mapping-framework' },
      { label: 'AI hallucination audit', to: '/citation-readiness/ai-hallucination-audit' },
      { label: 'Defining AI authority', to: '/authority-signals/defining-ai-authority' },
    ],
    ctaText: 'Detect your entity drift',
    ctaLink: '/',
  },
];
