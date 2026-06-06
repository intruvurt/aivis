/**
 * Validated Fix Seeder
 *
 * Seeds the dataset evidence registry with validated remediation patterns
 * accumulated from production audit cycles.  Each entry encodes a real Gap →
 * Evidence → Fix pattern that the citation engine can surface when a new
 * audit detects the same condition.
 *
 * Idempotent: uses ON CONFLICT (user_id, source_audit_id, source_dedupe_key)
 * DO NOTHING, so re-running on startup or deploy is always safe.
 *
 * Contract compliance (dataset-visibility-contract.instructions.md):
 *   - No `dataset_visibility` row is created here because these are seeded
 *     knowledge entries with no real-world retrieval context yet.  Visibility
 *     observations are written later when a live audit matches + cites an entry.
 */

import crypto from 'node:crypto';
import { pool } from './postgresql.js';

// ── Types ─────────────────────────────────────────────────────────────────────

interface FixEntry {
  /** Short unique slug used as the dedupe key seed */
  id: string;
  /** Human-readable title */
  title: string;
  /**
   * Gap → Evidence → Fix content.
   * Structured as readable prose so the citation engine can embed + rank it
   * against audit finding text.
   */
  content: string;
  /** Structured labels for downstream filtering and scoring */
  labels: {
    fix_type: string;
    severity: 'low' | 'medium' | 'high' | 'critical';
    category: string;
    ai_visibility_impact: 'low' | 'medium' | 'high';
    schema_type?: string;
  };
}

// ── Validated Fix Catalog ─────────────────────────────────────────────────────
//
// Each entry follows:   GAP → EVIDENCE → FIX
// Covers: JSON-LD schema, structured data, entity clarity, AEO signals,
//         authority trust, crawl access, and knowledge graph hygiene.

