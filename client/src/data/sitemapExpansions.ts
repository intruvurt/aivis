/**
 * sitemapExpansions.ts
 *
 * Canonical URL expansion for all wildcard route patterns defined in routes.json.
 * Every entry here maps to an exact, crawlable URL with full AEO metadata.
 *
 * Hub-and-spoke linking rule:
 *   - Pillar: /audit-methodology
 *   - Every cluster page links back to the pillar in first 1–3 paragraphs.
 *   - Anchor text for pillar: "AiVIS Cite Ledger AI visibility audit methodology"
 */

import { PRICING, TIER_LIMITS, meetsMinimumTier, type CanonicalTier } from '@aivis/shared-types';

export const BASE_URL = 'https://aivis.biz';
export const LAST_MOD = '2026-04-28';

// ─── Audit dimension pages (/[dimension]-audit) ───────────────────────────────
export interface AuditDimensionConfig {
  slug: string;
  path: string;
  title: string;
  headline: string;
  /** AEO direct answer, first 40–60 words */
  directAnswer: string;
  summary: string;
  what: string;
  why: string;
  howAiVISCiteLedgerMeasures: string;
  signals: { label: string; detail: string }[];
  faq: { q: string; a: string }[];
  relatedDimensions: string[]; // paths
  schemaDate: string;
  proficiencyLevel: string;
}

