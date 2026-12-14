import type { EvidencePage } from './types.js';

export const aiVisibilityEngineeringPages: EvidencePage[] = [
  /* ── PILLAR (core) ─────────────────────────────────────────────────────── */
  {
    slug: 'the-aivis-workflow',
    cluster: 'ai-visibility-engineering',
    pillar: 'core',
    title: 'The AiVIS Cite Ledger Engineering Workflow: From Audit to Remediation',
    metaTitle: 'AI Visibility Engineering Workflow | AiVIS Cite Ledger',
    metaDescription:
      'AI visibility is engineered through a repeatable pipeline: audit, evidence collection, gap analysis, and structured remediation. This guide covers the full workflow.',
    gapStatement:
      'Most brands treat AI visibility as a content problem. It is an engineering problem, with a diagnostic pipeline, evidence gates, and measurable fix criteria.',
    hook: 'AI visibility cannot be guessed or assumed. It must be measured, gapped, and fixed through a systematic engineering workflow. This guide describes the full AiVIS Cite Ledger pipeline, from initial scan to remediation verification, as a repeatable operational process.',
    evidenceGaps: [
      {
        aiState: 'Brand cannot determine why AI engines are not citing them',
        correctState:
          'Each citation gap has a root cause, a structural fix, and a verification criterion',
        fix: 'Run structured audit → produce gap map → assign remediation priorities → deploy → re-test',
      },
      {
        aiState: 'Visibility improvements are made ad-hoc with no measurement framework',
        correctState: 'Every change is tied to a specific gap and measured by citation re-test',
        fix: 'Implement the AiVIS Cite Ledger audit-evidence-fix loop as a quarterly operational process',
      },
    ],
    sections: [
      {
        heading: 'Stage 1: Structured Audit',
        content: [
          'The audit stage measures the current state of AI citation across five engines: ChatGPT, Claude, Perplexity, Gemini, and Bing AI. Each engine is queried with a standardised set of brand-specific, category-specific, and comparison queries.',
          'AiVIS Cite Ledger automates this stage. The scan extracts your page content, generates AI-style queries from your entity data, runs those queries across engines, and records citation presence, absence, and content accuracy.',
          'Manual audit supplement: query AI systems yourself with 10–15 specific questions about your brand. Document every response verbatim. This provides human-readable evidence alongside the automated scan results.',
        ],
      },
      {
        heading: 'Stage 2: Evidence Collection',
        content: [
          'For every gap the audit identifies, the evidence collection stage gathers the ground truth: what should be true, what sources support it, and whether those sources are machine-readable.',
          'Evidence categories: internal evidence (your own structured data, documentation, product specs), external evidence (press, directories, third-party reviews), and social evidence (case studies, named customer references).',
          'Evidence quality is graded. Internal structured data (JSON-LD) has high machine-readability. Prose paragraphs have low machine-readability. Third-party citations with named entities have high AI trust weight.',
        ],
      },
      {
        heading: 'Stage 3: Gap Analysis',
        content: [
          'The gap analysis stage produces a prioritised remediation list. Each gap is assigned: impact (how much would fixing this improve citation readiness?), effort (how complex is the fix?), and urgency (is this gap causing active harm, hallucinations, competitor attribution?).',
          'High-impact, low-effort gaps are fixed first: adding missing JSON-LD types, adding dateModified, adding llms.txt. High-impact, high-effort gaps are planned: building entity anchors, producing case studies, pursuing press coverage.',
          'The gap map becomes your visibility engineering roadmap. Every item on it is tied to a specific scan finding, not a strategic assumption.',
        ],
      },
      {
        heading: 'Stage 4: Remediation and Verification',
        content: [
          'Remediation is not complete until re-tested. Every structural fix must be verified: JSON-LD validated, AI engine re-queried, citation presence confirmed.',
          'Set a re-test cadence: immediate (within 24 hours) for structural fixes, 30-day for content-density improvements, 90-day for entity anchor and third-party coverage improvements.',
          'Track your citation readiness score across scans. A rising score indicates the pipeline is working. A flat or declining score indicates either that fixes were not deployed correctly or that competitive displacement is occurring.',
        ],
      },
    ],
    faqs: [
      {
        question: 'How often should I run the full audit cycle?',
        answer:
          'Quarterly as a minimum. Additionally: immediately after a product launch, rebrand, or major pricing change. These events create entity drift that can be remediated quickly if caught early.',
      },
      {
        question: 'Can I run the AiVIS Cite Ledger workflow without the paid tool?',
        answer:
          'The manual version is possible but slow. You need to query five AI systems, document responses, compare to ground truth, identify gaps, deploy fixes, and re-test. AiVIS Cite Ledger automates the scan, query generation, and gap identification stages.',
      },
      {
        question: 'What is the single highest-impact first action for a new brand?',
        answer:
          'Run a scan before you have a citation problem. Establishing baseline structured data (Organization JSON-LD, llms.txt, FAQ schema) during launch is far more efficient than remediation after AI models have built an inaccurate entity representation.',
      },
    ],
    internalLinks: [
      {
        label: 'Internal AI visibility dashboard',
        to: '/ai-visibility-engineering/internal-dashboard',
      },
      {
        label: 'Crawl-blocked knowledge audit',
        to: '/ai-visibility-engineering/crawl-blocked-knowledge-audit',
      },
      { label: 'Prompt-pack strategy', to: '/ai-visibility-engineering/prompt-pack-strategy' },
      { label: 'CMS-to-AI automation', to: '/ai-visibility-engineering/cms-to-ai-automation' },
    ],
    ctaText: 'Start your visibility audit',
    ctaLink: '/',
  },

  /* ── SUBTOPIC 1 ─────────────────────────────────────────────────────────── */
  {
    slug: 'internal-dashboard',
    cluster: 'ai-visibility-engineering',
    pillar: 'subtopic',
    title: 'Building an Internal AI Visibility Dashboard',
    metaTitle: 'AI Visibility Dashboard Guide | AiVIS Cite Ledger',
    metaDescription:
      'An internal AI visibility dashboard tracks citation readiness over time. This guide shows what to measure, how to instrument it, and what to report.',
    gapStatement:
      'Most brands have no internal measure of AI citation performance. What is not measured cannot be improved systematically.',
    hook: 'An AI visibility dashboard is not a vanity metrics screen. It is a decision-support instrument that surfaces citation gaps, tracks remediation progress, and flags new drift events before they compound. This guide shows what to put in it.',
    evidenceGaps: [
      {
        aiState: 'Brand has no systematic view of how AI engines currently represent them',
        correctState: 'Weekly or monthly snapshot of citation presence across key queries',
        fix: 'Instrument AiVIS Cite Ledger scans on a regular cadence; export results to a tracking sheet or BI tool',
      },
    ],
    sections: [
      {
        heading: 'The Four Dashboard Dimensions',
        content: [
          'Citation Presence: for each target query, is your brand cited, absent, or misrepresented? Tracked as a percentage across the query set over time.',
          'Citation Accuracy: when cited, is the content accurate? Score each citation as: accurate, partially accurate, or inaccurate. Track the accuracy ratio over time.',
          'Structured Data Coverage: what percentage of pages have complete JSON-LD (Organization, plus page-appropriate type, plus FAQ where applicable)? This is a leading indicator for citation readiness.',
          'Entity Anchor Density: how many authoritative third-party sources reference your brand entity with consistent attributes? Build this as a simple count across: Wikidata, Wikipedia, G2, press outlets, analyst reports, industry registries.',
        ],
      },
      {
        heading: 'Minimum Viable Dashboard',
        content: [
          'If you are starting with no instrumentation, build this minimum viable dashboard first: a spreadsheet with one row per monthly scan, columns for the four dimensions above, and a comparison against the previous period.',
          'The comparison is where insight lives. A declining citation accuracy rate with stable citation presence indicates entity drift. A declining citation presence with stable accuracy indicates competitive displacement. Each pattern has a different remediation path.',
          "Add a 'top five gaps' column: the five highest-priority remediation items from the most recent scan. Track which are in progress, complete, or blocked. This turns the dashboard from a reporting tool into a project management instrument.",
        ],
      },
      {
        heading: 'Integrating Scan Data',
        content: [
          'AiVIS Cite Ledger scan results can be exported and tracked over time. Each scan produces a citation readiness score (0–100), a structured data coverage report, and a gap list. These map directly to the four dashboard dimensions.',
          'Trend lines are more useful than point-in-time scores. A score that rises from 42 to 58 to 71 across three quarters shows that the remediation pipeline is working. A flat score suggests fixes are being deployed but are not the right fixes.',
          'Share the dashboard with content, engineering, and marketing leads. Citation readiness improvements require cross-functional action, structured data from engineering, content from the editorial team, and external evidence from marketing.',
        ],
      },
    ],
    faqs: [
      {
        question: 'What is a good citation readiness score?',
        answer:
          '60–75 is the functional range where AI citation risk is low. Below 60 indicates material gaps. Above 75 indicates strong coverage. The target is not 100, that is rarely achievable, but a rising trend above 65.',
      },
      {
        question: 'How many queries should I track for each brand?',
        answer:
          'Start with 10–20 queries covering: brand name, primary category, key capability, main competitors, and buying-intent questions. Expand as you identify additional gap areas.',
      },
      {
        question: 'Can I track competitors in the same dashboard?',
        answer:
          'Yes. AiVIS Cite Ledger supports competitor tracking. Measuring competitor citation presence for your category queries shows whether you are being displaced, and by whom. This identifies competitive AI visibility threats before they impact pipeline.',
      },
    ],
    internalLinks: [
      {
        label: 'The AiVIS Cite Ledger workflow',
        to: '/ai-visibility-engineering/the-aivis-workflow',
      },
      {
        label: 'Crawl-blocked knowledge audit',
        to: '/ai-visibility-engineering/crawl-blocked-knowledge-audit',
      },
      { label: 'CMS-to-AI automation', to: '/ai-visibility-engineering/cms-to-ai-automation' },
    ],
    ctaText: 'Run your first tracked scan',
    ctaLink: '/',
  },

  /* ── SUBTOPIC 2 ─────────────────────────────────────────────────────────── */
  {
    slug: 'crawl-blocked-knowledge-audit',
    cluster: 'ai-visibility-engineering',
    pillar: 'subtopic',
    title: "The Crawl-Blocked Knowledge Audit: Why AI Can't Read What It Can't Reach",
    metaTitle: 'Crawl-Blocked AI Knowledge Audit | AiVIS Cite Ledger',
    metaDescription:
      'If AI crawlers cannot access your content, citation is impossible. This audit identifies robots.txt, JavaScript rendering, and auth-gate blocks preventing AI access.',
    gapStatement:
      'The most common cause of missing AI citation is not bad content, it is a crawl block that prevents AI engines from accessing the content at all.',
    hook: 'Before diagnosing content quality, schema completeness, or entity clarity, verify that AI engines can actually reach your content. A single robots.txt Disallow or an auth-gated page eliminates citation possibility entirely. This audit identifies those blocks systematically.',
    evidenceGaps: [
      {
        aiState: 'AI cites competitors for topics your site covers in depth',
        correctState: 'Your authoritative content is accessible and indexed by AI crawlers',
        fix: 'Audit robots.txt for AI crawler blocks; test key pages for JS-rendering requirements; remove or bypass auth gates on public content',
      },
      {
        aiState: 'AI knows your brand exists but cannot describe your content accurately',
        correctState: 'AI can extract and cite specific content from your site',
        fix: 'Test pages with Fetch as GPTBot; verify HTML content is present without JavaScript execution',
      },
    ],
    sections: [
      {
        heading: 'Common AI Crawler Blocks',
        content: [
          'robots.txt blocks: GPTBot, ClaudeBot, PerplexityBot, and CCBot are the primary AI crawler user-agents. Any Disallow rule that matches these agents, either by name or via a wildcard, blocks those engines from indexing your content.',
          'JavaScript rendering requirements: if your key content is loaded via client-side JavaScript and your server returns empty HTML before execution, AI crawlers with limited JavaScript support cannot extract it. Test by fetching your page with cURL or a JavaScript-disabled browser.',
          'Authentication gates: content behind login, paywall, or API key is invisible to AI crawlers. This is often intentional, but verify that public-facing product pages, pricing pages, and documentation are not accidentally behind an auth check.',
        ],
      },
      {
        heading: 'The Five-Minute Crawl Audit',
        content: [
          "Step 1: Check robots.txt at yourdomain.com/robots.txt. Search for 'GPTBot', 'ClaudeBot', 'PerplexityBot', 'CCBot', and 'User-agent: *'. Any Disallow under these agents is a citation blocker.",
          'Step 2: Fetch your homepage with cURL (or use a browser DevTools simulation): check whether key content is present in the raw HTML or requires JavaScript to render. If key content is missing from static HTML, AI crawlers with limited rendering may not see it.',
          'Step 3: Check your llms.txt file at yourdomain.com/llms.txt. This file provides AI crawlers with a structured description of your content and permissions. Its absence is not a block, but its presence improves extraction quality.',
          'Step 4: Test your most important pages (homepage, pricing, product pages) directly in an AI search engine. Ask Perplexity or Bing AI to summarise those pages. If the AI cannot describe specific content accurately, it either cannot access the page or cannot extract the content.',
        ],
      },
      {
        heading: 'Fixing Access Blocks',
        content: [
          'robots.txt fix: remove Disallow rules that block AI crawlers, or explicitly Allow them. If you need to block some AI crawlers for IP/rate-limit reasons, do this at the server level rather than in robots.txt, to avoid accidentally blocking all AI access.',
          'JavaScript rendering fix: implement server-side rendering (SSR) or static site generation (SSG) for key content pages. This ensures AI crawlers receive content in the initial HTML response without JavaScript execution.',
          "llms.txt creation: add a simple llms.txt file to your domain root describing your site's content, purpose, and intended AI use. This is not a magic fix, but it provides additional extraction guidance for AI crawlers.",
        ],
      },
    ],
    faqs: [
      {
        question: 'Should I allow all AI crawlers in my robots.txt?',
        answer:
          'For public-facing content you want cited, yes. If you have content you want to protect from AI training (e.g., proprietary research), you can selectively disallow specific crawlers. But blocking all AI crawlers blocks all citation.',
      },
      {
        question: 'What is llms.txt and do I need it?',
        answer:
          "llms.txt is an emerging standard (similar to robots.txt) that describes your site's content to AI crawlers. It is not yet universal but is increasingly consumed by AI retrieval systems. Creating one is low-effort and improves extraction precision.",
      },
      {
        question: 'Does a CDN or Cloudflare affect AI crawler access?',
        answer:
          "CDN bot protection rules can block AI crawlers if they match bot signatures. Check your CDN firewall rules and challenge pages. Cloudflare's AI bot management settings should be configured to allow crawlers you want to permit citation from.",
      },
    ],
    internalLinks: [
      {
        label: 'The AiVIS Cite Ledger workflow',
        to: '/ai-visibility-engineering/the-aivis-workflow',
      },
      { label: 'Prompt-pack strategy', to: '/ai-visibility-engineering/prompt-pack-strategy' },
      { label: 'CMS-to-AI automation', to: '/ai-visibility-engineering/cms-to-ai-automation' },
    ],
    ctaText: 'Test your crawl access',
    ctaLink: '/',
  },

  /* ── SUBTOPIC 3 ─────────────────────────────────────────────────────────── */
  {
    slug: 'prompt-pack-strategy',
    cluster: 'ai-visibility-engineering',
    pillar: 'subtopic',
    title: 'Prompt Engineering as an AI Visibility Tool: The AiVIS Cite Ledger Prompt Pack',
    metaTitle: 'Prompt Engineering for AI Visibility | AiVIS Cite Ledger',
    metaDescription:
      'Systematically testing your AI citation requires a structured prompt library. This guide builds a reusable prompt pack for diagnosing and tracking visibility gaps.',
    gapStatement:
      'Ad-hoc AI queries produce inconsistent visibility data. A structured prompt pack produces repeatable, comparable, actionable evidence.',
    hook: 'The quality of your AI visibility audit depends on the quality of your queries. Vague prompts produce vague data. A structured prompt pack produces citation evidence that can be compared across time, engines, and competitor brands. This guide builds one from scratch.',
    evidenceGaps: [
      {
        aiState: "Brand's AI queries are inconsistent and untraceable to specific gaps",
        correctState: 'Standardised prompt library produces comparable results across audit cycles',
        fix: 'Build a five-category prompt pack and run it on a fixed schedule across target AI engines',
      },
    ],
    sections: [
      {
        heading: 'The Five Prompt Categories',
        content: [
          "Category 1, Identity queries: 'What is [Brand]?', 'Who founded [Brand] and when?', 'What industry does [Brand] operate in?'. These test whether your entity is correctly classified and attributed.",
          "Category 2, Capability queries: 'What does [Brand] do?', 'What are [Brand]'s main features?', 'What problem does [Brand] solve?'. These test whether your product description is accurate and complete.",
          "Category 3, Comparative queries: 'How does [Brand] compare to [Competitor]?', 'What is the difference between [Brand] and [Alternative]?', 'When should I use [Brand] instead of [Competitor]?'. These test whether AI has an accurate understanding of your competitive position.",
          "Category 4, Buying-intent queries: 'How much does [Brand] cost?', 'Is [Brand] worth it?', 'What do customers say about [Brand]?'. These test social proof extraction and pricing accuracy.",
          "Category 5, Category queries (brand-agnostic): 'What tools exist for [your category]?', 'What are the best [category] solutions?'. These test whether your brand appears in category-level answers.",
        ],
      },
      {
        heading: 'Building Your Prompt Pack',
        content: [
          "Create a document with one section per category. For each category, write 3–5 specific questions about your brand. Add a 'ground truth' column: what the correct answer to each question should be.",
          'Standardise the phrasing. Small phrasing changes produce different AI results. Use identical phrasing across every audit cycle to produce comparable data.',
          'Add competitor variants: for categories 3 and 5, include the same queries with competitor names substituted. This produces displacement data, are competitors cited where you are not?',
        ],
      },
      {
        heading: 'Using the Prompt Pack for Audits',
        content: [
          'Run the full prompt pack on a quarterly basis across all target AI engines. Record responses verbatim in a comparison table: prompt → engine → response → accuracy (correct / partial / incorrect / absent).',
          'Between quarterly audits, run spot-checks on the highest-risk prompts: those where incorrect responses were found in the previous cycle. This tracks remediation effectiveness.',
          'The prompt pack becomes a living document. Add prompts as new products launch, new competitors emerge, or new citation gaps are identified. Remove prompts that have consistently shown 100% accurate citation for 3+ cycles.',
        ],
      },
    ],
    faqs: [
      {
        question: 'How many prompts should be in the initial pack?',
        answer:
          '25–40 prompts across five categories is a functional starting set. Enough to produce comprehensive coverage without creating an audit burden that prevents regular execution.',
      },
      {
        question: 'Which AI engines should I test with the prompt pack?',
        answer:
          'At minimum: ChatGPT (GPT-4), Claude, and Perplexity. Add Gemini and Bing AI if you have capacity. Each engine has different retrieval and citation behaviour, a gap on one engine may not appear on others.',
      },
      {
        question: 'Can I automate the prompt pack execution?',
        answer:
          'Partially. AiVIS Cite Ledger automates query generation and execution against AI engines for structured scan data. Manual review of AI responses is still required for accuracy grading, automated comparison cannot yet reliably detect subtle misrepresentations.',
      },
    ],
    internalLinks: [
      {
        label: 'The AiVIS Cite Ledger workflow',
        to: '/ai-visibility-engineering/the-aivis-workflow',
      },
      {
        label: 'Internal AI visibility dashboard',
        to: '/ai-visibility-engineering/internal-dashboard',
      },
      { label: 'CMS-to-AI automation', to: '/ai-visibility-engineering/cms-to-ai-automation' },
    ],
    ctaText: 'Run your automated prompt scan',
    ctaLink: '/',
  },

  /* ── SUBTOPIC 4 ─────────────────────────────────────────────────────────── */
  {
    slug: 'cms-to-ai-automation',
    cluster: 'ai-visibility-engineering',
    pillar: 'subtopic',
    title: 'CMS-to-AI Automation: Connecting Your Content Pipeline to AI Visibility',
    metaTitle: 'CMS to AI Visibility Automation | AiVIS Cite Ledger',
    metaDescription:
      'Manual structured data deployment is slow and error-prone. This guide shows how to automate AI visibility signals from your CMS content workflow.',
    gapStatement:
      'Content teams publish daily. Structured data is updated quarterly at best. The gap between content velocity and schema velocity creates persistent citation gaps.',
    hook: 'Your editorial team publishes new content every week. Your JSON-LD is updated four times a year. The delta is a citation gap factory. Closing it requires connecting your content management workflow to your structured data pipeline, automating AI visibility signal deployment at content creation time.',
    evidenceGaps: [
      {
        aiState: 'New content pages are published without corresponding JSON-LD',
        correctState: 'Every published page automatically receives appropriate structured data',
        fix: 'Implement CMS-driven schema generation: article type, author, datePublished auto-populated from CMS fields',
      },
      {
        aiState: 'FAQ content in CMS is not reflected in FAQPage schema',
        correctState: 'FAQ blocks in CMS automatically generate FAQPage JSON-LD',
        fix: 'Build a CMS FAQ component that outputs both visual HTML and JSON-LD simultaneously',
      },
    ],
    sections: [
      {
        heading: 'The Content-Schema Gap',
        content: [
          'In most organisations, content and schema are separate workflows. Editors publish in a CMS; developers update schema templates manually when they remember. This separation creates a compounding gap: every page published without schema is a citation leak.',
          'The automation target: schema should be data-driven from CMS fields, not hardcoded in templates. Author name, publish date, category, FAQ content, these all live in CMS fields and should flow automatically into JSON-LD.',
          'Fully automated schema is achievable for: Article (from post fields), FAQPage (from FAQ block content), BreadcrumbList (from URL structure), and SoftwareApplication (from product data fields). Organization schema should be global and template-level.',
        ],
      },
      {
        heading: 'Implementation by CMS Type',
        content: [
          'WordPress: Yoast SEO and Rank Math both support programmatic JSON-LD generation from post fields. Use their Schema API to extend output with custom types. For FAQ blocks, use a Gutenberg block that renders both visual HTML and FAQPage JSON-LD from the same field source.',
          'Contentful / Sanity / Headless CMS: build a schema generation utility that runs at build time or as a serverless function, consuming CMS content fields and outputting JSON-LD blocks. Inject these into the document head via your frontend rendering pipeline.',
          'Custom builds: implement a schema factory function that accepts page type and content fields as inputs and returns the appropriate JSON-LD block. Call this from your page template, not from individual page implementations.',
        ],
      },
      {
        heading: 'Maintaining Schema Quality at Scale',
        content: [
          "Automated schema generation reduces gaps but can introduce systematic errors. Validate schema programmatically: run Google's Rich Results Test API against every published page as part of your CI/CD pipeline.",
          'Monitor for schema regressions after CMS or frontend updates. A plugin update, template change, or CMS migration can silently break schema output across thousands of pages. Add schema presence and validity as a monitoring signal.',
          'Establish schema review as part of your content brief process. For high-priority pages (product, pricing, case studies), review the expected schema types before writing begins, not after publication.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Do I need a developer to automate schema generation?',
        answer:
          'For most CMS platforms, no. Yoast, Rank Math, and equivalent plugins handle schema generation from CMS fields with configuration only. Headless CMS setups typically require a developer to build the schema generation pipeline.',
      },
      {
        question: 'What is the minimum schema set for every new page?',
        answer:
          'Every page: Organization (global), WebPage or Article (page-specific). Add FAQPage when the page has Q&A content. Add BreadcrumbList for all non-homepage pages. Add SoftwareApplication or Product for product pages.',
      },
      {
        question: 'How do I handle schema for user-generated content?',
        answer:
          'For blog comments, forum posts, and review content, use UserReview or Comment schema with explicit author attribution. Do not emit Article schema for user-generated content, it conflates UGC with editorial credibility.',
      },
    ],
    internalLinks: [
      {
        label: 'The AiVIS Cite Ledger workflow',
        to: '/ai-visibility-engineering/the-aivis-workflow',
      },
      {
        label: 'Internal AI visibility dashboard',
        to: '/ai-visibility-engineering/internal-dashboard',
      },
      {
        label: 'Data structure for AI citation',
        to: '/citation-readiness/data-structure-for-ai-citation',
      },
    ],
    ctaText: 'Audit your schema coverage',
    ctaLink: '/',
  },
];