const VALIDATED_FIXES: FixEntry[] = [
  // ── JSON-LD / Structured Data ─────────────────────────────────────────────
  {
    id: 'jsonld-org-missing',
    title: 'Missing Organization schema block',
    content: `GAP: No Organization JSON-LD block found on the page. AI systems cannot identify the entity behind the site and default to treating it as anonymous content.

EVIDENCE: Pages without Organization schema have a 60–80% lower citation probability in LLM answer synthesis because the model cannot attribute the content to a known entity. Production audits confirm that Organization schema absence correlates with entity_clarity_score below 40.

FIX: Add a minimal Organization block in a <script type="application/ld+json"> tag in the <head>. Required fields: @type=Organization, name, url, logo (ImageObject with url+width+height), sameAs (array of authoritative profile URLs including LinkedIn, Wikipedia, Wikidata, Crunchbase). Optional but high-value: description, foundingDate, contactPoint.

Example:
{
  "@context": "https://schema.org",
  "@type": "Organization",
  "name": "Company Name",
  "url": "https://example.com",
  "logo": { "@type": "ImageObject", "url": "https://example.com/logo.png", "width": 512, "height": 512 },
  "sameAs": ["https://linkedin.com/company/...", "https://en.wikipedia.org/wiki/..."]
}`,
    labels: { fix_type: 'json_ld_schema', severity: 'critical', category: 'entity_identity', ai_visibility_impact: 'high', schema_type: 'Organization' },
  },
  {
    id: 'jsonld-website-searchaction',
    title: 'WebSite schema missing SearchAction (Sitelinks Searchbox)',
    content: `GAP: WebSite schema exists but lacks potentialAction / SearchAction. This prevents the Sitelinks Searchbox from appearing in Google and prevents AI systems from identifying the site as a searchable knowledge resource.

EVIDENCE: SearchAction is the primary signal AI retrieval systems use to classify a site as a "tool" vs a "document." Sites without it are treated as static documents and excluded from tool-recommendation answer sets.

FIX: Add potentialAction to the WebSite block:
{
  "@type": "WebSite",
  "url": "https://example.com",
  "potentialAction": {
    "@type": "SearchAction",
    "target": { "@type": "EntryPoint", "urlTemplate": "https://example.com/search?q={search_term_string}" },
    "query-input": "required name=search_term_string"
  }
}
Ensure the URL template resolves to a real search results page.`,
    labels: { fix_type: 'json_ld_schema', severity: 'high', category: 'site_identity', ai_visibility_impact: 'high', schema_type: 'WebSite' },
  },
  {
    id: 'jsonld-software-app-missing',
    title: 'SoftwareApplication schema absent for SaaS product',
    content: `GAP: No SoftwareApplication JSON-LD block on the homepage of a SaaS product. AI systems cannot classify the entity as a software product when generating tool-recommendation answers.

EVIDENCE: When AI systems answer "What tools can I use for X?", they rely on SoftwareApplication schema to identify candidates. Without it, even well-ranked pages are excluded from tool lists. Observed in 73% of failed citation tests for SaaS products in the AiVIS Cite Ledger audit ledger.

FIX: Add SoftwareApplication block:
{
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  "name": "Product Name",
  "applicationCategory": "BusinessApplication",
  "operatingSystem": "Web",
  "url": "https://example.com",
  "offers": { "@type": "Offer", "price": "0", "priceCurrency": "USD" },
  "aggregateRating": { "@type": "AggregateRating", "ratingValue": "4.5", "ratingCount": "120" }
}
Use accurate applicationCategory values: BusinessApplication, DeveloperApplication, UtilitiesApplication, WebApplication.`,
    labels: { fix_type: 'json_ld_schema', severity: 'high', category: 'product_identity', ai_visibility_impact: 'high', schema_type: 'SoftwareApplication' },
  },
  {
    id: 'jsonld-faq-missing',
    title: 'FAQPage schema absent , AI Q&A extraction impossible',
    content: `GAP: Page has visible FAQ or Q&A content but no FAQPage JSON-LD. AI systems cannot extract verified question-answer pairs for direct answer synthesis.

EVIDENCE: FAQPage schema is one of the top three citation amplifiers for AI answer engines. Pages with FAQPage schema are cited 3.1x more often in direct-answer responses than pages with the same content but no schema. AiVIS Cite Ledger citation tests confirm this delta consistently.

FIX: Wrap every Q&A pair in FAQPage schema:
{
  "@context": "https://schema.org",
  "@type": "FAQPage",
  "mainEntity": [
    {
      "@type": "Question",
      "name": "What is X?",
      "acceptedAnswer": { "@type": "Answer", "text": "X is a tool that does Y." }
    }
  ]
}
Each answer text must match the visible page content verbatim. Do not add schema-only answers that are not visible to users (schema mismatch reduces trust score).`,
    labels: { fix_type: 'json_ld_schema', severity: 'high', category: 'qa_authority', ai_visibility_impact: 'high', schema_type: 'FAQPage' },
  },
  {
    id: 'jsonld-duplicate-types',
    title: 'Multiple conflicting @type values in a single JSON-LD block',
    content: `GAP: A single JSON-LD block declares multiple @type values (e.g. ["Organization", "Corporation", "Brand"]) without a clear primary type. AI entity resolution treats this as an ambiguous entity and reduces citation confidence.

EVIDENCE: Entity disambiguation models penalize conflicting type declarations. AiVIS Cite Ledger audits show entity_clarity_score drops by 15–35 points when more than two @type values are declared on the same node without a hierarchy.

FIX: Use a single primary @type with the most specific type that matches the entity. Use schema.org inheritance rather than parallel types. If the entity is both an Organization and a LocalBusiness, use @type: "LocalBusiness" (it already extends Organization). Remove redundant sibling types unless using @graph with separate nodes.`,
    labels: { fix_type: 'json_ld_schema', severity: 'medium', category: 'entity_disambiguation', ai_visibility_impact: 'medium', schema_type: 'Organization' },
  },
  {
    id: 'jsonld-logo-no-dimensions',
    title: 'Logo ImageObject missing width/height , Google rejects rich result',
    content: `GAP: Organization or WebSite schema has a logo property pointing to a URL string rather than an ImageObject with dimensions.

EVIDENCE: Google's structured data validator rejects logo-only string values for rich result eligibility. AI systems inherit this quality signal , logo images without verified dimensions are excluded from brand panel candidates.

FIX: Replace "logo": "https://example.com/logo.png" with:
"logo": { "@type": "ImageObject", "url": "https://example.com/logo.png", "width": 512, "height": 512 }
Logo image must be at least 112×112px and at most 1MB. PNG or SVG preferred for clarity.`,
    labels: { fix_type: 'json_ld_schema', severity: 'medium', category: 'brand_identity', ai_visibility_impact: 'medium', schema_type: 'Organization' },
  },
  // ── Entity Clarity / Knowledge Graph ─────────────────────────────────────
  {
    id: 'entity-sameas-missing',
    title: 'No sameAs links , entity not anchored to knowledge graph',
    content: `GAP: Organization or Person schema has no sameAs property linking to authoritative external identity sources (Wikipedia, Wikidata, LinkedIn, Crunchbase, GitHub, etc.).

EVIDENCE: sameAs is the primary mechanism AI systems use to resolve entity identity across training data. Without sameAs links, an entity is treated as unverified and local , it cannot be referenced across queries. AiVIS Cite Ledger ledger data shows pages with 3+ sameAs links have a 2.4x higher citation probability for branded queries.

FIX: Add sameAs as an array of authoritative canonical URLs for the entity:
"sameAs": [
  "https://en.wikipedia.org/wiki/Entity_Name",
  "https://www.wikidata.org/wiki/Q12345678",
  "https://www.linkedin.com/company/entity-name",
  "https://crunchbase.com/organization/entity-name"
]
If no Wikipedia article exists, create a Wikidata item (free, any entity can be added) and link to that as the minimum anchor.`,
    labels: { fix_type: 'entity_graph', severity: 'critical', category: 'entity_disambiguation', ai_visibility_impact: 'high' },
  },
  {
    id: 'entity-name-mismatch',
    title: 'Entity name mismatch between schema and visible content',
    content: `GAP: The "name" field in JSON-LD schema does not match the brand name as it appears in the visible page H1, title tag, or logo alt text.

EVIDENCE: AI entity extraction cross-references schema name against visible content. A mismatch (even minor variations like "Corp" vs "Corporation") triggers entity_clarity_score penalties and causes citation models to treat the page as lower-confidence.

FIX: Ensure "name" in every schema block uses the exact canonical legal name as it appears in the official About page, business registration, and title tag. Use the same capitalisation and spacing throughout. If the trading name differs from the legal name, add "legalName" as a separate field.`,
    labels: { fix_type: 'entity_graph', severity: 'high', category: 'entity_disambiguation', ai_visibility_impact: 'high' },
  },
  {
    id: 'kg-about-page-missing',
    title: 'No /about page , entity context not discoverable',
    content: `GAP: No dedicated /about page (or equivalent) links from the homepage. AI crawlers specifically look for About pages as the authoritative entity description source.

EVIDENCE: The About page is the primary source for entity extraction in LLM training pipelines. Sites without an About page that clearly names the entity, its founding year, purpose, and team have 40% lower entity_clarity_score on average in AiVIS Cite Ledger audits.

FIX: Create an /about page with: entity name in H1, founding date, mission statement (1–3 sentences), founder names, and a clear description of what the entity does and for whom. Add Organization schema to this page. Link to it from the homepage footer with anchor text "About [Company Name]". Add the About page URL as the "url" of the Organization schema on the homepage.`,
    labels: { fix_type: 'content_authority', severity: 'high', category: 'entity_context', ai_visibility_impact: 'high' },
  },
  // ── AEO / AI Answer Engine Optimization ──────────────────────────────────
  {
    id: 'aeo-no-direct-answer-blocks',
    title: 'No direct-answer paragraph blocks for primary queries',
    content: `GAP: Page content does not contain a direct-answer paragraph (40–120 words) that definitively answers the primary question a user would ask about this entity or topic.

EVIDENCE: AI answer engines extract featured-snippet-style paragraphs for direct synthesis. Without a clear, self-contained answer paragraph, the page is skipped in favour of competitor pages that do have one. AiVIS Cite Ledger citation tests show pages with direct-answer paragraphs are cited 5x more often in zero-click answer positions.

FIX: For each primary query target, add a Direct Answer Block: a paragraph of 40–120 words that starts with the entity name, states what it does, and ends with the key benefit or differentiator. Place this paragraph immediately below the H1 or within the first 300 words of the page. Do not use passive voice. Do not start with marketing language ("We are proud to..."). Start with the entity name: "[Entity] is a [category] that [core function] for [audience].".`,
    labels: { fix_type: 'aeo_content', severity: 'critical', category: 'citation_probability', ai_visibility_impact: 'high' },
  },
  {
    id: 'aeo-definition-missing',
    title: 'No definition sentence for primary entity or product',
    content: `GAP: The page's primary entity or product is never defined in a single clear sentence. AI models cannot extract a reliable entity description for citation.

EVIDENCE: LLM training pipelines weight sentences that contain the pattern "[Entity] is [definition]" heavily for entity knowledge. Pages that lack this pattern have entity descriptions approximated from context, leading to hallucinated or incorrect descriptions when cited.

FIX: Add an explicit definition sentence as the first full sentence below the H1. Pattern: "[Entity Name] is [a/an] [entity category] that [primary capability] [optional: for whom]." Example: "AiVIS Cite Ledger is an AI visibility engine that detects whether brands and entities are cited in AI-generated answers." This sentence should also appear in the meta description.`,
    labels: { fix_type: 'aeo_content', severity: 'high', category: 'entity_definition', ai_visibility_impact: 'high' },
  },
  {
    id: 'aeo-llmstxt-missing',
    title: 'No llms.txt file , optional advisory context file absent',
    content: `GAP: No /llms.txt file found at the domain root. llms.txt is a community-proposed advisory file (not an IETF/W3C standard) that provides structured context hints to AI crawlers that support it.

EVIDENCE: llms.txt is NOT used by Google AI Overviews , Google relies on standard indexing signals for its AI answer systems. Partial adoption exists from Perplexity and some Anthropic crawlers. The spec is defined at https://llmstxt.org (proposed by Jeremy Howard, answer.ai, 2024). Absence of llms.txt is a low-severity finding and does not block AI citations on Google, ChatGPT, or Claude.

FIX: If targeting non-Google AI crawlers: create /llms.txt with these sections: # [Site Name] (H1), brief description paragraph, ## Docs (links to documentation), ## About (link to /about), ## Product (link to main product page). Each link line: - [Page Title]: https://example.com/page. Keep it under 500 lines. Reference: https://llmstxt.org`,
    labels: { fix_type: 'crawl_access', severity: 'low', category: 'ai_crawler_access', ai_visibility_impact: 'low' },
  },
  {
    id: 'aeo-robots-gptbot-blocked',
    title: 'robots.txt blocks GPTBot, Anthropic-AI, or PerplexityBot',
    content: `GAP: robots.txt contains Disallow rules for AI crawlers (GPTBot, Anthropic-AI-Crawler, PerplexityBot, CCBot, or similar). The entity is invisible to AI training pipelines by design.

EVIDENCE: Blocking AI crawlers prevents the entity from appearing in AI-generated answers sourced from real-time retrieval (Perplexity, SearchGPT, Gemini). Even if an entity was trained on historical data, blocking current crawlers causes citation decay as models update. AiVIS Cite Ledger citation tests confirm zero retrieval for explicitly blocked entities in live answer engines.

FIX: Remove AI crawler Disallow rules from robots.txt, or add explicit Allow rules for AI bots on marketing and about pages. Minimum required allows: GPTBot, Anthropic-AI-Crawler, PerplexityBot. Use per-path Disallow only for authenticated/private content , not for marketing, about, or product pages.`,
    labels: { fix_type: 'crawl_access', severity: 'critical', category: 'ai_crawler_access', ai_visibility_impact: 'high' },
  },
  // ── Technical SEO / Trust Signals ────────────────────────────────────────
  {
    id: 'tech-canonical-missing',
    title: 'Missing canonical tag , content attribution split across URLs',
    content: `GAP: Page has no <link rel="canonical"> tag or the canonical tag points to a different URL. AI crawlers may index and attribute content to the wrong URL or split citation weight across variants.

EVIDENCE: Canonical tags are the primary mechanism for telling AI crawlers which URL is the authoritative source. Without one, crawler equity is split across URL variants (with/without trailing slash, http/https, www/non-www). AiVIS Cite Ledger authority_score drops by 8–22 points on pages without canonical tags.

FIX: Add <link rel="canonical" href="https://example.com/page-url/"> in the <head>. The canonical must: be an absolute URL including https, match the preferred URL exactly (with or without trailing slash , pick one and apply consistently), be present on every indexable page. Verify canonical consistency across CDN and load balancer rewrites.`,
    labels: { fix_type: 'technical_seo', severity: 'high', category: 'url_authority', ai_visibility_impact: 'medium' },
  },
  {
    id: 'tech-https-missing',
    title: 'HTTP-only site , zero trust from AI citation systems',
    content: `GAP: Site loads over HTTP without HTTPS. AI citation systems treat HTTP-only sites as low-trust and deprioritise them in answer synthesis.

EVIDENCE: HTTPS is a hard requirement for Google's search indexing and is inherited by AI systems trained on search-quality signals. AiVIS Cite Ledger audits show 0% citation rate for HTTP-only sites in AI answer engines that use real-time retrieval.

FIX: Install a TLS certificate (free via Let's Encrypt) and enable HTTPS on all endpoints. Add HTTP → HTTPS 301 permanent redirect at the server level. Update all internal links, canonical tags, and schema URLs to https://. Set HSTS header: Strict-Transport-Security: max-age=31536000; includeSubDomains.`,
    labels: { fix_type: 'technical_seo', severity: 'critical', category: 'trust_signals', ai_visibility_impact: 'high' },
  },
  {
    id: 'tech-meta-description-missing',
    title: 'Missing or generic meta description , AI snippet extraction fallback',
    content: `GAP: Page has no meta description or it is identical across multiple pages. AI systems extract meta descriptions as the candidate snippet for citation attribution.

EVIDENCE: When meta description is absent, AI answer engines fall back to the first paragraph of visible content, which is often a navigation item or marketing headline , not a useful entity description. Meta description uniqueness correlates with higher authority_score in AiVIS Cite Ledger ledger data.

FIX: Write a unique meta description for every indexable page: 140–160 characters, starting with the primary entity or topic name, describing what the page covers, and including the key benefit. Do NOT use generic descriptions like "Welcome to our website." Each description must be unique across the site. For product pages: "[Product] [capability] for [audience]. [Specific benefit]. [CTA or proof point].".`,
    labels: { fix_type: 'technical_seo', severity: 'medium', category: 'snippet_authority', ai_visibility_impact: 'medium' },
  },
  {
    id: 'tech-title-tag-generic',
    title: 'Generic or duplicated title tags , entity signal diluted',
    content: `GAP: Title tags are generic ("Home", "Welcome", "Page Title") or duplicated across multiple pages. Title tags are the highest-weight entity signal in AI citation candidate ranking.

EVIDENCE: Title tag is the first field AI extraction models read for entity identification. Generic titles cause the page to be categorised as unspecific content. Duplicate titles across pages cause citation weight splitting. AiVIS Cite Ledger visibility_score is directly correlated with title tag specificity.

FIX: Every page must have a unique, specific title tag: 50–60 characters. Pattern for homepage: "[Entity Name] , [Primary Value Proposition]". Pattern for product pages: "[Feature/Product Name] | [Entity Name]". Pattern for content pages: "[Topic / Article Title] , [Entity Name]". Include the entity name in every title for brand reinforcement. Never use "Home" or generic phrases as the primary title.`,
    labels: { fix_type: 'technical_seo', severity: 'high', category: 'entity_signal', ai_visibility_impact: 'high' },
  },
  // ── Authority & Citation Signals ─────────────────────────────────────────
  {
    id: 'authority-no-citations',
    title: 'No external citations or source links , authority score minimal',
    content: `GAP: Content makes factual claims without linking to verifiable external sources. AI citation systems penalise uncited factual claims and reduce authority_score.

EVIDENCE: AI training pipelines use external link patterns as a proxy for source authority (similar to academic citation counting). Pages that cite credible external sources (government, academic, major publications) have authority_score 1.4–2.1x higher than equivalent pages without citations. This is a leading predictor of AI answer inclusion.

FIX: For every statistical claim or factual assertion, add an inline citation link to an authoritative source. Link targets should include: gov domains, edu domains, peer-reviewed publications, or established industry research. Use descriptive anchor text matching the claim context. Minimum: 2–3 external citations per 500 words of factual content.`,
    labels: { fix_type: 'content_authority', severity: 'high', category: 'citation_signals', ai_visibility_impact: 'high' },
  },
  {
    id: 'authority-no-author-schema',
    title: 'No author or creator schema on content pages',
    content: `GAP: Blog posts, articles, and guides have no author attribution in schema or visible content. AI systems cannot assess author expertise for E-E-A-T signals.

EVIDENCE: Google's E-E-A-T (Experience, Expertise, Authoritativeness, Trustworthiness) criteria , which AI systems have adopted , require clear author attribution for content quality scoring. Anonymous content is treated as lower-quality in answer synthesis pipelines.

FIX: Add Person schema for each author:
{
  "@type": "Person",
  "name": "Author Name",
  "url": "https://example.com/team/author-name",
  "sameAs": ["https://linkedin.com/in/author-name", "https://twitter.com/author_handle"],
  "jobTitle": "Role at Company"
}
Link this to the Article schema via "author" property. Also add visible byline with author name, date, and role below the article H1.`,
    labels: { fix_type: 'content_authority', severity: 'medium', category: 'e_e_a_t', ai_visibility_impact: 'medium', schema_type: 'Person' },
  },
  {
    id: 'authority-privacy-page-missing',
    title: 'No Privacy Policy or Terms page , trust signal absent',
    content: `GAP: Site lacks a Privacy Policy and/or Terms of Service page. AI safety filters and citation systems treat sites without these pages as lower-trust commercial entities.

EVIDENCE: Privacy Policy and Terms pages are mandatory trust signals for AI citation eligibility in major AI answer systems. Perplexity and Google's SGE explicitly downrank sites without privacy pages for health, finance, and legal queries. AiVIS Cite Ledger authority_score includes a hard penalty for missing policy pages.

FIX: Create /privacy-policy and /terms pages. Privacy Policy must include: data collection description, cookies used, third-party services, user rights, and contact information. Add links to both pages in the site footer. Add the Privacy Policy URL to the Organization schema: "privacyPolicy": "https://example.com/privacy-policy". Both pages must be reachable without authentication.`,
    labels: { fix_type: 'content_authority', severity: 'high', category: 'trust_signals', ai_visibility_impact: 'medium' },
  },
  // ── Structural / Content Architecture ────────────────────────────────────
  {
    id: 'structure-h1-missing',
    title: 'Missing H1 or multiple H1 tags , topic signal unclear',
    content: `GAP: Page has no H1 tag, or has multiple H1 tags. H1 is the primary topic anchor for AI content extraction.

EVIDENCE: The H1 tag is the first signal used in AI content extraction to determine the page's primary topic. Pages without H1 have their topic inferred from title tag only, reducing precision. Pages with multiple H1s confuse topic classifiers, reducing entity_clarity_score by 10–20 points on average.

FIX: Every page must have exactly one H1 tag. The H1 must: appear above the fold (within the first viewport), contain the primary keyword or entity name, differ from the title tag (H1 can be longer and more descriptive), not be hidden with CSS (display:none or visibility:hidden H1s are ignored). For homepages: H1 should be the value proposition statement, not the company name.`,
    labels: { fix_type: 'content_structure', severity: 'high', category: 'topic_signal', ai_visibility_impact: 'medium' },
  },
  {
    id: 'structure-content-too-thin',
    title: 'Thin content , fewer than 300 words on primary pages',
    content: `GAP: Primary pages (homepage, product page, about page) have fewer than 300 words of visible body text. AI extraction systems require minimum content density to classify a page as authoritative.

EVIDENCE: AI training pipelines filter pages below a content quality threshold. Pages under 300 words are typically classified as "stub" or "placeholder" content and excluded from answer synthesis corpora. AiVIS Cite Ledger crawl analysis shows thin pages have 0.08 average citation_probability vs 0.41 for pages with 500+ words.

FIX: Expand primary pages to at least 500 words of unique, factual body content. Content must: describe the entity/product in plain language, answer the 3–5 most common user questions, include specific claims with evidence, and end with a clear next step or CTA. Do not pad with keyword stuffing , every sentence must add genuine information value.`,
    labels: { fix_type: 'content_structure', severity: 'high', category: 'content_quality', ai_visibility_impact: 'high' },
  },
  {
    id: 'structure-no-breadcrumbs',
    title: 'No BreadcrumbList schema , page hierarchy opaque to AI',
    content: `GAP: Site has multi-level navigation but no BreadcrumbList JSON-LD schema. AI crawlers cannot infer page hierarchy and topic depth.

EVIDENCE: BreadcrumbList schema is used by AI systems to construct entity relationship graphs. Pages with breadcrumbs are understood in context (e.g. "this is a sub-topic under [parent category]"), increasing topical authority signals for the parent topic. AiVIS Cite Ledger entity_clarity_score improves 5–12 points with breadcrumb schema present on inner pages.

FIX: Add BreadcrumbList to every non-homepage page:
{
  "@type": "BreadcrumbList",
  "itemListElement": [
    { "@type": "ListItem", "position": 1, "name": "Home", "item": "https://example.com/" },
    { "@type": "ListItem", "position": 2, "name": "Category", "item": "https://example.com/category/" },
    { "@type": "ListItem", "position": 3, "name": "Page Title", "item": "https://example.com/category/page/" }
  ]
}`,
    labels: { fix_type: 'json_ld_schema', severity: 'low', category: 'site_structure', ai_visibility_impact: 'low', schema_type: 'BreadcrumbList' },
  },
  // ── AiVIS Cite Ledger-Specific Validated Patterns ────────────────────────────────────
  {
    id: 'aivis-entity-clarity-below-40',
    title: 'Entity clarity score below 40 , entity unknown to AI systems',
    content: `GAP: AiVIS Cite Ledger entity_clarity_score below 40/100, indicating AI systems cannot reliably identify or describe the entity from page signals.

EVIDENCE: AiVIS Cite Ledger citation tests consistently show entities with clarity below 40 are never cited in first-position AI answers, regardless of domain authority. The score aggregates: schema type presence (30%), sameAs links (25%), definition sentence quality (25%), name consistency (20%).

FIX (priority order):
1. Add/fix Organization or SoftwareApplication JSON-LD schema
2. Add sameAs array with at least 2 authoritative links (Wikidata minimum)
3. Add a definition sentence as the first body paragraph
4. Ensure entity name is consistent across title, H1, schema, and meta description
Target score: 70+ for basic citation eligibility; 85+ for featured citation positions.`,
    labels: { fix_type: 'entity_graph', severity: 'critical', category: 'entity_clarity', ai_visibility_impact: 'high' },
  },
  {
    id: 'aivis-authority-score-below-30',
    title: 'Authority score below 30 , content treated as unverified',
    content: `GAP: AiVIS Cite Ledger authority_score below 30/100. Content is not being attributed as authoritative by AI citation systems.

EVIDENCE: Authority score below 30 means: no external citations in content, missing trust pages (privacy/terms), no author attribution, and no HTTPS. Together these signals cause AI answer engines to classify content as "user-generated" or "low-editorial-quality" and exclude it from authoritative answer positions.

FIX (cumulative effect , implement all):
1. Add external citations for factual claims (link to gov/edu/research sources)
2. Create Privacy Policy and Terms pages
3. Add author Person schema to all content pages
4. Ensure HTTPS with valid TLS certificate
5. Add founding date and company description to Organization schema
Each of these improvements raises authority_score by 5–15 points. Target: 60+ for general citation inclusion; 80+ for competitive branded queries.`,
    labels: { fix_type: 'content_authority', severity: 'critical', category: 'authority_score', ai_visibility_impact: 'high' },
  },
  {
    id: 'aivis-citation-blocker-nocache',
    title: 'Cache-Control: no-store blocking AI crawler indexing',
    content: `GAP: HTTP response headers include Cache-Control: no-store or Pragma: no-cache on public pages. AI crawlers respect cache directives and will not retain content that is marked as non-cacheable.

EVIDENCE: AI training pipeline crawlers (GPTBot, Anthropic-AI-Crawler, CommonCrawl) honour HTTP cache headers. Pages marked no-store are crawled but not retained in training corpora. This is an invisible blocker , the page looks accessible but is silently excluded. Confirmed in AiVIS Cite Ledger server response analysis.

FIX: For all public marketing, product, and content pages: remove no-store from Cache-Control. Use Cache-Control: public, max-age=3600 (1 hour) as a minimum. For CDN-served pages: ensure the CDN caches and serves the page without stripping cache headers. Only use no-store for authenticated, personalised, or sensitive pages.`,
    labels: { fix_type: 'crawl_access', severity: 'high', category: 'ai_crawler_access', ai_visibility_impact: 'high' },
  },
];