export const AUDIT_DIMENSIONS: AuditDimensionConfig[] = [
  {
    slug: 'entity-resolution',
    path: '/entity-resolution-audit',
    title: 'Entity Resolution Audit, AI Visibility',
    headline: 'Entity Resolution Audit',
    directAnswer:
      'An entity resolution audit measures whether AI answer engines can unambiguously identify your brand, product, or organization as a distinct named entity. Without clear entity signals, AI systems conflate or omit your brand in generated answers,even when your content is crawled.',
    summary:
      'Entity resolution is the process by which AI systems map a name, URL, or description to a single canonical identity node. AiVIS Cite Ledger audits seven entity signals,name disambiguation, co-occurrence context, Knowledge Graph alignment, canonical URL consistency, Organization schema, sameAs coverage, and entity mention density,and scores each against a citation-readiness threshold.',
    what: 'Entity resolution determines whether "AiVIS Cite Ledger", "aivis.biz", and "AI Visibility Auditing System" resolve to the same node in an AI knowledge graph. When resolution fails, the same brand produces different embeddings across queries,reducing citation probability to near zero.',
    why: 'AI answer engines build compressed semantic representations of content before generating responses. If your entity boundary is unclear, the model treats multiple near-identical signals as noise rather than as a single authoritative source. Clear entity resolution is the prerequisite for all other citation improvements.',
    howAiVISCiteLedgerMeasures:
      'AiVIS Cite Ledger runs entity probes against ChatGPT, Perplexity, and Bing Copilot using 12 intent-matched queries. Each response is parsed for exact entity name match, partial match, and displacement. Results are stored in the CITE LEDGER with SHA-256 content fingerprints for reproducibility.',
    signals: [
      {
        label: 'Name disambiguation',
        detail:
          'Does the page establish a single, unambiguous brand name and prevent conflation with competitors?',
      },
      {
        label: 'Organization schema',
        detail:
          'Is an Organization or Person JSON-LD node present with name, url, and sameAs properties?',
      },
      {
        label: 'Knowledge Graph alignment',
        detail: 'Does the entity appear in Google KG or Wikidata with consistent descriptors?',
      },
      {
        label: 'Canonical URL consistency',
        detail: 'Is the same canonical URL referenced in schema, meta tags, and internal links?',
      },
      {
        label: 'Entity mention density',
        detail:
          'Is the entity name used with sufficient frequency and context across page sections?',
      },
      {
        label: 'Co-occurrence context',
        detail:
          'Does the entity appear alongside semantically related terms that narrow its identity?',
      },
      {
        label: 'sameAs coverage',
        detail:
          'Does the Organization schema include sameAs links to authoritative external profiles?',
      },
    ],
    faq: [
      {
        q: 'What is entity resolution in AI search?',
        a: 'Entity resolution is the process by which AI systems map a text string or URL to a single canonical node in their knowledge representation. Without resolution, the same brand can produce different embeddings across queries.',
      },
      {
        q: 'Why does entity resolution affect AI citations?',
        a: 'AI answer engines generate responses from compressed semantic representations. If your entity boundary is ambiguous, the model cannot reliably select your content as a citation source,even if your page is crawled and indexed.',
      },
      {
        q: 'How does AiVIS Cite Ledger measure entity resolution?',
        a: 'AiVIS Cite Ledger audits seven signals including Organization schema, sameAs coverage, Knowledge Graph alignment, and canonical URL consistency. Each signal is tested against live AI model probes and scored in the CITE LEDGER.',
      },
      {
        q: 'How long does it take to fix entity resolution failures?',
        a: 'Adding Organization JSON-LD and sameAs links typically takes under an hour. Knowledge Graph propagation can take 2–8 weeks depending on existing authority signals.',
      },
    ],
    relatedDimensions: [
      '/semantic-consistency-audit',
      '/trust-vectors-audit',
      '/structured-data-audit',
    ],
    schemaDate: '2026-04-28',
    proficiencyLevel: 'Intermediate',
  },
  {
    slug: 'indexation',
    path: '/indexation-audit',
    title: 'Indexation Audit, AI Crawler Access',
    headline: 'Indexation Audit',
    directAnswer:
      'An indexation audit confirms that AI crawlers,GPTBot, ClaudeBot, PerplexityBot, Applebot-Extended,can access, fetch, and parse your pages. Blocked or mis-directed crawlers cannot generate citation evidence, regardless of content quality.',
    summary:
      'Indexation for AI systems goes beyond Googlebot access. AiVIS Cite Ledger checks robots.txt directives for all known AI crawlers, llms.txt presence, sitemap validity, crawl governance headers, and JavaScript render requirements that block AI agents unable to execute scripts.',
    what: 'AI indexation is the structural prerequisite for citation. A page that blocks GPTBot in robots.txt, serves no sitemap, or renders entirely via JavaScript is invisible to AI answer engines at the crawl layer,before any content evaluation takes place.',
    why: 'Traditional SEO indexation tools check for Googlebot access. AI citation audits require checking the specific user-agent strings used by ChatGPT (GPTBot), Perplexity (PerplexityBot), Claude (ClaudeBot), Gemini (Google-Extended), and Apple Intelligence (Applebot-Extended). Missing any one blocks that model from citing you.',
    howAiVISCiteLedgerMeasures:
      'AiVIS Cite Ledger fetches robots.txt and parses rules for 9 AI crawler user-agents. It checks for an llms.txt file, validates sitemap URL reachability, tests HTTPS enforcement, and identifies JavaScript-gated content that requires browser rendering. All findings are stored in the CITE LEDGER.',
    signals: [
      {
        label: 'GPTBot directive',
        detail: 'Is GPTBot explicitly allowed or blocked in robots.txt?',
      },
      {
        label: 'ClaudeBot / PerplexityBot',
        detail: 'Are Anthropic and Perplexity crawlers allowed?',
      },
      { label: 'Google-Extended', detail: 'Is the Gemini training crawler allowed?' },
      {
        label: 'llms.txt presence',
        detail: 'Does the site publish an llms.txt file directing AI agents to citable content?',
      },
      {
        label: 'Sitemap validity',
        detail: 'Does sitemap.xml exist, return 200, and contain valid URLs?',
      },
      {
        label: 'JavaScript gating',
        detail: 'Is core content visible without JavaScript execution?',
      },
      {
        label: 'HTTPS enforcement',
        detail: 'Is the canonical URL served over HTTPS with valid TLS?',
      },
    ],
    faq: [
      {
        q: 'Which AI crawlers does AiVIS Cite Ledger check?',
        a: 'AiVIS Cite Ledger checks GPTBot (OpenAI), ClaudeBot (Anthropic), PerplexityBot, Google-Extended (Gemini), Applebot-Extended, Cohere-AI, Meta-ExternalAgent, Bytespider, and CCBot.',
      },
      {
        q: 'What is llms.txt and why does it matter?',
        a: 'llms.txt is a plain-text file placed at the root of your domain that guides AI language model crawlers to your most citable content. It follows a convention similar to robots.txt but is designed for LLM training and retrieval agents.',
      },
      {
        q: 'Does blocking GPTBot hurt SEO?',
        a: 'Blocking GPTBot has no direct impact on Google Search rankings. However, it prevents ChatGPT from including your content in AI-generated answers, which reduces AI citation exposure.',
      },
      {
        q: "My site is indexed on Google but AI systems don't cite me,why?",
        a: 'Google indexation and AI crawler access use different mechanisms. Your site may allow Googlebot while blocking GPTBot or ClaudeBot. AiVIS Cite Ledger checks both standard and AI-specific crawl gates.',
      },
    ],
    relatedDimensions: [
      '/ai-parsability-audit',
      '/structured-data-audit',
      '/entity-resolution-audit',
    ],
    schemaDate: '2026-04-28',
    proficiencyLevel: 'Beginner',
  },
  {
    slug: 'semantic-consistency',
    path: '/semantic-consistency-audit',
    title: 'Semantic Consistency Audit, AI Answer Alignment',
    headline: 'Semantic Consistency Audit',
    directAnswer:
      'A semantic consistency audit measures whether the claims, terminology, and entity descriptions on your page match the meaning AI systems derive from them. Inconsistent language produces unreliable embeddings that reduce citation probability across AI answer engines.',
    summary:
      'AI models build semantic representations of pages through embedding. If a page uses inconsistent terminology,calling the same feature three different names, or describing the same claim in contradictory ways,the resulting embedding is diffuse and less likely to match specific query intent.',
    what: 'Semantic consistency means that every mention of a concept on your page, and across your site, uses the same vocabulary, framing, and contextual anchors. AI systems that parse your content should produce the same meaning regardless of which passage they sample.',
    why: 'Embedding-based retrieval is sensitive to lexical variation. A page that calls its core feature "AI visibility" in one section, "AI citation tracking" in another, and "answer engine monitoring" in a third produces a fragmented embedding that matches no query intent cleanly.',
    howAiVISCiteLedgerMeasures:
      'AiVIS Cite Ledger extracts named concepts, checks terminology variance across sections, measures claim-to-evidence ratio, and tests whether the AI-generated summary of the page matches the stated purpose. Divergence above threshold is flagged as a semantic gap.',
    signals: [
      {
        label: 'Terminology consistency',
        detail:
          'Is the same concept referred to with consistent language across all page sections?',
      },
      {
        label: 'Claim-evidence alignment',
        detail: 'Are factual claims followed by supporting evidence in the same section?',
      },
      {
        label: 'Entity co-occurrence',
        detail: 'Do entity mentions appear with consistent surrounding context?',
      },
      {
        label: 'Summary fidelity',
        detail: 'Does an AI-generated summary of the page match the stated purpose?',
      },
      {
        label: 'Heading-body coherence',
        detail:
          'Does the body content under each heading directly answer what the heading implies?',
      },
      {
        label: 'Cross-page consistency',
        detail: 'Does the same entity description appear consistently across related pages?',
      },
    ],
    faq: [
      {
        q: 'What causes semantic inconsistency?',
        a: "Common causes include writing from different team members without a style guide, using synonyms for core features without definition, and adding new content sections without reviewing how they alter the page's overall meaning signal.",
      },
      {
        q: 'How does semantic inconsistency reduce AI citations?',
        a: 'AI retrieval systems use vector embeddings to match page content to query intent. If the same concept appears under multiple phrasings, the resulting embedding is diffuse and matches fewer queries with high confidence.',
      },
      {
        q: 'Can I fix semantic inconsistency without rewriting content?',
        a: 'Often yes. Adding a clear definition block at the top of the page, standardizing terminology in existing sections, and adding a glossary can significantly improve semantic coherence without full rewrites.',
      },
    ],
    relatedDimensions: [
      '/entity-resolution-audit',
      '/citation-likelihood-audit',
      '/ai-parsability-audit',
    ],
    schemaDate: '2026-04-28',
    proficiencyLevel: 'Intermediate',
  },
  {
    slug: 'citation-likelihood',
    path: '/citation-likelihood-audit',
    title: 'Citation Likelihood Audit, AI Answer Source Selection',
    headline: 'Citation Likelihood Audit',
    directAnswer:
      'A citation likelihood audit predicts the probability that AI answer engines will select your page as a cited source for a specific set of queries. AiVIS Cite Ledger tests 12+ real queries per entity and records whether the AI names, paraphrases, displaces, or ignores your content.',
    summary:
      'Citation likelihood is the central metric in AI visibility. AiVIS Cite Ledger measures it directly by submitting probe queries to AI systems and recording citation outcomes,not by inferring from proxy signals. Each outcome is stored in the CITE LEDGER as an immutable citation record.',
    what: 'Citation likelihood measures the probability that a specific AI answer engine will reference your brand, URL, or content as a source when generating a response to an intent-matched query. It is not the same as web search ranking,it requires direct AI model probing.',
    why: 'Traditional SEO tools cannot measure AI citation likelihood because they track search engine positions, not AI answer inclusion. Citation likelihood requires submitting natural language queries to the actual AI systems and evaluating whether your entity appears in the response.',
    howAiVISCiteLedgerMeasures:
      'AiVIS Cite Ledger generates 12 intent-matched queries per entity across 4 intent categories: definition, how-to, comparison, and recommendation. Each query is submitted to 3+ AI engines. Responses are parsed for exact entity match, partial match, and displacement. Citation rate is stored per query, per engine, in the CITE LEDGER.',
    signals: [
      {
        label: 'Direct citation rate',
        detail:
          'What percentage of probe queries result in your entity being named in the AI response?',
      },
      {
        label: 'Displacement analysis',
        detail:
          'When your entity is not cited, which competitors are? What is your displacement rate?',
      },
      {
        label: 'Intent coverage',
        detail:
          'Are you cited for definition queries, how-to queries, comparison queries, and recommendation queries?',
      },
      {
        label: 'Engine coverage',
        detail: 'Are you cited by ChatGPT, Perplexity, and Bing Copilot, or only one engine?',
      },
      {
        label: 'Paraphrase detection',
        detail:
          'Is your entity described accurately when it appears, or is the description distorted?',
      },
    ],
    faq: [
      {
        q: 'What is a good citation likelihood score?',
        a: 'AiVIS Cite Ledger benchmarks show that 60%+ citation rate across 12 queries is strong for established brands. New entities typically start at 10–20% and can reach 60%+ with targeted structural improvements within 60–90 days.',
      },
      {
        q: 'Does citation likelihood correlate with web traffic?',
        a: 'Not directly. AI citation probability is determined by structural content signals,entity clarity, schema markup, answer density,not by domain authority or backlink count. Sites with low DA can achieve high citation rates with the right structure.',
      },
      {
        q: 'Which AI systems does AiVIS Cite Ledger probe for citation testing?',
        a: 'AiVIS Cite Ledger tests against ChatGPT (OpenAI), Perplexity AI, Bing Copilot (Microsoft), and optionally Claude (Anthropic) and Gemini (Google). The triple-check pipeline (Signal tier) cross-validates results across all three primary models.',
      },
    ],
    relatedDimensions: [
      '/entity-resolution-audit',
      '/semantic-consistency-audit',
      '/trust-vectors-audit',
    ],
    schemaDate: '2026-04-28',
    proficiencyLevel: 'Advanced',
  },
  {
    slug: 'structured-data',
    path: '/structured-data-audit',
    title: 'Structured Data Audit, Schema.org for AI Citation',
    headline: 'Structured Data Audit',
    directAnswer:
      'A structured data audit checks whether your JSON-LD schema markup gives AI systems machine-readable declarations of what your page is, who published it, and what claims it makes. Without valid schema, AI models must infer entity identity from context,and they frequently infer incorrectly.',
    summary:
      'Structured data is the only explicit machine-readable signal on a web page. AiVIS Cite Ledger audits JSON-LD presence, schema type appropriateness, property completeness, and relationship validity across 18+ schema.org types including Organization, Article, FAQPage, HowTo, and SoftwareApplication.',
    what: 'Structured data is JSON-LD markup embedded in page HTML that declares the entity type, attributes, and relationships of page content in a format AI systems can parse without natural language inference. It is the most direct signal available for entity disambiguation.',
    why: 'AI answer engines use schema markup as a high-confidence shortcut for entity identification. A page with a complete Organization schema reduces ambiguity risk. A FAQPage schema makes specific questions directly extractable without semantic inference. Missing or invalid schema forces models to rely on probabilistic content parsing.',
    howAiVISCiteLedgerMeasures:
      'AiVIS Cite Ledger extracts all JSON-LD from the page, validates against schema.org specs, checks for required and recommended properties, detects type mismatches, and measures schema coverage against the page content type. It also checks for BreadcrumbList, Article datePublished, and canonical @id alignment.',
    signals: [
      {
        label: 'Organization schema',
        detail:
          'Is an Organization node present with name, url, logo, contactPoint, sameAs, and founder?',
      },
      {
        label: 'Article / TechArticle',
        detail:
          'Are blog posts and documentation pages marked with Article or TechArticle with datePublished and author?',
      },
      {
        label: 'FAQPage',
        detail:
          'Are FAQ sections marked with FAQPage schema with Question and acceptedAnswer nodes?',
      },
      {
        label: 'SoftwareApplication',
        detail:
          'Are tool pages marked with SoftwareApplication including applicationCategory and offers?',
      },
      {
        label: '@id anchors',
        detail: 'Do shared entities use consistent @id values across pages to form a linked graph?',
      },
      {
        label: 'BreadcrumbList',
        detail: 'Are breadcrumb trails declared as BreadcrumbList for hierarchy signaling?',
      },
      {
        label: 'Schema validation',
        detail:
          'Does the JSON-LD parse without errors? Are required properties present for each type?',
      },
    ],
    faq: [
      {
        q: 'Does schema markup directly improve AI citations?',
        a: 'Schema markup does not guarantee AI citations, but it is the most reliable structural signal available. AI systems that support structured data parsing use it to reduce entity ambiguity,which is the primary cause of citation failure for known brands.',
      },
      {
        q: 'What schema types matter most for AI citation?',
        a: 'Organization (entity identity), FAQPage (direct Q&A extraction), Article/TechArticle (content authority), SoftwareApplication (product identity), and HowTo (instructional content) are the highest-value types for AI citation readiness.',
      },
      {
        q: 'Can I have too much schema?',
        a: 'Yes. Adding schema types that do not match your page content (e.g., FAQPage on a product listing without a FAQ section) can cause validation errors and reduce trust signals. AiVIS Cite Ledger flags type-content mismatches.',
      },
    ],
    relatedDimensions: [
      '/entity-resolution-audit',
      '/ai-parsability-audit',
      '/trust-vectors-audit',
    ],
    schemaDate: '2026-04-28',
    proficiencyLevel: 'Intermediate',
  },
  {
    slug: 'distributed-signals',
    path: '/distributed-signals-audit',
    title: 'Distributed Signals Audit, External Authority for AI',
    headline: 'Distributed Signals Audit',
    directAnswer:
      'A distributed signals audit measures whether your entity appears with consistent, authoritative descriptions across the external web,Reddit, Wikipedia, LinkedIn, GitHub, news sources, and other platforms AI systems use as secondary knowledge sources when building answer context.',
    summary:
      'AI knowledge graphs are built from multiple source layers. Distributed signals are the off-site references that corroborate your on-site entity claims. AiVIS Cite Ledger tracks supported external source categories for entity mentions, checks consistency of descriptions, and measures citation co-occurrence with authoritative sources.',
    what: 'Distributed signals are external references to your entity that reinforce its identity, claims, and authority. When AI systems encounter your brand name, they cross-reference their training data from external sources,Wikipedia, news coverage, social profiles, developer communities,to validate or challenge your on-site claims.',
    why: 'An entity that only asserts itself on its own website is treated with less confidence than one that appears consistently across independent authoritative sources. Distributed signal density is a trust multiplier,it increases the probability that AI models will treat your self-assertions as credible.',
    howAiVISCiteLedgerMeasures:
      'AiVIS Cite Ledger queries supported external source categories for entity mentions. It checks description consistency, tracks co-occurrence with authority sources, and measures mention velocity to detect coverage gaps.',
    signals: [
      {
        label: 'Wikipedia presence',
        detail: 'Does the entity have a Wikipedia article or mention in a relevant article?',
      },
      {
        label: 'News coverage',
        detail: 'Has the entity been mentioned in Google News or major industry publications?',
      },
      {
        label: 'Developer community mentions',
        detail: 'Does the entity appear on GitHub, Hacker News, or Stack Overflow?',
      },
      {
        label: 'Social profile consistency',
        detail:
          'Do social profiles (LinkedIn, Twitter, Bluesky) use consistent entity descriptions?',
      },
      {
        label: 'Product directory listings',
        detail:
          'Is the entity listed on Product Hunt, G2, Capterra, or similar directories with consistent descriptions?',
      },
      {
        label: 'Citation co-occurrence',
        detail: 'Does the entity appear alongside authoritative sources in the same context?',
      },
    ],
    faq: [
      {
        q: 'Do backlinks affect AI citation likelihood?',
        a: 'Backlinks in the traditional SEO sense do not directly affect AI citation probability. What matters is consistent entity description across authoritative platforms,Wikipedia, news articles, developer communities,that feed AI training and retrieval.',
      },
      {
        q: 'How do I build distributed signals quickly?',
        a: 'Focus on the highest-signal platforms first: a Product Hunt listing, GitHub presence, and consistent LinkedIn company page. A single Wikipedia mention in a relevant article can significantly improve entity confidence scores.',
      },
      {
        q: 'What external signals does AiVIS Cite Ledger monitor continuously?',
        a: 'Signal and Agency tier plans include continuous monitoring across supported external source categories.',
      },
    ],
    relatedDimensions: [
      '/trust-vectors-audit',
      '/entity-resolution-audit',
      '/citation-likelihood-audit',
    ],
    schemaDate: '2026-04-28',
    proficiencyLevel: 'Intermediate',
  },
  {
    slug: 'ai-parsability',
    path: '/ai-parsability-audit',
    title: 'AI Parsability Audit, Content Extractability for LLMs',
    headline: 'AI Parsability Audit',
    directAnswer:
      'An AI parsability audit measures how easily AI language models can extract clean, accurate, atomic claims from your page content. Pages with answer-dense structure, short extractable sections, and direct Q&A formatting are parsed more reliably and cited more frequently.',
    summary:
      'AI systems do not read pages,they extract fragments. Parsability measures how well your content structure supports accurate fragment extraction. AiVIS Cite Ledger analyzes heading hierarchy, direct answer density, paragraph atomicity, Q&A structure, reading level, word count, and JavaScript-gating that prevents server-side rendering.',
    what: 'AI parsability is the structural property that determines how accurately an LLM can extract a specific claim from your page without contextual error. A parsable page leads every section with a direct answer, uses question-style headings, keeps paragraphs to 3–4 sentences, and avoids prose that embeds claims inside narrative.',
    why: 'LLMs tokenize and compress page content before generating responses. If the content structure buries claims inside long paragraphs, mixes unrelated concepts in single sections, or requires multi-sentence inference to extract a fact, the model either skips that content or extracts it with distortion.',
    howAiVISCiteLedgerMeasures:
      'AiVIS Cite Ledger calculates direct answer density (ratio of assertion sentences to total sentences), heading-body coherence, paragraph length distribution, Q&A pattern presence, reading level (Flesch-Kincaid), and JavaScript render requirement. It also checks for article semantic markup (<article>, <section>) and heading hierarchy compliance.',
    signals: [
      {
        label: 'Direct answer density',
        detail: 'What percentage of sections begin with a direct, extractable answer sentence?',
      },
      {
        label: 'Heading hierarchy',
        detail:
          'Is H1 → H2 → H3 structure followed? Do headings function as questions or clear topic statements?',
      },
      {
        label: 'Paragraph atomicity',
        detail: 'Are paragraphs focused on a single claim or concept, under 5 sentences?',
      },
      {
        label: 'Q&A structure',
        detail: 'Are FAQ sections or Q&A blocks present and marked with FAQPage schema?',
      },
      {
        label: 'Reading level',
        detail:
          'Is the content written at a Flesch-Kincaid grade 8–12 level,accessible but authoritative?',
      },
      {
        label: 'JavaScript gating',
        detail: 'Is core content visible in the HTML source without JavaScript execution?',
      },
      {
        label: 'Semantic HTML',
        detail: 'Are <article>, <section>, <main>, and ARIA roles used to structure content?',
      },
    ],
    faq: [
      {
        q: 'What is the most impactful change for AI parsability?',
        a: 'Leading every section with a direct answer sentence is the single highest-impact change. It reduces the inference burden on the AI model and increases the probability of accurate extraction.',
      },
      {
        q: 'Does content length affect AI parsability?',
        a: 'Yes. Pages under 300 words often lack sufficient context for entity disambiguation. Pages over 5,000 words with poor structure increase extraction noise. AiVIS Cite Ledger recommends 800–3,000 words with strong heading hierarchy for optimal parsability.',
      },
      {
        q: 'How does JavaScript gating affect AI citations?',
        a: "AI crawlers that do not execute JavaScript (including many LLM training crawlers) cannot see content rendered client-side. AiVIS Cite Ledger checks whether your page's core claims are present in the HTML source received by a non-JS-executing crawler.",
      },
    ],
    relatedDimensions: [
      '/semantic-consistency-audit',
      '/structured-data-audit',
      '/citation-likelihood-audit',
    ],
    schemaDate: '2026-04-28',
    proficiencyLevel: 'Intermediate',
  },
  {
    slug: 'trust-vectors',
    path: '/trust-vectors-audit',
    title: 'Trust Vectors Audit, E-E-A-T for AI Answer Engines',
    headline: 'Trust Vectors Audit',
    directAnswer:
      'A trust vectors audit measures the E-E-A-T signals,Experience, Expertise, Authoritativeness, Trustworthiness,that AI answer engines use to evaluate whether your content is a reliable citation source. Without trust signals, AI models treat your content as unverified and deprioritize it in answers.',
    summary:
      'AI systems apply implicit trust scoring to content based on author identity, publication date, citation of primary sources, organization credentials, privacy and terms pages, contact information, and corroboration from external sources. AiVIS Cite Ledger audits 12 trust vectors and scores each against citation-readiness thresholds.',
    what: 'Trust vectors are structural and content signals that give AI systems confidence in the reliability, recency, and authoritativeness of your content. They include author byline with credentials, clear publication and update dates, citations to primary sources, organization identity signals, and legal pages that establish accountability.',
    why: 'AI answer engines are increasingly reluctant to cite sources they cannot verify as authoritative. Content without an identified author, without source citations, without clear publication dates, or from organizations with no verifiable identity is treated as low-confidence,reducing citation probability even when the content is accurate.',
    howAiVISCiteLedgerMeasures:
      'AiVIS Cite Ledger checks for author byline with credential markers, publication and lastModified dates in schema and HTML, presence of citations to .gov, .edu, or major industry sources, Organization schema completeness, privacy policy and terms pages, contact information, HTTPS, and corroborating external mentions.',
    signals: [
      {
        label: 'Author identity',
        detail:
          'Is the content attributed to a named author with credentials or professional context?',
      },
      {
        label: 'Publication recency',
        detail:
          'Is the datePublished and dateModified clearly stated in both HTML and JSON-LD schema?',
      },
      {
        label: 'Source citations',
        detail: 'Does the content cite primary sources, .gov, .edu, or major industry references?',
      },
      {
        label: 'Organization identity',
        detail:
          'Is the publishing organization identified with legal name, address, and contact information?',
      },
      {
        label: 'Privacy and terms',
        detail: 'Do privacy policy and terms of service pages exist and link from the footer?',
      },
      {
        label: 'Contact accessibility',
        detail: 'Is a working contact method (email, phone, or form) available on the site?',
      },
      {
        label: 'External corroboration',
        detail:
          'Is the organization mentioned in external authoritative sources that AI training data includes?',
      },
    ],
    faq: [
      {
        q: 'What is E-E-A-T and does it apply to AI citations?',
        a: "E-E-A-T (Experience, Expertise, Authoritativeness, Trustworthiness) is Google's quality framework for human raters. AI answer engines apply analogous signals,author identity, source citations, organizational accountability,when evaluating citation worthiness.",
      },
      {
        q: 'Does having an "About" page improve AI citation likelihood?',
        a: 'Yes. An About page with Organization schema, founder identity, founding date, and mission statement gives AI systems clear entity context. AiVIS Cite Ledger treats a well-structured About page as a high-value trust signal.',
      },
      {
        q: 'How important are citations to primary sources?',
        a: 'Very important. AI systems treat pages that cite .gov, .edu, or major industry research as higher-confidence sources. Including one or two verifiable primary source citations per key claim significantly improves trust vector scores.',
      },
    ],
    relatedDimensions: [
      '/entity-resolution-audit',
      '/distributed-signals-audit',
      '/citation-likelihood-audit',
    ],
    schemaDate: '2026-04-28',
    proficiencyLevel: 'Beginner',
  },
];