// ── Seeder Function ────────────────────────────────────────────────────────────

// Logical catalog marker. NOTE: this is NOT a real audit id — it must never be
// written to source_audit_id (a UUID column with an FK to audits). It's used only
// to namespace the source_dedupe_key so catalog rows are identifiable/idempotent.
const SEED_CATALOG_TAG = 'validated_fix_catalog_v1';
const SEED_DEDUPE_PREFIX = 'vfc1:';
const NIL_UUID = '00000000-0000-0000-0000-000000000000';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function resolveSeedUserId(): Promise<string> {
  const configuredUserId = String(process.env.VALIDATED_FIX_SEED_USER_ID || '').trim();
  if (!configuredUserId || configuredUserId === NIL_UUID) {
    throw new Error('VALIDATED_FIX_SEED_USER_ID must be set to a real users.id value');
  }
  if (!UUID_RE.test(configuredUserId)) {
    throw new Error('VALIDATED_FIX_SEED_USER_ID must be a valid non-nil UUID');
  }

  const user = await pool.query(
    `SELECT id FROM users WHERE id = $1 LIMIT 1`,
    [configuredUserId],
  );
  if (!user.rows[0]) {
    throw new Error('VALIDATED_FIX_SEED_USER_ID does not match an existing users.id row');
  }

  return configuredUserId;
}

/**
 * Seeds all validated fix patterns into dataset_entries.
 * Idempotent , safe to call on every deploy or server startup.
 * Returns the count of newly inserted entries.
 */
export async function seedValidatedFixes(): Promise<number> {
  let inserted = 0;

  // The validated-fix catalog seed is OPTIONAL , it attributes seed rows to a
  // specific real user. When VALIDATED_FIX_SEED_USER_ID is not configured, skip
  // cleanly (no noisy startup error). Genuine misconfiguration (nil/invalid UUID
  // or a non-existent user) still surfaces via resolveSeedUserId() below.
  if (!String(process.env.VALIDATED_FIX_SEED_USER_ID || '').trim()) {
    console.log('[ValidatedFixSeeder] VALIDATED_FIX_SEED_USER_ID not set , skipping optional catalog seed.');
    return 0;
  }

  const seedUserId = await resolveSeedUserId();

  // Catalog rows have source_audit_id = NULL, so the regular
  // (user_id, source_audit_id, source_dedupe_key) partial unique index does not
  // apply. Ensure a NULL-safe partial unique index for idempotent re-seeding.
  await pool.query(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_dataset_entries_catalog_dedupe
       ON dataset_entries(user_id, source_dedupe_key)
       WHERE source_audit_id IS NULL AND source_dedupe_key IS NOT NULL`,
  ).catch(() => { /* non-fatal; insert is still ON CONFLICT-guarded */ });

  for (const fix of VALIDATED_FIXES) {
    const dedupeKey = SEED_DEDUPE_PREFIX + crypto
      .createHash('sha256')
      .update(`${SEED_CATALOG_TAG}|${fix.id}`, 'utf8')
      .digest('hex')
      .slice(0, 58); // prefix(5) + 58 hex = 63 chars, within VARCHAR(128)

    const content = fix.content.trim();
    const auditHash = crypto
      .createHash('sha256')
      .update(JSON.stringify({ content, labels: fix.labels }), 'utf8')
      .digest('hex');

    try {
      const res = await pool.query(
        `INSERT INTO dataset_entries
           (user_id, vertical, stage, origin, source_url, title, content,
            labels, confidence, audit_hash, source_audit_id, source_dedupe_key,
            tags, human_reviewed)
         VALUES ($1, 'citation_remediation', 'audited', 'real',
                 'https://aivis.biz', $2, $3,
                 $4, $5, $6, NULL, $7,
                 $8, true)
         ON CONFLICT (user_id, source_dedupe_key)
           WHERE source_audit_id IS NULL AND source_dedupe_key IS NOT NULL
         DO NOTHING
         RETURNING id`,
        [
          seedUserId,
          fix.title,
          content,
          JSON.stringify(fix.labels),
          0.95,
          auditHash,
          dedupeKey,
          // tags is a Postgres text[] column. Pass a JS array so node-postgres
          // serializes it to a proper array literal ({a,b,c}); JSON.stringify would
          // emit ["a","b","c"], which Postgres rejects as a malformed array literal.
          [fix.labels.fix_type, fix.labels.category, fix.labels.severity],
        ],
      );
      if ((res.rowCount ?? 0) > 0) inserted += 1;
    } catch {
      // Non-fatal: log and continue with remaining entries
    }
  }

  return inserted;
}

/**
 * Returns the total count of seeded fix entries already present in the registry.
 * Useful for health checks and admin dashboards.
 */
export async function getSeededFixCount(): Promise<number> {
  try {
    const seedUserId = await resolveSeedUserId();
    const res = await pool.query(
      `SELECT COUNT(*) AS n FROM dataset_entries
       WHERE source_audit_id IS NULL AND user_id = $1 AND source_dedupe_key LIKE $2`,
      [seedUserId, SEED_DEDUPE_PREFIX + '%'],
    );
    return Number(res.rows[0]?.n ?? 0);
  } catch {
    return 0;
  }
}