// ─── What-is-* ontology term pages ───────────────────────────────────────────
export interface OntologyTermConfig {
  slug: string;
  path: string;
  title: string;
  term: string;
  definition: string; // 40–60 word direct answer
  elaboration: string;
  relatedPaths: { label: string; path: string }[];
}

export const ONTOLOGY_TERMS: OntologyTermConfig[] = [
  {
    slug: 'entity-resolution',
    path: '/what-is-entity-resolution',
    title: 'What Is Entity Resolution, AI Visibility Glossary',
    term: 'Entity Resolution',
    definition:
      'Entity resolution is the process by which AI systems map a name, URL, or text fragment to a single canonical knowledge node,ensuring that "Brand X", "brandx.com", and "Brand X Inc." all resolve to the same entity. It is the prerequisite for consistent AI citation.',
    elaboration:
      'In AI answer systems, entity resolution happens at training time and retrieval time. At training, the model learns associations between names and their context. At retrieval, it must decide whether a query refers to a known entity. Poor entity resolution means a brand can be simultaneously known and not cited,the model has conflicting representations.',
    relatedPaths: [
      { label: 'Entity Resolution Audit', path: '/entity-resolution-audit' },
      { label: 'What Is AI Visibility', path: '/what-is-ai-visibility' },
      { label: 'What Is CITE LEDGER', path: '/what-is-cite-ledger' },
      { label: 'Audit Methodology', path: '/audit-methodology' },
    ],
  },
  {
    slug: 'indexation',
    path: '/what-is-indexation',
    title: 'What Is Indexation, AI Crawler Access Explained',
    term: 'Indexation (AI)',
    definition:
      'AI indexation is the process by which AI crawler agents,GPTBot, ClaudeBot, PerplexityBot,fetch, parse, and include your content in the knowledge base used to generate answers. Without AI indexation, your content cannot be cited in AI-generated responses, regardless of its quality.',
    elaboration:
      'AI indexation differs from web search indexation in two key ways: the user-agents are different, and the indexed representation is semantic (embeddings) rather than keyword-based. A page can be fully indexed by Google and completely invisible to AI answer engines if robots.txt blocks the AI crawlers.',
    relatedPaths: [
      { label: 'Indexation Audit', path: '/indexation-audit' },
      { label: 'AI Parsability Audit', path: '/ai-parsability-audit' },
      { label: 'What Is AI Visibility', path: '/what-is-ai-visibility' },
      { label: 'Audit Methodology', path: '/audit-methodology' },
    ],
  },
  {
    slug: 'semantic-consistency',
    path: '/what-is-semantic-consistency',
    title: 'What Is Semantic Consistency, AI Content Alignment',
    term: 'Semantic Consistency',
    definition:
      'Semantic consistency is the property of content that uses stable, non-contradictory vocabulary and framing for the same concepts across all sections and pages. AI systems produce more accurate embeddings,and more reliable citations,from semantically consistent content.',
    elaboration:
      'AI language models build compressed representations (embeddings) of page content. When the same concept is described with different terminology across sections, the embedding becomes diffuse. A diffuse embedding matches fewer query intents with high confidence, reducing citation likelihood even when the underlying information is accurate and complete.',
    relatedPaths: [
      { label: 'Semantic Consistency Audit', path: '/semantic-consistency-audit' },
      { label: 'AI Parsability Audit', path: '/ai-parsability-audit' },
      { label: 'What Is AEO', path: '/what-is-aeo' },
      { label: 'Audit Methodology', path: '/audit-methodology' },
    ],
  },
  {
    slug: 'citation-likelihood',
    path: '/what-is-citation-likelihood',
    title: 'What Is Citation Likelihood, AI Answer Engine Scoring',
    term: 'Citation Likelihood',
    definition:
      'Citation likelihood is the measured probability that a specific AI answer engine will reference your entity as a source when generating a response to an intent-matched query. AiVIS Cite Ledger measures it directly via model probing,not by inferring from proxy metrics.',
    elaboration:
      'Unlike domain authority or search ranking, citation likelihood cannot be inferred from traditional SEO signals. It requires submitting actual queries to AI systems and evaluating whether your entity appears in the generated answer. AiVIS Cite Ledger records each probe result in the CITE LEDGER as an immutable citation record.',
    relatedPaths: [
      { label: 'Citation Likelihood Audit', path: '/citation-likelihood-audit' },
      { label: 'What Is CITE LEDGER', path: '/what-is-cite-ledger' },
      { label: 'What Is AI Visibility', path: '/what-is-ai-visibility' },
      { label: 'Audit Methodology', path: '/audit-methodology' },
    ],
  },
  {
    slug: 'structured-data',
    path: '/what-is-structured-data',
    title: 'What Is Structured Data, Schema.org for AI',
    term: 'Structured Data (Schema.org)',
    definition:
      'Structured data is machine-readable JSON-LD markup embedded in a web page that explicitly declares the entity type, properties, and relationships of the content. For AI citation, it is the most reliable signal for entity disambiguation,eliminating the need for inference.',
    elaboration:
      'When AI systems parse a page with valid Organization JSON-LD, they receive an explicit declaration of entity name, type, and relationships,reducing ambiguity risk. Without schema, models must infer entity identity from natural language patterns, which introduces error and inconsistency across different query contexts.',
    relatedPaths: [
      { label: 'Structured Data Audit', path: '/structured-data-audit' },
      { label: 'What Is Entity Resolution', path: '/what-is-entity-resolution' },
      { label: 'Schema Validator Tool', path: '/tools/schema-validator' },
      { label: 'Audit Methodology', path: '/audit-methodology' },
    ],
  },
  {
    slug: 'distributed-signals',
    path: '/what-is-distributed-signals',
    title: 'What Is Distributed Signals, External Authority Layer',
    term: 'Distributed Signals',
    definition:
      'Distributed signals are external references to your entity across third-party platforms,Wikipedia, news articles, developer communities, product directories,that AI training data includes. Consistent external mentions corroborate on-site claims and increase AI citation confidence.',
    elaboration:
      'AI knowledge graphs are assembled from multiple source layers during training. An entity that only asserts itself on its own website competes with established entities that appear across Wikipedia, GitHub, Reddit, and industry publications. Distributed signal density acts as a trust multiplier for on-site content.',
    relatedPaths: [
      { label: 'Distributed Signals Audit', path: '/distributed-signals-audit' },
      { label: 'Trust Vectors Audit', path: '/trust-vectors-audit' },
      { label: 'What Is AI Visibility', path: '/what-is-ai-visibility' },
      { label: 'Audit Methodology', path: '/audit-methodology' },
    ],
  },
  {
    slug: 'ai-parsability',
    path: '/what-is-ai-parsability',
    title: 'What Is AI Parsability, Content Structure for LLMs',
    term: 'AI Parsability',
    definition:
      'AI parsability is the structural property of web content that determines how accurately an LLM can extract specific claims without contextual error. Parsable content leads sections with direct answers, uses question-style headings, and keeps paragraphs focused on single claims.',
    elaboration:
      'LLMs do not read pages,they extract fragments. A page with high parsability produces clean, accurate extractions because each section is structured as an answerable unit. A page with low parsability produces distorted extractions because claims are buried inside narrative prose or mixed with unrelated concepts.',
    relatedPaths: [
      { label: 'AI Parsability Audit', path: '/ai-parsability-audit' },
      { label: 'Semantic Consistency Audit', path: '/semantic-consistency-audit' },
      { label: 'What Is AEO', path: '/what-is-aeo' },
      { label: 'Audit Methodology', path: '/audit-methodology' },
    ],
  },
  {
    slug: 'trust-vectors',
    path: '/what-is-trust-vectors',
    title: 'What Is Trust Vectors, E-E-A-T in AI Systems',
    term: 'Trust Vectors',
    definition:
      'Trust vectors are the E-E-A-T signals,author identity, publication recency, source citations, organizational accountability, and external corroboration,that AI systems use to evaluate whether content is a reliable citation source. Low trust vectors reduce citation probability even for accurate content.',
    elaboration:
      "AI answer engines apply implicit trust scoring derived from signals analogous to Google's E-E-A-T framework. A page authored by an identified expert, dated, citing primary sources, and backed by external mentions from authoritative platforms receives higher citation weighting than anonymous, undated, uncited content covering the same topic.",
    relatedPaths: [
      { label: 'Trust Vectors Audit', path: '/trust-vectors-audit' },
      { label: 'Distributed Signals Audit', path: '/distributed-signals-audit' },
      { label: 'What Is E-E-A-T', path: '/what-is-ai-visibility' },
      { label: 'Audit Methodology', path: '/audit-methodology' },
    ],
  },
  {
    slug: 'ai-visibility',
    path: '/what-is-ai-visibility',
    title: 'What Is AI Visibility, Definition and Measurement',
    term: 'AI Visibility',
    definition:
      'AI visibility is the measurable state of an entity being recognized, accurately described, and cited by AI answer engines when they generate responses to relevant queries. It is distinct from SEO ranking,it is determined by structural content signals, not by search position or domain authority.',
    elaboration:
      'AI visibility is a multi-dimensional property. An entity can have high web traffic and low AI visibility if its content lacks entity clarity, structural parsability, schema markup, or trust signals. AiVIS Cite Ledger measures AI visibility across 7 audit dimensions to produce a composite citation-readiness score.',
    relatedPaths: [
      { label: 'Start an AI Visibility Audit', path: '/audit-methodology' },
      { label: 'What Is AEO', path: '/what-is-aeo' },
      { label: 'What Is CITE LEDGER', path: '/what-is-cite-ledger' },
      { label: 'Citation Likelihood Audit', path: '/citation-likelihood-audit' },
    ],
  },
  {
    slug: 'aeo',
    path: '/what-is-aeo',
    title: 'What Is AEO, Answer Engine Optimization Explained',
    term: 'AEO (Answer Engine Optimization)',
    definition:
      'Answer Engine Optimization (AEO) is the practice of structuring web content to maximize the probability of being cited in AI-generated answers. It involves entity clarity, structured data, direct answer formatting, trust signals, and AI crawler access,going beyond traditional SEO.',
    elaboration:
      "AEO differs from SEO in that the goal is not search position but citation inclusion. An AI answer engine generates a response and may or may not cite the source. AEO makes citation more probable by reducing the AI's need for inference: entity identity is explicit, claims are directly extractable, and authority is verifiable.",
    relatedPaths: [
      { label: 'What Is AI Visibility', path: '/what-is-ai-visibility' },
      { label: 'AiVIS Cite Ledger Audit Methodology', path: '/audit-methodology' },
      { label: 'What Is CITE LEDGER', path: '/what-is-cite-ledger' },
      { label: 'Citation Likelihood Audit', path: '/citation-likelihood-audit' },
    ],
  },
  {
    slug: 'cite-ledger',
    path: '/what-is-cite-ledger',
    title: 'What Is CITE LEDGER, AiVIS Cite Ledger Attribution System',
    term: 'CITE LEDGER',
    definition:
      "CITE LEDGER is AiVIS Cite Ledger's structured attribution layer that records every citation probe result as an immutable ledger entry. Each entry includes a SHA-256 content fingerprint, query text, AI engine response, and citation outcome,creating a verifiable audit trail for every visibility claim.",
    elaboration:
      "CITE LEDGER was designed to solve the reproducibility problem in AI visibility measurement. Without a ledger, citation results are ephemeral,a model's response changes between queries. CITE LEDGER locks each probe result to a specific content state, enabling drift detection, regression analysis, and evidence-backed remediation.",
    relatedPaths: [
      { label: 'CITE LEDGER Documentation', path: '/what-is-cite-ledger' },
      { label: 'Audit Methodology', path: '/audit-methodology' },
      { label: 'What Is AI Visibility', path: '/what-is-ai-visibility' },
      { label: 'What Is BRAG Evidence', path: '/brag-methodology' },
    ],
  },
  {
    slug: 'brag-evidence',
    path: '/what-is-brag-evidence',
    title: 'What Is BRAG Evidence, AiVIS Cite Ledger Scoring Framework',
    term: 'BRAG Evidence (Zero-Hallucination Gate)',
    definition:
      "BRAG is AiVIS Cite Ledger's zero-hallucination evidence gate that assigns a deterministic ID to every verified audit finding. Each BRAG trail maps citation history across AI systems, measures attribution drift, and blocks unverifiable claims by marking them unknown instead of scoring them.",
    elaboration:
      'BRAG was built on the principle that AI visibility scores must be traceable to specific evidence. A visibility score without an evidence trail is an opinion. BRAG trails allow any claim in an AiVIS Cite Ledger audit to be verified by tracing it back to the exact probe query, AI response, and content state that produced it.',
    relatedPaths: [
      { label: 'BRAG Methodology', path: '/brag-methodology' },
      { label: 'CITE LEDGER', path: '/what-is-cite-ledger' },
      { label: 'Audit Methodology', path: '/audit-methodology' },
      { label: 'What Is AI Visibility', path: '/what-is-ai-visibility' },
    ],
  },
];

// ─── Tier pages ───────────────────────────────────────────────────────────────
export interface TierPageConfig {
  slug: string;
  path: string;
  tier: string;
  title: string;
  headline: string;
  directAnswer: string;
  price: string;
  scans: string;
  positioning: string;
  audience: string;
  features: string[];
  bestFor: string;
  ctaPath: string;
  comparePath: string;
}

function toTitleCase(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function formatFrequencyList(values: readonly string[]): string {
  if (!values.length) return 'scheduled';
  return values.map((item) => toTitleCase(item)).join(', ');
}

function generateTierPageFeatures(tier: CanonicalTier): string[] {
  const limits = TIER_LIMITS[tier];
  const features: string[] = [
    `${limits.scansPerMonth} AI visibility scans per month`,
    `Crawl depth up to ${limits.pagesPerScan} pages per scan`,
  ];

  if (limits.hasExports) {
    features.push('Multi-format exports (JSON, CSV, Markdown, Text, PDF)');
  }
  if (limits.hasShareableLink) {
    features.push('Shareable public report link');
  }
  if (limits.hasReportHistory) {
    features.push(`${limits.cacheDays}-day report history`);
  }
  if (limits.hasForceRefresh) {
    features.push('Force-refresh (bypass cache)');
  }
  if (limits.competitors > 0) {
    features.push(`Competitor tracking (${limits.competitors} competitors)`);
  }
  if (limits.hasMentionDigests) {
    features.push('Mention tracker (public source categories)');
  }
  if (limits.hasNicheDiscovery) {
    features.push('Niche URL discovery');
  }
  if (limits.hasApiAccess) {
    features.push('API access (programmatic ledger queries)');
  }
  if (limits.hasScheduledRescans) {
    features.push(`Scheduled rescans (${formatFrequencyList(limits.allowedRescanFrequencies)})`);
  }
  if (limits.hasTeamWorkspaces && limits.maxTeamMembers > 0) {
    features.push(`Team collaboration (up to ${limits.maxTeamMembers} seats)`);
  }
  if (limits.hasWhiteLabel) {
    features.push('White-label reports');
  }
  if (limits.hasTripleCheck) {
    features.push('Triple-check citation pipeline (3-model consensus)');
  }
  if (meetsMinimumTier(tier, 'alignment')) {
    features.push('Queued export jobs + export logs');
  }

  if (tier === 'scorefix') {
    features.push(`${PRICING.scorefix.credits} automated remediation credits per month`);
    features.push('Automated GitHub PR generation for schema/content fixes');
    features.push('Citation decay detection with alert triggers');
  }

  return Array.from(new Set(features));
}

export const TIER_PAGES_CONFIG: TierPageConfig[] = [
  {
    slug: 'observer',
    path: '/observer-tier',
    tier: 'Observer',
    title: 'Observer Tier, Free AI Visibility Probe',
    headline: 'Observer, Free AI Visibility Probe',
    directAnswer: `The Observer tier gives you ${TIER_LIMITS.observer.scansPerMonth} free scans per month. Get a score of your AI citation readiness, see what's blocking AI systems from citing you, and understand your current position,no credit card required.`,
    price: 'Free forever',
    scans: `${TIER_LIMITS.observer.scansPerMonth} scans / month`,
    positioning:
      'free citation probe, see whether AI systems can parse and cite your page; immutable ledger record included',
    audience: 'curious builders • founders testing the mirror • free forever',
    features: generateTierPageFeatures('observer'),
    bestFor:
      'Founders and developers who want to check their current AI citation state before investing in optimization.',
    ctaPath: '/auth?mode=signup',
    comparePath: '/pricing',
  },
  {
    slug: 'starter',
    path: '/starter-tier',
    tier: 'Starter',
    title: `Starter Tier, Full Citation Audit at $${PRICING.starter.billing.monthly}/mo`,
    headline: 'Starter, Full Citation Audit',
    directAnswer: `The Starter tier gives you ${TIER_LIMITS.starter.scansPerMonth} scans per month with specific fixes ranked by impact. See what's keeping you out of AI answers and get a prioritized action plan. At $${PRICING.starter.billing.monthly}/month, it's for teams ready to improve.`,
    price: `$${PRICING.starter.billing.monthly} / month (or $${Math.round(PRICING.starter.billing.yearly / 12)}/mo billed annually)`,
    scans: `${TIER_LIMITS.starter.scansPerMonth} scans / month`,
    positioning:
      'full citation audit, complete evidence scan with prioritized fix actions tied to ledger gaps',
    audience:
      'solo founders • side-project owners • early-stage builders who need fixes not just scores',
    features: generateTierPageFeatures('starter'),
    bestFor:
      'Solo founders and small teams who have identified AI citation as a growth lever and need structured evidence to guide their fixes.',
    ctaPath: '/auth?mode=signup',
    comparePath: '/pricing',
  },
  {
    slug: 'alignment',
    path: '/alignment-tier',
    tier: 'Alignment',
    title: `Alignment Tier, Structured Citation Engineering at $${PRICING.alignment.billing.monthly}/mo`,
    headline: 'Alignment, Structured Citation Engineering',
    directAnswer: `The Alignment tier gives you ${TIER_LIMITS.alignment.scansPerMonth} scans per month, side-by-side competitor comparison, and step-by-step remediation guides. At $${PRICING.alignment.billing.monthly}/month, it's for teams that want proven fixes they can execute immediately.`,
    price: `$${PRICING.alignment.billing.monthly} / month (or $${PRICING.alignment.billing.yearly}/year billed annually)`,
    scans: `${TIER_LIMITS.alignment.scansPerMonth} scans / month`,
    positioning:
      'structured citation engineering, turn evidence failures into citation-ready pages with step-by-step ledger-backed fixes',
    audience: 'solo builders • early founders • no-code creators • production ready audits',
    features: generateTierPageFeatures('alignment'),
    bestFor:
      'Founders and content teams who need a repeatable system for improving AI citation across their core pages.',
    ctaPath: '/auth?mode=signup',
    comparePath: '/pricing',
  },
  {
    slug: 'signal',
    path: '/signal-tier',
    tier: 'Signal',
    title: `Signal Tier, Triple-Verified Citation Truth at $${PRICING.signal.billing.monthly}/mo`,
    headline: 'Signal, Triple-Verified Citation Truth',
    directAnswer: `The Signal tier runs ${TIER_LIMITS.signal.scansPerMonth} scans per month with triple-checked results (to eliminate guessing), API access, and tracking up to 10 competitors. At $${PRICING.signal.billing.monthly}/month, it's for teams managing multiple entities or agencies that need the highest confidence.`,
    price: `$${PRICING.signal.billing.monthly} / month (or $${PRICING.signal.billing.yearly}/year billed annually)`,
    scans: `${TIER_LIMITS.signal.scansPerMonth} scans / month`,
    positioning:
      'triple-verified citation truth, triple-check consensus across 3 AI models with peer validation and score reconciliation',
    audience: 'agencies • studios • internal teams • 14-day free trial available',
    features: generateTierPageFeatures('signal'),
    bestFor:
      'Agencies and in-house teams who require the highest confidence citation data and need to track multiple entities simultaneously.',
    ctaPath: '/auth?mode=signup',
    comparePath: '/pricing',
  },
  {
    slug: 'scorefix',
    path: '/scorefix-tier',
    tier: 'Score Fix',
    title: `ScoreFix Add-On, Automated Citation Repair ($${PRICING.scorefix.billing.monthly} one-time)`,
    headline: 'ScoreFix, Continuous Citation Repair',
    directAnswer: `The ScoreFix tier gives you ${PRICING.scorefix.credits} automated fix credits. It finds problems and creates ready-to-merge code pull requests that your team can deploy. At $${PRICING.scorefix.billing.monthly}/pack, it's for teams that want fixes automated, not just diagnosed.`,
    price: `$${PRICING.scorefix.billing.monthly} one-time per pack`,
    scans: `${PRICING.scorefix.credits} remediation credits`,
    positioning:
      'continuous citation repair, automated ledger monitoring, citation decay detection, and GitHub PR remediation tied to real evidence gaps',
    audience:
      'teams that cannot afford citation decay • CI/CD integration • evidence-linked repair PRs',
    features: generateTierPageFeatures('scorefix'),
    bestFor:
      'Technical teams and agencies that want citation repair to happen automatically when their ledger shows decay,without manual intervention.',
    ctaPath: '/auth?mode=signup',
    comparePath: '/pricing',
  },
];

// ─── For-* use case pages ─────────────────────────────────────────────────────
export interface UseCaseConfig {
  slug: string;
  path: string;
  title: string;
  audience: string;
  directAnswer: string;
  pain: string;
  solution: string;
  keyFeatures: { label: string; detail: string }[];
  testimonialContext: string;
  recommendedTier: string;
  relatedPaths: { label: string; path: string }[];
}

export const USE_CASES: UseCaseConfig[] = [
  {
    slug: 'agencies',
    path: '/for-agencies',
    title: 'AiVIS Cite Ledger for Agencies, AI Visibility at Scale',
    audience: 'Digital Agencies',
    directAnswer:
      'AiVIS Cite Ledger gives agencies a white-label platform to scan client websites for AI citation readiness. See exactly why ChatGPT and Perplexity are or are not citing each client, get prioritized fixes, and deliver evidence-backed reports under your own brand.',
    pain: "Your clients ask: \"Why doesn't ChatGPT cite us?\" You don't have a good answer. Traditional SEO tools measure Google ranking, not AI citations. That's a gap in your service offering.",
    solution:
      "Use AiVIS Cite Ledger to offer clients a new service: AI visibility audits. Test real AI systems, show clients the evidence of what's blocking citations, and deliver specific, code-ready fixes they can implement immediately.",
    keyFeatures: [
      {
        label: 'Multi-client workspace',
        detail:
          'Manage all client entities from one dashboard with per-entity CITE LEDGER segregation.',
      },
      {
        label: 'White-label reports',
        detail:
          'Export citation evidence reports with your agency brand, not AiVIS Cite Ledger branding.',
      },
      {
        label: 'Bulk scanning',
        detail:
          'Queue multiple URL scans simultaneously and receive email summaries on completion.',
      },
      {
        label: 'Competitor comparison',
        detail: 'Show clients exactly which competitors are displacing them in AI answers,and why.',
      },
      {
        label: 'API access',
        detail:
          'Integrate AiVIS Cite Ledger citation data into your existing reporting stack via the REST API.',
      },
    ],
    testimonialContext:
      'Used by digital agencies managing AI visibility for SaaS, e-commerce, and media clients.',
    recommendedTier: 'Signal or Agency',
    relatedPaths: [
      { label: 'Signal Tier', path: '/signal-tier' },
      { label: 'AiVIS Cite Ledger AI Visibility Audit Methodology', path: '/audit-methodology' },
      { label: 'Citation Likelihood Audit', path: '/citation-likelihood-audit' },
      { label: 'Pricing', path: '/pricing' },
    ],
  },
  {
    slug: 'seo-professionals',
    path: '/for-seo-professionals',
    title: 'AiVIS Cite Ledger for SEO Professionals, AI Citation Layer',
    audience: 'SEO Professionals',
    directAnswer:
      "AiVIS Cite Ledger extends your SEO toolkit by adding AI citation tracking. Test whether real AI systems cite your clients for their target queries, see exactly what's blocking citations, and generate schema and content fixes that increase AI citation probability.",
    pain: "Your clients rank #1 on Google but don't appear in ChatGPT answers. You can explain search SEO. You can't explain this gap because no existing SEO tool measures AI citations.",
    solution:
      "AiVIS Cite Ledger bridges that gap. It shows you exactly why AI systems are or aren't citing your client, what structural fixes will help (schema, content layout, fact density), and lets you re-scan after implementing changes to prove improvement.",
    keyFeatures: [
      {
        label: 'Citation probe engine',
        detail:
          'Test real AI systems with intent-matched queries and record exact citation outcomes.',
      },
      {
        label: 'Gap-to-fix mapping',
        detail:
          'Every citation gap links to a specific structural fix,schema, parsability, trust, or entity clarity.',
      },
      {
        label: 'Before/after tracking',
        detail:
          'Re-scan after implementing fixes to measure citation rate improvement with ledger evidence.',
      },
      {
        label: 'Schema recommendations',
        detail: 'Get ready-to-paste JSON-LD for each schema type recommended for the target page.',
      },
      {
        label: 'Robots.txt AI audit',
        detail:
          'Instantly see which AI crawlers are blocked and get the exact robots.txt directives to fix it.',
      },
    ],
    testimonialContext:
      'Used by SEO consultants and in-house SEO teams adding AI visibility to their service offering.',
    recommendedTier: 'Alignment',
    relatedPaths: [
      { label: 'Alignment Tier', path: '/alignment-tier' },
      { label: 'AiVIS Cite Ledger AI Visibility Audit Methodology', path: '/audit-methodology' },
      { label: 'Structured Data Audit', path: '/structured-data-audit' },
      { label: 'Indexation Audit', path: '/indexation-audit' },
    ],
  },
  {
    slug: 'content-teams',
    path: '/for-content-teams',
    title: 'AiVIS Cite Ledger for Content Teams, Make Every Page Citable',
    audience: 'Content Teams',
    directAnswer:
      'AiVIS Cite Ledger audits every page you publish for AI citation readiness. It checks whether AI systems like ChatGPT can find, understand, and quote your content,and gives you a prioritized list of specific changes to make each page more citable.',
    pain: "You write great content. AI systems cite your competitors. The difference isn't quality,it's structure. Competitors have better heading organization, schema markup, and answer density.",
    solution:
      'AiVIS Cite Ledger gives you a checklist for each page: heading structure that AI systems can parse, schema markup that preserves authorship, direct-answer sections, and trust signals. Fix these, and AI systems will cite you.',
    keyFeatures: [
      {
        label: 'Parsability scoring',
        detail: 'Measure how easily AI systems can extract clean claims from each section.',
      },
      {
        label: 'FAQ generation',
        detail: 'AI-assisted FAQ generation from existing content, formatted for FAQPage schema.',
      },
      {
        label: 'Content briefs from audit data',
        detail:
          'Generate content briefs that target specific citation gaps identified by the probe engine.',
      },
      {
        label: 'Trust signal checklist',
        detail:
          'Author byline, publication date, source citations, and organizational identity,checked per page.',
      },
      {
        label: 'Batch page scanning',
        detail: 'Scan multiple content URLs in one session and compare citation readiness scores.',
      },
    ],
    testimonialContext:
      'Used by content marketing teams at SaaS companies, publishers, and media organizations.',
    recommendedTier: 'Starter or Alignment',
    relatedPaths: [
      { label: 'Starter Tier', path: '/starter-tier' },
      { label: 'AiVIS Cite Ledger AI Visibility Audit Methodology', path: '/audit-methodology' },
      { label: 'AI Parsability Audit', path: '/ai-parsability-audit' },
      { label: 'Trust Vectors Audit', path: '/trust-vectors-audit' },
    ],
  },
  {
    slug: 'brands',
    path: '/for-brands',
    title: 'AiVIS Cite Ledger for Brands, Control Your AI Narrative',
    audience: 'Brand Teams',
    directAnswer:
      'AiVIS Cite Ledger helps brand teams see how AI systems describe their brand. It detects when AI gets your brand wrong, when competitors are winning your citations, and shows you the structural fixes to control your AI narrative accurately.',
    pain: "ChatGPT describes your brand inaccurately, or doesn't mention you at all when it should. You can't control what AI systems say about you because you have no visibility into why they chose those words.",
    solution:
      'AiVIS Cite Ledger shows you exactly what AI systems see when they describe your brand. It detects inaccuracies and competitor displacement, and tells you the specific schema and content changes that will make your brand clearer and more citable to AI.',
    keyFeatures: [
      {
        label: 'Brand monitoring',
        detail: 'Continuous AI citation monitoring across ChatGPT, Perplexity, and Bing Copilot.',
      },
      {
        label: 'Misrepresentation detection',
        detail:
          'Alert when AI systems describe your brand inaccurately or conflate it with competitors.',
      },
      {
        label: 'Displacement tracking',
        detail: "Track which competitors are appearing in your brand's citation slots.",
      },
      {
        label: 'Entity clarity score',
        detail:
          'Measure how unambiguously AI systems identify your brand in response to entity queries.',
      },
      {
        label: 'Schema brand layer',
        detail:
          'Organization, sameAs, and Knowledge Graph alignment recommendations for brand entity clarity.',
      },
    ],
    testimonialContext:
      'Used by brand managers and CMOs at growth-stage companies and agencies managing AI brand presence.',
    recommendedTier: 'Alignment or Signal',
    relatedPaths: [
      { label: 'Alignment Tier', path: '/alignment-tier' },
      { label: 'Entity Resolution Audit', path: '/entity-resolution-audit' },
      { label: 'Distributed Signals Audit', path: '/distributed-signals-audit' },
      { label: 'AiVIS Cite Ledger AI Visibility Audit Methodology', path: '/audit-methodology' },
    ],
  },
  {
    slug: 'saas-companies',
    path: '/for-saas-companies',
    title: 'AiVIS Cite Ledger for SaaS Companies, AI Citation as a Growth Channel',
    audience: 'SaaS Companies',
    directAnswer:
      'AiVIS Cite Ledger audits your product pages to see whether AI systems cite you in category recommendations, comparisons, and product research. It checks your product schema, feature clarity, and documentation citability,then shows you what to fix to appear in AI results.',
    pain: "When someone asks \"what's the best [category] tool?\", ChatGPT cites 3–5 competitors. You're not in that list, and you don't know why. Getting in requires structural changes most SaaS teams have never done.",
    solution:
      "AiVIS Cite Ledger finds the gaps: missing product schema, weak feature descriptions, incomplete pricing or comparison content. Fix those, and you'll appear in category recommendations alongside your competitors.",
    keyFeatures: [
      {
        label: 'SoftwareApplication schema',
        detail:
          'Check and generate SoftwareApplication JSON-LD with offers, featureList, and applicationCategory.',
      },
      {
        label: 'Category query coverage',
        detail:
          'Test whether your product appears in category-level AI queries ("best [X] tool for [Y]").',
      },
      {
        label: 'Feature extractability',
        detail:
          "Measure how cleanly AI systems can extract and state your product's key differentiating features.",
      },
      {
        label: 'Comparison page optimization',
        detail:
          'Audit vs. pages for citation readiness,helping you appear in comparative AI answers.',
      },
      {
        label: 'Documentation citability',
        detail: 'Check whether your docs pages are AI-parsable and generating citation authority.',
      },
    ],
    testimonialContext:
      'Used by growth and marketing teams at B2B SaaS companies aiming to capture AI recommendation slots.',
    recommendedTier: 'Alignment or Signal',
    relatedPaths: [
      { label: 'Signal Tier', path: '/signal-tier' },
      { label: 'Structured Data Audit', path: '/structured-data-audit' },
      { label: 'Citation Likelihood Audit', path: '/citation-likelihood-audit' },
      { label: 'AiVIS Cite Ledger AI Visibility Audit Methodology', path: '/audit-methodology' },
    ],
  },
  {
    slug: 'publishers',
    path: '/for-publishers',
    title: 'AiVIS Cite Ledger for Publishers, Make Your Journalism Citable by AI',
    audience: 'Publishers and Media',
    directAnswer:
      'AiVIS Cite Ledger helps publishers ensure their journalism appears in AI-generated news summaries and research answers. It checks Article schema, author credentials, paywall blocking, and crawler access,and shows you exactly what to fix so AI systems cite your reporting.',
    pain: 'You produce the authoritative reporting AI systems should cite. But AI cites aggregator sites instead because their structure is cleaner and their robots.txt allows crawlers. Your paywall also blocks AI access.',
    solution:
      'AiVIS Cite Ledger identifies three structural barriers most publishers face: robots.txt blocking AI crawlers, JavaScript paywalls that prevent extraction, and missing schema that strips authorship. Fix these, and your journalism will appear in AI answers.',
    keyFeatures: [
      {
        label: 'NewsArticle schema check',
        detail:
          'Validate Article/NewsArticle JSON-LD with author, datePublished, and publisher properties.',
      },
      {
        label: 'Paywall/JS gate detection',
        detail: 'Identify content gated behind JavaScript or login walls that blocks AI crawlers.',
      },
      {
        label: 'Author authority signals',
        detail: 'Check journalist bylines, credentials, and Person schema for E-E-A-T alignment.',
      },
      {
        label: 'Citation source coverage',
        detail:
          'Verify that articles cite primary sources in a format AI systems can parse as authoritative.',
      },
      {
        label: 'llms.txt configuration',
        detail:
          'Generate and configure llms.txt to direct AI agents to your highest-value citable content.',
      },
    ],
    testimonialContext:
      'Used by digital publishers, independent journalists, and media organizations building AI citation presence.',
    recommendedTier: 'Alignment',
    relatedPaths: [
      { label: 'Alignment Tier', path: '/alignment-tier' },
      { label: 'Trust Vectors Audit', path: '/trust-vectors-audit' },
      { label: 'Indexation Audit', path: '/indexation-audit' },
      { label: 'AiVIS Cite Ledger AI Visibility Audit Methodology', path: '/audit-methodology' },
    ],
  },
];

// ─── Why-ai-* blog pages ──────────────────────────────────────────────────────
export interface WhyAIConfig {
  slug: string;
  path: string;
  title: string;
  topic: string;
  directAnswer: string;
  body: string;
  keyPoints: string[];
  relatedPaths: { label: string; path: string }[];
}

export const WHY_AI_PAGES: WhyAIConfig[] = [
  {
    slug: 'citation-tracking',
    path: '/why-ai-citation-tracking',
    title: 'Why AI Citation Tracking Matters, AiVIS Cite Ledger',
    topic: 'AI Citation Tracking',
    directAnswer:
      'AI citation tracking matters because AI answer engines are replacing search engine clicks as the primary way users discover information. If your brand is not tracked in AI citations, you cannot measure or improve your presence in the answers that now drive discovery.',
    body: 'Traditional analytics tracks visits and clicks. AI citation tracking tracks a fundamentally different event: the moment an AI system names your brand, cites your URL, or paraphrases your content in a generated answer. These citation events are invisible to Google Analytics and SEMrush,they require direct AI model probing with structured query sets.',
    keyPoints: [
      'AI-generated answers now appear for 30–50% of informational queries, reducing organic click-through by 20–60% for top-ranked pages.',
      'Without citation tracking, you cannot know whether your brand is being cited, displaced, or misrepresented in AI answers.',
      'Citation tracking enables before/after measurement,the only way to prove that structural changes improved AI visibility.',
      'CITE LEDGER records every citation event with a SHA-256 content fingerprint, enabling attribution drift detection over time.',
    ],
    relatedPaths: [
      { label: 'Citation Likelihood Audit', path: '/citation-likelihood-audit' },
      { label: 'What Is CITE LEDGER', path: '/what-is-cite-ledger' },
      { label: 'AiVIS Cite Ledger AI Visibility Audit Methodology', path: '/audit-methodology' },
    ],
  },
  {
    slug: 'answer-engine-optimization',
    path: '/why-ai-answer-engine-optimization',
    title: 'Why Answer Engine Optimization Is the New SEO, AiVIS Cite Ledger',
    topic: 'Answer Engine Optimization',
    directAnswer:
      'Answer engine optimization (AEO) is replacing traditional SEO as the primary traffic driver because AI systems now generate direct answers for a majority of informational queries,bypassing search results entirely. Optimizing for citations in these answers requires different signals than optimizing for search rank.',
    body: 'SEO was built to optimize for a ranking algorithm that sorts 10 blue links. AEO optimizes for an inference system that generates one composite answer. The signals are different: entity clarity, direct answer density, schema markup, and trust vectors matter far more than keyword density and backlink count.',
    keyPoints: [
      'AI answer engines serve as the new first-click layer for informational queries, with 40–60% of users reading the AI answer without clicking a source.',
      'The structural signals that drive AEO (schema, parsability, entity clarity) are measurable, fixable, and reproducible,unlike traditional authority signals.',
      'AEO amplifies SEO: pages optimized for AI citation are also more parsable by search bots, producing dual benefits.',
      'AiVIS Cite Ledger provides the only evidence-backed AEO audit system with direct AI model probing and immutable CITE LEDGER records.',
    ],
    relatedPaths: [
      { label: 'What Is AEO', path: '/what-is-aeo' },
      { label: 'AiVIS Cite Ledger AI Visibility Audit Methodology', path: '/audit-methodology' },
      { label: 'AI Parsability Audit', path: '/ai-parsability-audit' },
    ],
  },
  {
    slug: 'structured-data',
    path: '/why-ai-structured-data',
    title: 'Why Structured Data Is Critical for AI Citations, AiVIS Cite Ledger',
    topic: 'Structured Data for AI',
    directAnswer:
      'Structured data (JSON-LD schema) is critical for AI citations because it gives AI systems an explicit, machine-readable declaration of what your page is and who published it,eliminating the need for inference that frequently produces entity confusion and citation failure.',
    body: 'AI models that parse your content without schema must infer entity identity from natural language patterns. This inference is probabilistic and inconsistent across queries. A page with complete Organization, Article, and FAQPage schema eliminates ambiguity at the entity layer,the single most common cause of citation failure for known brands.',
    keyPoints: [
      'Pages with complete Organization schema are 3× more likely to produce accurate entity citations in AiVIS Cite Ledger benchmark data.',
      'FAQPage schema makes specific Q&A pairs directly extractable by AI systems without semantic parsing.',
      'Missing datePublished in Article schema causes AI systems to treat content as undated,reducing trust weighting.',
      'The @id anchor pattern in JSON-LD links pages into a coherent entity graph that AI systems can traverse.',
    ],
    relatedPaths: [
      { label: 'Structured Data Audit', path: '/structured-data-audit' },
      { label: 'What Is Structured Data', path: '/what-is-structured-data' },
      { label: 'AiVIS Cite Ledger AI Visibility Audit Methodology', path: '/audit-methodology' },
    ],
  },
  {
    slug: 'parsability-matters',
    path: '/why-ai-parsability-matters',
    title: 'Why AI Content Parsability Determines Citation Outcomes, AiVIS Cite Ledger',
    topic: 'AI Content Parsability',
    directAnswer:
      'AI content parsability determines citation outcomes because LLMs extract fragments from pages,not full documents. Content that buries claims inside narrative prose produces distorted or incomplete extractions. Direct-answer-first structure produces clean, accurate fragments that match query intent and get cited.',
    body: 'The insight behind AI parsability is counterintuitive: making content shorter and more direct,not longer and more comprehensive,often improves citation probability. An AI system presented with a 4,000-word article and a 400-word answer block will consistently cite the answer block when the query is informational.',
    keyPoints: [
      "The first 1–3 sentences of each section are disproportionately likely to be extracted as the AI's answer to a related query.",
      'Question-style headings (H2: "What is X?") increase extraction accuracy by signaling the answer type before the content begins.',
      'Paragraph atomicity (one claim per paragraph) reduces the risk of claims being conflated with unrelated information during extraction.',
      'JavaScript-gated content is invisible to AI crawlers that do not execute scripts,a silent parsability failure that requires server-side rendering or static HTML for critical content.',
    ],
    relatedPaths: [
      { label: 'AI Parsability Audit', path: '/ai-parsability-audit' },
      { label: 'What Is AI Parsability', path: '/what-is-ai-parsability' },
      { label: 'AiVIS Cite Ledger AI Visibility Audit Methodology', path: '/audit-methodology' },
    ],
  },
];

// ─── Audit-for-* pages (dimension × use case) ────────────────────────────────
export const AUDIT_USE_CASES = [
  { slug: 'agencies', label: 'Agencies' },
  { slug: 'saas-companies', label: 'SaaS Companies' },
  { slug: 'ecommerce', label: 'E-commerce' },
  { slug: 'content-creators', label: 'Content Creators' },
  { slug: 'brands', label: 'Brands' },
];

// ─── How-* guide pages ────────────────────────────────────────────────────────
export interface HowToGuideConfig {
  slug: string;
  path: string;
  title: string;
  topic: string;
  directAnswer: string;
  steps: { name: string; detail: string }[];
  faq: { q: string; a: string }[];
  relatedPaths: { label: string; path: string }[];
}

export const HOW_TO_GUIDES: HowToGuideConfig[] = [
  {
    slug: 'ai-answer-engines-cite-sources',
    path: '/how-ai-answer-engines-cite-sources',
    title: 'How AI Answer Engines Cite Sources, AiVIS Cite Ledger Guide',
    topic: 'How AI Answer Engines Select Citation Sources',
    directAnswer:
      'AI answer engines cite sources by first retrieving candidate passages from their training data or live search index, then ranking them by entity clarity, semantic alignment to the query, content authority, and structural parsability. Pages that score highest across all four dimensions are cited.',
    steps: [
      {
        name: 'Query intent classification',
        detail:
          'The AI system classifies the query as informational, navigational, comparative, or transactional to determine which content types to prioritize.',
      },
      {
        name: 'Candidate retrieval',
        detail:
          'The system retrieves candidate passages from its training corpus or live search index using vector similarity matching.',
      },
      {
        name: 'Entity alignment check',
        detail:
          'Candidates are filtered by entity relevance,pages about a different entity with a similar name are deprioritized.',
      },
      {
        name: 'Authority scoring',
        detail:
          'Candidates are scored for trust signals: author identity, publication date, source citations, and organizational accountability.',
      },
      {
        name: 'Parsability evaluation',
        detail:
          'The system favors candidates with clean, extractable claim structure over narrative-heavy content that requires multi-step inference.',
      },
      {
        name: 'Citation selection',
        detail:
          'Top-scored candidates are included in the response with attribution,or paraphrased without attribution if citation confidence is below threshold.',
      },
    ],
    faq: [
      {
        q: 'Can I see which AI systems cite my site?',
        a: 'Yes. AiVIS Cite Ledger probes ChatGPT, Perplexity, and Bing Copilot with intent-matched queries and records whether your entity appears in the response,stored in the CITE LEDGER with full context.',
      },
      {
        q: 'Do AI systems cite the same sources as Google?',
        a: "Not reliably. AI citation selection uses different signals than Google's PageRank. High-DA sites are not automatically cited, and low-DA sites with strong entity clarity and structured data are frequently cited.",
      },
      {
        q: 'How can I increase my citation probability?',
        a: 'Run an AiVIS Cite Ledger audit to identify your specific citation gaps, then implement the prioritized fixes: entity clarity schema, FAQ structure, trust signals, and AI crawler access.',
      },
    ],
    relatedPaths: [
      { label: 'Citation Likelihood Audit', path: '/citation-likelihood-audit' },
      { label: 'What Is AEO', path: '/what-is-aeo' },
      { label: 'AiVIS Cite Ledger AI Visibility Audit Methodology', path: '/audit-methodology' },
    ],
  },
  {
    slug: 'improve-ai-visibility',
    path: '/how-improve-ai-visibility',
    title: 'How to Improve AI Visibility, Step-by-Step Guide',
    topic: 'How to Improve AI Visibility',
    directAnswer:
      'To improve AI visibility, you need to fix your entity clarity, structured data, content parsability, and trust signals in that order. Each fix targets a specific citation failure mode and is measurable via before/after CITE LEDGER comparison.',
    steps: [
      {
        name: 'Run a baseline citation audit',
        detail:
          'Use AiVIS Cite Ledger to probe your entity across 12+ queries and record the current citation rate in the CITE LEDGER. This is your baseline.',
      },
      {
        name: 'Fix entity clarity first',
        detail:
          'Add Organization JSON-LD with name, url, sameAs, and logo. Standardize your brand name across all pages and social profiles. This is the highest-impact single change.',
      },
      {
        name: 'Add FAQPage schema to core pages',
        detail:
          'Identify 5–10 questions your brand should answer in AI responses. Add them as FAQPage schema to your homepage and key product pages.',
      },
      {
        name: 'Improve content parsability',
        detail:
          'Restructure 3–5 core pages to lead with direct answer sentences, use question-style H2 headings, and keep paragraphs to 3–4 sentences maximum.',
      },
      {
        name: 'Fix AI crawler access',
        detail:
          'Check robots.txt for GPTBot, ClaudeBot, and PerplexityBot blocks. Add an llms.txt file directing agents to your key pages.',
      },
      {
        name: 'Add trust signals',
        detail:
          'Ensure all blog posts and documentation pages have author byline, datePublished, and 1–2 primary source citations per key claim.',
      },
      {
        name: 'Measure and iterate',
        detail:
          'Re-run the AiVIS Cite Ledger citation audit after 2–4 weeks to measure improvement. Compare CITE LEDGER entries to quantify the citation rate change.',
      },
    ],
    faq: [
      {
        q: 'How long does it take to see AI citation improvements?',
        a: 'Structural fixes like JSON-LD and robots.txt take effect within days of crawl. Content changes require re-indexation (1–4 weeks). CITE LEDGER measurements in 2–4 weeks typically show improvement for entity clarity fixes.',
      },
      {
        q: 'Do I need to rewrite all my content?',
        a: 'Rarely. Most citation improvements come from adding schema markup and restructuring existing content sections,not from rewriting. AiVIS Cite Ledger identifies exactly which sections need restructuring.',
      },
      {
        q: 'Which AI systems should I prioritize?',
        a: 'ChatGPT (OpenAI), Perplexity, and Bing Copilot cover approximately 70% of AI answer engine usage. AiVIS Cite Ledger audits all three by default.',
      },
    ],
    relatedPaths: [
      { label: 'Start an AI Visibility Audit', path: '/audit-methodology' },
      { label: 'Entity Resolution Audit', path: '/entity-resolution-audit' },
      { label: 'Structured Data Audit', path: '/structured-data-audit' },
    ],
  },
  {
    slug: 'optimize-for-answer-engines',
    path: '/how-optimize-for-answer-engines',
    title: 'How to Optimize for Answer Engines, AEO Guide',
    topic: 'How to Optimize for Answer Engines',
    directAnswer:
      'To optimize for answer engines, structure your content around direct answers: lead every section with the answer, use question-style headings, add FAQPage schema, establish clear entity identity with Organization JSON-LD, and ensure all AI crawlers have access. These five changes cover 80% of AEO impact.',
    steps: [
      {
        name: 'Identify answer-worthy queries',
        detail:
          'Use AiVIS Cite Ledger query builder or existing search analytics to identify the 10–20 questions your target audience asks that AI systems should cite you for.',
      },
      {
        name: 'Write direct-answer content blocks',
        detail:
          'For each query, write a 40–60 word direct answer. This is the content AI systems extract. It must be self-contained and accurate as a standalone paragraph.',
      },
      {
        name: 'Structure headings as questions',
        detail:
          'Convert informational H2s from statements to questions: "The Benefits of X" → "What Are the Benefits of X?". This signals answer-type to AI extraction systems.',
      },
      {
        name: 'Add FAQPage JSON-LD',
        detail:
          'For your top 10 priority queries, create matching Question/Answer pairs in FAQPage schema. This is the most direct path to FAQ box citations in AI responses.',
      },
      {
        name: 'Establish entity context',
        detail:
          'Add Organization schema, link to your Wikipedia/LinkedIn/GitHub presence with sameAs, and ensure your brand name appears consistently across all page sections.',
      },
      {
        name: 'Open AI crawler access',
        detail:
          'Remove any robots.txt rules blocking GPTBot, ClaudeBot, or PerplexityBot. Add an llms.txt at your root domain.',
      },
    ],
    faq: [
      {
        q: 'How is AEO different from SEO?',
        a: 'SEO optimizes for ranking position in a list of results. AEO optimizes for citation inclusion in a single generated answer. The signals are different: entity clarity and answer structure beat keyword density and backlinks for AI citation.',
      },
      {
        q: 'Does AEO work for all types of content?',
        a: 'AEO is most impactful for informational content (definitions, how-tos, comparisons). Product pages benefit from SoftwareApplication and Offer schema. News content benefits from NewsArticle schema with author and date.',
      },
      {
        q: 'Can AEO hurt my traditional SEO?',
        a: 'No. AEO improvements (better structure, schema, entity clarity) are additive to traditional SEO. Pages that are easier to parse are easier to rank,the signals amplify each other.',
      },
    ],
    relatedPaths: [
      { label: 'What Is AEO', path: '/what-is-aeo' },
      { label: 'AI Parsability Audit', path: '/ai-parsability-audit' },
      { label: 'AiVIS Cite Ledger AI Visibility Audit Methodology', path: '/audit-methodology' },
    ],
  },
  {
    slug: 'ai-reads-your-website',
    path: '/how-ai-reads-your-website',
    title: 'How AI Systems Read Your Website, Technical Breakdown',
    topic: 'How AI Systems Read and Process Web Content',
    directAnswer:
      'AI systems read your website in six stages: crawl (fetching HTML), extract (parsing structure and signals), evidence (assigning credibility IDs to findings), score (computing readiness), graph (building entity relationships), and persist (recording everything). AiVIS Cite Ledger runs this entire LangGraph state machine on every audit so each stage is observable and every failure is recorded as evidence.',
    steps: [
      {
        name: 'Crawl stage',
        detail:
          'Raw HTML fetch, redirect resolution, status code capture. AI crawlers check robots.txt first. Pages blocked, returned as 404s, or rendered entirely via JavaScript are recorded as crawl failures — the pipeline does not infer content from absence.',
      },
      {
        name: 'Extract stage',
        detail:
          'Signal extraction across 30+ categories: JSON-LD markup, heading hierarchy, FAQ blocks, entity mentions, author fields, canonical chain. Missing or malformed markup is not hallucinated — absence is recorded as a gap finding with explicit evidence ID (EV-{hash}).',
      },
      {
        name: 'Evidence stage',
        detail:
          'Each extracted signal gets a deterministic EV-{hash} ID and is classified as Benchmark (measurable, quantified), Rationale (explains a relationship), Authority (verifies legitimacy), or Gap (explicit absence requiring fix). This is BRAG classification — it ties findings to action paths.',
      },
      {
        name: 'Score stage',
        detail:
          'Category scores are computed only from signals with Benchmark evidence. Zero Benchmark evidence yields a structural floor score, not a fabricated number. This prevents false confidence on incomplete data.',
      },
      {
        name: 'Graph stage',
        detail:
          'Entities and relationships from extracted signals are written to Postgres-native GraphRAG. Nodes are canonical entities (brand, author, publisher); edges are typed relationships (mentions, cites, authored-by, same-as). The graph accumulates across audits — repeated mentions raise entity authority, solving authority bottlenecks automatically.',
      },
      {
        name: 'Persist stage',
        detail:
          'Audit result, evidence trail, score lineage, and graph counts are written to CITE LEDGER. Append-only. Triggers prevent mutation. If persist fails, the entire job rolls back — no partial writes.',
      },
    ],
    faq: [
      {
        q: 'What is the Evidence Graph link I see after an audit?',
        a: 'The evidence graph link opens the full LangGraph pipeline trace for that specific audit: stage timings, node/edge counts, GraphRAG knowledge graph view, and direct link to the LangSmith run for full observability. It is not a generic analytics page — it is the bound run record.',
      },
      {
        q: 'Why does AiVIS record gaps as evidence instead of ignoring them?',
        a: 'Because absence is information. If a page has no FAQ schema, that is not "no finding" — it is explicit evidence of a missing signal. AiVIS records it, assigns it a BRAG Gap class, and routes it to a fix path. This is why retest audits show exact point movement: gaps become benchmark evidence after fixes.',
      },
      {
        q: 'Can the graph help me improve citation rates?',
        a: 'Yes. The entity graph shows which nodes cluster together, which have low authority due to collision (same name, different entities), and which need sameAs linking. Entity linking in schema JSON-LD resolves collisions on next audit.',
      },
      {
        q: 'Does observability slow down audits?',
        a: 'No. LangGraph checkpoint writes are async. LangSmith tracing is optional (gated by LANGCHAIN_API_KEY env). The pipeline runs at standard speed with optional instrumentation.',
      },
    ],
    relatedPaths: [
      { label: 'Evidence Graph (Your Audits)', path: '/app/graph' },
      { label: 'BRAG Evidence Trails', path: '/methodology/brag-evidence-trails' },
      { label: 'CITE LEDGER', path: '/methodology/cite-ledger' },
    ],
  },
];
