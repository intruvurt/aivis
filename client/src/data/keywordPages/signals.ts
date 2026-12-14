import type { KeywordPage } from './types.js';

export const signalPages: KeywordPage[] = [
  {
    slug: 'json-ld',
    cluster: 'signals',
    title: 'What JSON-LD Does My Site Need for AI Citations?',
    metaTitle: 'What JSON-LD Does My Site Need for AI Answer Engine Citations?',
    metaDescription:
      'JSON-LD is the structured data format AI models prefer. Learn how to implement it for maximum AI citation potential.',
    primaryKeyword: 'json ld ai visibility',
    secondaryKeyword: 'json ld structured data',
    hook: "JSON-LD is how you tell AI models the facts about your content in a machine-readable format. It's the single most impactful structured data signal for AI citations.",
    sections: [
      {
        heading: 'What is JSON-LD?',
        content: [
          "JSON-LD (JavaScript Object Notation for Linked Data) is a structured data format embedded in a <script type='application/ld+json'> tag in your page's HTML head.",
          'It describes entities (Article, Organization, FAQ, Product) with machine-parseable properties that AI models use from classification, attribution, and citation.',
        ],
      },
      {
        heading: 'Why AI Models Prefer JSON-LD',
        content: [
          'JSON-LD is self-contained and separate from your visual HTML. AI parsers can extract it without navigating DOM structure or interpreting CSS classes.',
          "Google, OpenAI, and Anthropic all consume JSON-LD for content understanding. It's the de facto standard for structured data in AI-era web publishing.",
        ],
      },
      {
        heading: 'Essential JSON-LD Types',
        content: [
          'Organization: your brand entity with name, url, logo, founding date, and social profiles. Add to every page.',
          'Article: for blog posts and editorial content. Includes headline, author, datePublished, dateModified, and description.',
          'FAQPage: for pages with Q&A content. Each question-answer pair becomes a mainEntity that AI models can extract directly.',
          'BreadcrumbList: shows page position in your site hierarchy, helping AI models understand content context.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Is JSON-LD better than Microdata?',
        answer:
          "For AI visibility, yes. JSON-LD is easier to implement, maintain, and parse. It's the format AI models and Google recommend.",
      },
      {
        question: 'Where does JSON-LD go in my HTML?',
        answer:
          "In a <script type='application/ld+json'> tag, typically in the <head>. It can also go in the <body> but head placement is conventional.",
      },
      {
        question: 'Can I have multiple JSON-LD blocks?',
        answer:
          'Yes. You can have separate blocks for Organization, Article, and FAQ on the same page. Each is parsed independently.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Schema.org types', to: '/signals/schema-org' },
      { label: 'FAQ schema guide', to: '/signals/faq-schema' },
      { label: 'Missing structured data', to: '/problems/missing-structured-data' },
    ],
    ctaText: 'Check your JSON-LD',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'open-graph',
    cluster: 'signals',
    title: 'Do Open Graph Tags Help AI Engines Cite My Content?',
    metaTitle: 'Do Open Graph Tags Help AI Answer Engines Cite My Content?',
    metaDescription:
      'Open Graph tags help AI models classify and display your content. Learn which OG tags matter most for AI citations.',
    primaryKeyword: 'open graph ai visibility',
    secondaryKeyword: 'og tags ai citations',
    hook: "Open Graph tags are your content's preview card for AI systems. They provide quick classification signals that AI models use before diving into your full content.",
    sections: [
      {
        heading: 'How AI Uses Open Graph',
        content: [
          'AI models read og:title, og:description, og:type, and og:url as fast-classification signals. They help models decide whether a page is worth deep-parsing.',
          'Citation engines like Perplexity use og:image and og:title for result formatting, affecting how your content appears in AI-generated answers.',
        ],
      },
      {
        heading: 'Essential OG Tags',
        content: [
          "og:title, your page's headline for AI. Should match or closely align with your H1.",
          'og:description, a 150-160 character summary. AI models use this for content classification.',
          "og:type, 'article' for content pages, 'website' for your homepage. Tells AI what kind of content to expect.",
          'og:url, the canonical URL. Helps AI models deduplicate when they encounter the same content at different URLs.',
        ],
      },
      {
        heading: 'OG Tag Best Practices',
        content: [
          'Set unique OG tags for every page. Generic or missing OG tags force AI to auto-classify, which is less accurate.',
          'Ensure og:title and og:description are distinct from each other and from your regular title and meta description, they serve different contexts.',
          'Validate with an AI visibility audit to catch duplicates, empties, and missing required OG tags.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Are OG tags the same as meta tags?',
        answer:
          "OG tags are a specific type of meta tag in the <head> section. They use the 'property' attribute (property='og:title') instead of 'name'.",
      },
      {
        question: 'Do all AI models use OG tags?',
        answer:
          'Most web-browsing AI models (Perplexity, ChatGPT browsing) read OG tags. Training crawlers may also use them for content classification.',
      },
      {
        question: 'Can OG tags conflict with regular meta tags?',
        answer:
          "They shouldn't if set correctly. OG tags complement regular meta tags. Set both, regular meta for search engines, OG for social and AI platforms.",
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Broken OG tags', to: '/problems/broken-open-graph' },
      { label: 'Meta descriptions', to: '/signals/meta-descriptions' },
      { label: 'JSON-LD guide', to: '/signals/json-ld' },
    ],
    ctaText: 'Validate your OG tags',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'meta-descriptions',
    cluster: 'signals',
    title: 'Do AI Answer Engines Actually Read Meta Descriptions?',
    metaTitle: 'Do AI Answer Engines Actually Use My Meta Descriptions?',
    metaDescription:
      'Write meta descriptions that help AI models accurately summarize and cite your content. Best practices for AI-era descriptions.',
    primaryKeyword: 'meta descriptions ai visibility',
    secondaryKeyword: 'meta description ai citations',
    hook: 'Your meta description is the first summary AI models read. A well-written description anchors AI understanding; a missing or generic one lets AI make up its own summary.',
    sections: [
      {
        heading: 'Meta Descriptions in the AI Context',
        content: [
          "AI models use meta descriptions as trusted content summaries. When present, they reduce the model's need to extract and summarize from raw page content.",
          'For citation engines, the meta description often becomes the snippet shown alongside your cited URL, making it your pitch to AI users.',
        ],
      },
      {
        heading: 'Writing AI-Optimized Descriptions',
        content: [
          "Be specific and factual: state what the page covers, who it's for, and what the reader gains. Avoid vague marketing language.",
          'Include your primary keyword naturally. AI models weight description keywords for topical classification.',
          'Target 150-160 characters, long enough to be informative, short enough to display completely in AI citation panels.',
        ],
      },
      {
        heading: 'Common Mistakes',
        content: [
          'Auto-generated descriptions that truncate mid-sentence, creating misleading summaries.',
          'Duplicate descriptions across multiple pages, making AI models unable to distinguish between pages.',
          'Keyword-stuffed descriptions that read like spam rather than useful summaries.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Do AI models always use meta descriptions?',
        answer:
          "Not always, but they're heavily weighted as content summaries. Missing descriptions force AI to extract their own, often less accurately.",
      },
      {
        question: 'Should my meta description match my OG description?',
        answer:
          'They can be different. Your meta description targets search engines; your og:description targets social platforms and AI. Optimize each for its context.',
      },
      {
        question: 'How do I check all my meta descriptions?',
        answer:
          'Run an AI visibility audit, it flags missing, duplicate, and truncated descriptions across your crawled pages.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Missing meta descriptions', to: '/problems/missing-meta-descriptions' },
      { label: 'Open Graph tags', to: '/signals/open-graph' },
      { label: 'Content depth', to: '/signals/content-length' },
    ],
    ctaText: 'Audit your descriptions',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'canonical-urls',
    cluster: 'signals',
    title: 'How Do Canonical URLs Affect AI Answer Engine Citations?',
    metaTitle: 'How Do Canonical URLs Affect AI Citations?',
    metaDescription:
      'Canonical URLs tell AI models which version of your content is authoritative. Essential for deduplication and citation accuracy.',
    primaryKeyword: 'canonical urls ai visibility',
    secondaryKeyword: 'canonical tags ai citations',
    hook: "Without canonical URLs, AI models can't tell which version of your page is the real one. Canonicals are the deduplication signal that determines which URL gets cited.",
    sections: [
      {
        heading: 'How Canonicals Work for AI',
        content: [
          'The rel=canonical tag in your HTML head points to the preferred URL for a page. AI crawlers use this to consolidate duplicate or variant pages into a single citable entity.',
        ],
      },
      {
        heading: 'Canonical Implementation',
        content: [
          "Every page should have a self-referencing canonical tag, even if there are no duplicates. This confirms to AI crawlers that the URL they're visiting is the authoritative version.",
          'For paginated content, filtered views, and URL variants, point canonicals to the primary page that should receive citations.',
        ],
      },
      {
        heading: 'Common Canonical Errors',
        content: [
          "Canonicals pointing to 404 pages, tells AI the authoritative version doesn't exist.",
          'HTTP canonicals on HTTPS pages (or vice versa), creates a protocol mismatch that confuses crawlers.',
          'Missing canonicals on the highest-traffic pages, the ones AI is most likely to encounter.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Do all pages need canonical tags?',
        answer:
          'Yes, even unique pages benefit from self-referencing canonicals. They confirm authority and prevent URL parameter variants from creating duplicates.',
      },
      {
        question: 'Can canonicals point to a different domain?',
        answer:
          'Yes, cross-domain canonicals tell AI that the authoritative version lives on another domain. Use for syndicated or republished content.',
      },
      {
        question: 'How do I check my canonical tags?',
        answer:
          'View page source and search for rel=canonical, or run an AI visibility audit which validates canonical implementation across all crawled pages.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Duplicate content fix', to: '/problems/duplicate-content' },
      { label: 'No canonical URLs', to: '/problems/no-canonical-urls' },
      { label: 'Sitemap guide', to: '/signals/sitemap-xml' },
    ],
    ctaText: 'Check your canonicals',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'robots-txt',
    cluster: 'signals',
    title: 'How Should I Configure robots.txt for AI Crawlers?',
    metaTitle: 'How to Configure robots.txt for GPTBot, ClaudeBot, and PerplexityBot',
    metaDescription:
      'Configure your robots.txt to control which AI crawlers can access your content. Allow citations without opening everything.',
    primaryKeyword: 'robots txt ai crawlers',
    secondaryKeyword: 'gptbot claudebot robots txt',
    hook: "Your robots.txt file controls which AI crawlers can access your content. Get it wrong and you're invisible; get it right and you control exactly what gets cited.",
    sections: [
      {
        heading: 'AI Crawler User-Agents',
        content: [
          'GPTBot (OpenAI), ClaudeBot (Anthropic), PerplexityBot (Perplexity), Google-Extended (Google AI), and Bytespider (ByteDance) are the major AI crawlers.',
          'Each respects robots.txt rules for their specific user-agent. You can allow some while blocking others based on your data policy.',
        ],
      },
      {
        heading: 'Recommended Configuration',
        content: [
          'For maximum AI visibility: allow GPTBot, ClaudeBot, and PerplexityBot on all public content pages.',
          "Block admin paths, login pages, user account pages, and checkout flows. AI crawlers don't need access to these.",
          'Add a Sitemap directive pointing to your XML sitemap so crawlers know where to find your content.',
        ],
      },
      {
        heading: 'Testing Your robots.txt',
        content: [
          'Visit yourdomain.com/robots.txt to verify the file is accessible and contains the rules you expect.',
          'Run an AI visibility audit to validate that your robots.txt rules actually allow AI access to your important content pages.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Should I block AI crawlers?',
        answer:
          "Only if you have a specific reason to (data licensing, privacy). Blocking AI crawlers means your content won't appear in AI-generated answers.",
      },
      {
        question: 'Can I allow citation but block training?',
        answer:
          "Some providers respect separate user-agents for citation vs training. Check each provider's documentation for the latest guidance.",
      },
      {
        question: 'What if my hosting platform controls robots.txt?',
        answer:
          "Some platforms (Shopify, Squarespace) limit robots.txt editing. Check your platform's documentation or use a CDN/proxy layer to serve a custom file.",
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Blocked by robots.txt', to: '/problems/blocked-by-robots-txt' },
      { label: 'llms.txt guide', to: '/signals/llms-txt' },
      { label: 'Sitemap guide', to: '/signals/sitemap-xml' },
    ],
    ctaText: 'Test your robots.txt',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'sitemap-xml',
    cluster: 'signals',
    title: 'Does My XML Sitemap Help AI Answer Engines Find My Content?',
    metaTitle: 'Does My XML Sitemap Help AI Answer Engines Find My Content?',
    metaDescription:
      'Your XML sitemap is the roadmap AI crawlers use to discover your content. Optimize it for AI-specific discovery patterns.',
    primaryKeyword: 'xml sitemap ai visibility',
    secondaryKeyword: 'sitemap ai crawlers',
    hook: 'AI crawlers start with your sitemap to discover content. A well-structured sitemap that prioritizes your best content dramatically improves what AI models find and cite.',
    sections: [
      {
        heading: 'How AI Crawlers Use Sitemaps',
        content: [
          'AI crawlers check /sitemap.xml as their primary discovery method. They use lastmod dates to prioritize recently updated content and changefreq hints to schedule recrawls.',
        ],
      },
      {
        heading: 'Optimizing Your Sitemap for AI',
        content: [
          'Include only high-value pages: blog posts, product pages, service pages, and key landing pages. Exclude admin, pagination, and low-value pages.',
          'Set accurate lastmod dates, AI crawlers prioritize fresher content. Fake or missing dates reduce trust in your sitemap signals.',
          'Reference your sitemap in robots.txt with the Sitemap directive: Sitemap: https://yourdomain.com/sitemap.xml',
        ],
      },
      {
        heading: 'Sitemap Size and Structure',
        content: [
          'Keep individual sitemaps under 50,000 URLs. For larger sites, use a sitemap index file.',
          'Consider separate sitemaps for different content types (blog, products, pages) so AI crawlers can prioritize specific content categories.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Is a sitemap required for AI visibility?',
        answer:
          'Not strictly, but highly recommended. Without a sitemap, AI crawlers must discover pages by following links, potentially missing deep content.',
      },
      {
        question: 'How often should my sitemap update?',
        answer:
          'Every time you publish or modify content. Most CMS platforms update sitemaps automatically.',
      },
      {
        question: 'Do AI crawlers follow sitemap priority?',
        answer:
          'Most AI crawlers focus on lastmod dates rather than priority hints. Keep lastmod accurate and your sitemap lean.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Missing sitemap', to: '/problems/missing-sitemap' },
      { label: 'robots.txt guide', to: '/signals/robots-txt' },
      { label: 'Content freshness', to: '/signals/content-freshness' },
    ],
    ctaText: 'Validate your sitemap',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'llms-txt',
    cluster: 'signals',
    title: 'What Is llms.txt and Why Do AI Models Need It?',
    metaTitle: 'What Is llms.txt and Why Do AI Models Need It?',
    metaDescription:
      'llms.txt is a new standard for describing your site directly to AI language models. Learn how to create and deploy one.',
    primaryKeyword: 'llms txt',
    secondaryKeyword: 'llms txt ai models',
    hook: 'llms.txt is like robots.txt for context instead of access. It gives AI models a curated summary of your site, improving citation accuracy and reducing hallucinations.',
    sections: [
      {
        heading: 'The llms.txt Standard',
        content: [
          'llms.txt is a plaintext file at your domain root that provides structured context about your site for AI language models.',
          'It typically includes your site name, description, key content areas, primary topics, and any citation or attribution preferences.',
        ],
      },
      {
        heading: 'Creating Your llms.txt',
        content: [
          'Start with a clear header: your site name and a one-sentence description.',
          'List your main content sections with brief descriptions of what each covers.',
          'Keep it under 500 words. AI models read llms.txt for quick context, not detailed analysis.',
          "Include any attribution preferences: how you'd like to be cited, your brand name format, and key factual claims to verify.",
        ],
      },
      {
        heading: 'Deploying llms.txt',
        content: [
          'Host the file at yourdomain.com/llms.txt. Ensure your server returns it with text/plain content type.',
          'Reference it in your robots.txt for discoverability. Some AI systems actively look for it; others follow robots.txt references.',
          "Update it whenever your site's content focus or structure changes significantly.",
        ],
      },
    ],
    faqs: [
      {
        question: 'Do AI models actually read llms.txt?',
        answer:
          'Adoption is growing. Having it in place costs nothing and provides context for any AI system that supports it, with more adopting the standard over time.',
      },
      {
        question: 'What should I include in llms.txt?',
        answer:
          'Site name, brief description, main content categories, key pages, attribution preferences, and any factual claims you want AI to verify against your site.',
      },
      {
        question: 'Is llms.txt official?',
        answer:
          "It's a community-proposed standard gaining traction. It's not governed by a standards body but is supported by an increasing number of AI tools.",
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'No llms.txt file', to: '/problems/no-llms-txt' },
      { label: 'robots.txt guide', to: '/signals/robots-txt' },
      { label: 'AI hallucinations fix', to: '/problems/ai-hallucinating-about-my-brand' },
    ],
    ctaText: 'Check for llms.txt',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'schema-org',
    cluster: 'signals',
    title: 'Which Schema.org Types Help AI Engines Cite My Site?',
    metaTitle: 'Which Schema.org Types Help AI Answer Engines Cite My Site?',
    metaDescription:
      'Schema.org provides the vocabulary AI models use to understand your content. Learn which types matter most for AI citations.',
    primaryKeyword: 'schema org ai visibility',
    secondaryKeyword: 'schema markup ai',
    hook: 'Schema.org is the vocabulary that powers structured data. AI models use it to classify, verify, and cite your content with confidence.',
    sections: [
      {
        heading: 'What is Schema.org?',
        content: [
          'Schema.org is a shared vocabulary for structured data on the web, maintained by Google, Microsoft, Yahoo, and Yandex. It defines types (Article, Organization, Product) and properties (name, author, datePublished) that AI models understand.',
        ],
      },
      {
        heading: 'Priority Schema Types for AI',
        content: [
          'Organization: your publisher identity. Essential for entity recognition and trust.',
          'Article: for editorial content. Connects content to authors, dates, and topics.',
          'FAQPage: marks Q&A content for direct extraction by AI answer engines.',
          'Product: for e-commerce. Provides verified pricing, availability, and features.',
          'BreadcrumbList: shows hierarchical position, helping AI understand content relationships.',
        ],
      },
      {
        heading: 'Implementation Best Practices',
        content: [
          "Use JSON-LD format for all Schema.org markup. It's the format AI models prefer and the easiest to maintain.",
          'Ensure schema data matches visible page content. AI models cross-reference schema claims against page text.',
          "Validate your schema output with Google's Rich Results Test and an AI visibility audit.",
        ],
      },
    ],
    faqs: [
      {
        question: 'How many schema types should I use?',
        answer:
          'Start with Organization (site-wide) and Article or Product (per page type). Add FAQ, Breadcrumb, and Person as relevant.',
      },
      {
        question: 'Does schema guarantee AI citations?',
        answer:
          'No, but it significantly improves machine verifiability, which AI models factor into citation decisions.',
      },
      {
        question: 'Is Schema.org the same as JSON-LD?',
        answer:
          'No, Schema.org is the vocabulary (types and properties). JSON-LD is the format used to express Schema.org markup in HTML.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'JSON-LD guide', to: '/signals/json-ld' },
      { label: 'FAQ schema', to: '/signals/faq-schema' },
      { label: 'No schema markup', to: '/problems/no-schema-markup' },
    ],
    ctaText: 'Audit your schema',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'heading-hierarchy',
    cluster: 'signals',
    title: 'Does H1–H6 Heading Structure Help AI Models Parse My Content?',
    metaTitle: 'Does Heading Structure (H1–H6) Help AI Models Parse My Content?',
    metaDescription:
      'AI models use heading hierarchy to understand content structure. Get your H1-H6 tags right for better AI citations.',
    primaryKeyword: 'heading hierarchy ai visibility',
    secondaryKeyword: 'h1 h2 h3 structure ai',
    hook: 'Your heading tags are the outline AI models use to understand your content. Clean, logical hierarchy makes your content extractable; broken hierarchy makes it confusing.',
    sections: [
      {
        heading: 'How AI Reads Headings',
        content: [
          'AI models build a topic tree from your heading tags. H1 is the root topic, H2s are subtopics, H3s are details. This tree guides content extraction and citation selection.',
        ],
      },
      {
        heading: 'Heading Best Practices',
        content: [
          'One H1 per page clearly stating the primary topic. Never use H1 for branding/logo text.',
          'Sequential heading levels: H1 → H2 → H3. Never skip levels (H1 → H3).',
          "Headings should be descriptive: 'How to Add JSON-LD Schema' tells AI more than 'Step 3'.",
          "Don't use headings for styling. If you need large text, use CSS, not heading tags.",
        ],
      },
      {
        heading: 'Common Heading Problems',
        content: [
          'Multiple H1 tags confuse AI about the primary topic. CMS templates sometimes add H1 to both the page title and the site header.',
          'H2-H6 tags used as decorative elements (pullquotes, captions) pollute the content hierarchy.',
          'Missing headings in long content blocks: AI models struggle to section-ize unstructured text.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Does heading hierarchy affect search ranking?',
        answer:
          'Headings affect content understanding for both traditional search and AI models. Clean hierarchy improves both.',
      },
      {
        question: 'Can AI read headings in dynamic content?',
        answer:
          'Only if the headings are in the server-rendered HTML. Client-side headings injected by JavaScript are invisible to AI crawlers.',
      },
      {
        question: 'How deep should heading hierarchy go?',
        answer:
          'H1 through H3 covers most needs. Use H4-H6 only when your content genuinely has that depth of hierarchical detail.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Poor heading structure', to: '/problems/poor-heading-structure' },
      { label: 'Content depth guide', to: '/signals/content-length' },
      { label: 'Thin content fix', to: '/problems/thin-content' },
    ],
    ctaText: 'Audit your headings',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'page-speed',
    cluster: 'signals',
    title: 'Does Page Speed Affect Whether AI Crawlers Index My Site?',
    metaTitle: 'Does Page Speed Affect Whether AI Crawlers Index My Site?',
    metaDescription:
      'AI crawlers timeout on slow pages. Optimize server response time to ensure crawlers can access and parse your content.',
    primaryKeyword: 'page speed ai visibility',
    secondaryKeyword: 'ttfb ai crawlers',
    hook: "AI crawlers operate on strict timeouts. A slow TTFB doesn't just frustrate users, it prevents AI from ever seeing your content.",
    sections: [
      {
        heading: 'AI Crawler Timeout Behavior',
        content: [
          'Most AI crawlers timeout after 5-10 seconds. TTFB (Time to First Byte) is the critical metric, crawlers need the HTML response to start within this window.',
        ],
      },
      {
        heading: 'Speed Optimization for AI',
        content: [
          'Server response time: optimize database queries, use caching layers, and deploy CDNs to get TTFB under 2 seconds.',
          'Minimize HTML payload: defer non-critical CSS/JS. AI crawlers only need the HTML content, not your full application bundle.',
          'Edge rendering: use CDN edge functions or static site generation to serve pre-built HTML from locations near AI crawler origins.',
        ],
      },
      {
        heading: 'Measuring AI-Specific Speed',
        content: [
          'Standard performance tools measure browser load time with JavaScript execution. AI crawlers only care about raw HTTP response speed.',
          "Test with curl -o /dev/null -w '%{time_starttransfer}' your-url to measure TTFB as AI crawlers experience it.",
          "Run an AI visibility audit which measures response time from an AI crawler's perspective.",
        ],
      },
    ],
    faqs: [
      {
        question: "What's a good TTFB for AI crawlers?",
        answer:
          'Under 2 seconds is ideal. Under 5 seconds is acceptable. Over 10 seconds risks crawler timeout and content loss.',
      },
      {
        question: 'Does CDN help AI visibility?',
        answer:
          'Yes, CDNs reduce TTFB globally, ensuring consistent fast access regardless of AI crawler location.',
      },
      {
        question: 'Does page weight matter for AI?',
        answer:
          "HTML size matters. Large pages with heavy inline content take longer to transmit. Images and JS don't directly affect AI crawlers since they don't load them.",
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Slow page load fix', to: '/problems/slow-page-load' },
      { label: 'JavaScript rendering', to: '/problems/javascript-rendering-blocks-ai' },
      { label: 'Content freshness', to: '/signals/content-freshness' },
    ],
    ctaText: 'Test your speed',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'mobile-responsiveness',
    cluster: 'signals',
    title: 'Does Mobile-First Design Affect AI Answer Engine Visibility?',
    metaTitle: 'Does Mobile-First Design Affect AI Answer Engine Visibility?',
    metaDescription:
      'AI crawlers often use mobile user-agents. Ensure your mobile experience delivers the same content and structure as desktop.',
    primaryKeyword: 'mobile first ai indexing',
    secondaryKeyword: 'mobile responsive ai visibility',
    hook: 'Many AI crawlers request the mobile version of your pages. If your mobile experience hides content, simplifies navigation, or strips structured data, AI sees a degraded version.',
    sections: [
      {
        heading: 'Mobile-First Crawling',
        content: [
          'Google and several AI crawlers default to mobile user-agents. They receive whatever your server sends for mobile requests, which may differ from desktop.',
          'Responsive design that serves identical HTML is ideal. Separate mobile sites (m.example.com) or dynamic serving can create content parity issues.',
        ],
      },
      {
        heading: 'Mobile Content Parity',
        content: [
          'Ensure your mobile layout includes all JSON-LD schema, meta tags, and structured content present on desktop.',
          "Don't hide content behind 'Read more' toggles or mobile-specific collapsible sections, AI crawlers may not interact with these.",
          "Mobile pages should have the same heading hierarchy as desktop. Don't remove H2/H3 headings for space.",
        ],
      },
      {
        heading: 'Testing Mobile AI Visibility',
        content: [
          'Run an AI visibility audit with your URL to check what AI crawlers receive. Compare the audit findings with what you see on desktop.',
          'Use Chrome DevTools mobile emulation to inspect the HTML source your server delivers to mobile user-agents.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Do AI crawlers request mobile pages?',
        answer:
          'Many do. Google uses mobile-first indexing, and several AI crawlers send mobile user-agent strings by default.',
      },
      {
        question: 'Does responsive design help AI visibility?',
        answer:
          'Yes, responsive design serves identical HTML to all devices, ensuring AI crawlers get the full content regardless of user-agent.',
      },
      {
        question: 'Should I have a separate mobile site?',
        answer:
          'No, responsive design is strongly preferred. Separate mobile sites risk content parity issues that hurt AI visibility.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Page speed guide', to: '/signals/page-speed' },
      { label: 'JavaScript rendering', to: '/problems/javascript-rendering-blocks-ai' },
      { label: 'Content depth', to: '/signals/content-length' },
    ],
    ctaText: 'Audit mobile visibility',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'internal-linking',
    cluster: 'signals',
    title: 'How Does Internal Linking Help AI Models Discover My Content?',
    metaTitle: 'How Does Internal Linking Help AI Models Discover My Content?',
    metaDescription:
      'AI crawlers discover content by following internal links. Build a link architecture that guides AI to your most important pages.',
    primaryKeyword: 'internal linking ai visibility',
    secondaryKeyword: 'internal link architecture ai',
    hook: 'AI crawlers navigate your site through internal links. The pages you link to most prominently from your homepage and navigation get crawled first, and cited most.',
    sections: [
      {
        heading: 'How AI Crawlers Follow Links',
        content: [
          'AI crawlers start at your homepage (or sitemap) and follow internal links to discover content. Pages with more inbound internal links are discovered faster and perceived as more important.',
        ],
      },
      {
        heading: 'Link Architecture Best Practices',
        content: [
          'Link your most important content pages from your main navigation and homepage. These get the most crawler attention.',
          "Use descriptive anchor text that tells AI what the linked page covers. 'Read our JSON-LD guide' is better than 'click here'.",
          'Create topic clusters: link related content to hub pages and from hub pages to detailed articles. This builds topical authority.',
        ],
      },
      {
        heading: 'Common Internal Link Problems',
        content: [
          'Orphan pages with zero internal links, discoverable only via sitemap, if at all.',
          'Excessive links on a single page dilute the value of each link. Keep navigation focused.',
          "JavaScript-generated links that AI crawlers can't follow because they don't execute JavaScript.",
        ],
      },
    ],
    faqs: [
      {
        question: 'How many internal links should a page have?',
        answer:
          'No fixed number, but ensure every important page is reachable within 3 clicks from the homepage. Prioritize quality and relevance over quantity.',
      },
      {
        question: 'Do breadcrumbs help AI visibility?',
        answer:
          'Yes, breadcrumbs provide structured internal links with clear hierarchy. Add BreadcrumbList schema for extra AI signal.',
      },
      {
        question: 'Should I use nofollow on internal links?',
        answer:
          'No, nofollow on internal links tells crawlers not to follow them, reducing discoverability of the linked page.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Broken internal links', to: '/problems/broken-internal-links' },
      { label: 'Breadcrumb schema', to: '/signals/breadcrumb-schema' },
      { label: 'Sitemap guide', to: '/signals/sitemap-xml' },
    ],
    ctaText: 'Audit your links',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'content-freshness',
    cluster: 'signals',
    title: 'How Do AI Models Judge Whether My Content Is Fresh?',
    metaTitle: 'How Do AI Models Judge Whether My Content Is Fresh Enough to Cite?',
    metaDescription:
      'AI models prioritize fresh content. Learn which freshness signals matter and how to maintain them for AI citation advantage.',
    primaryKeyword: 'content freshness ai visibility',
    secondaryKeyword: 'dateModified ai citations',
    hook: 'AI models weigh content freshness when generating citations. Stale content with outdated dates gets deprioritized in favor of recently updated sources.',
    sections: [
      {
        heading: 'How AI Judges Freshness',
        content: [
          'AI models check datePublished and dateModified in your Article schema. Pages updated recently are assumed more accurate for factual queries.',
          'Sitemap lastmod dates provide a secondary freshness signal that crawlers check during discovery.',
        ],
      },
      {
        heading: 'Maintaining Freshness',
        content: [
          "Update Article schema dateModified when you make meaningful content changes. Don't fake it, AI models can cross-reference content against cached versions.",
          'Regularly review and update evergreen content to keep it accurate. Even small factual updates warrant a dateModified change.',
          'Publish new content consistently to signal an active, maintained site.',
        ],
      },
      {
        heading: 'Freshness Pitfalls',
        content: [
          "Setting dateModified to today's date on unchanged content is manipulation. AI models may penalize this if the content hash hasn't changed.",
          "Removing old but still-accurate content hurts your site's depth. Update rather than delete.",
          'Auto-republishing content (changing date without changes) is detected by AI training systems.',
        ],
      },
    ],
    faqs: [
      {
        question: 'How often should I update content?',
        answer:
          'Whenever the information changes or you can add value. Meaningful updates every 3-6 months keep evergreen content competitive in AI citations.',
      },
      {
        question: 'Do AI models check actual content changes?',
        answer:
          'Some AI training systems cache content and detect when dates change without content changes. Genuine updates are always safer.',
      },
      {
        question: 'Does publishing frequency matter?',
        answer:
          'Yes, a site that publishes regularly signals active maintenance, which AI models associate with reliable information.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Schema.org for articles', to: '/signals/schema-org' },
      { label: 'Sitemap optimization', to: '/signals/sitemap-xml' },
      { label: 'Thin content fix', to: '/problems/thin-content' },
    ],
    ctaText: 'Check freshness signals',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'author-entity',
    cluster: 'signals',
    title: 'Does Author Entity Markup Help AI Models Trust My Content?',
    metaTitle: 'Does Author Entity Markup Help AI Models Trust My Content?',
    metaDescription:
      'Author entity markup connects content to verified identities. AI models use author signals for trust scoring and citation ranking.',
    primaryKeyword: 'author entity markup ai',
    secondaryKeyword: 'person schema ai visibility',
    hook: 'AI models trust attributed content more than anonymous text. Author entity markup links your content to a verified identity, boosting citation confidence.',
    sections: [
      {
        heading: 'Author Signals for AI',
        content: [
          "Person schema connecting an author to articles tells AI models who created the content and allows cross-referencing of that person's expertise and publishing history.",
        ],
      },
      {
        heading: 'Implementing Author Markup',
        content: [
          'Add Person schema with name, url (author page), jobTitle, and sameAs (links to social profiles, LinkedIn, etc.).',
          'Connect Person to Article schema via the author property. Each authored page should reference the author entity.',
          'Create dedicated author pages on your site with bio, credentials, and links to published content.',
        ],
      },
      {
        heading: 'Building Author Authority',
        content: [
          'Consistent authorship across a topic cluster builds AI recognition of domain expertise.',
          'Cross-platform presence (LinkedIn, Twitter, industry publications) validated via sameAs strengthens the entity graph.',
          'Author pages indexed by AI become authority references that boost all associated content.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Does author markup improve citations?',
        answer:
          'Yes, attributed content from known authors receives higher trust scores in AI citation ranking compared to anonymous content.',
      },
      {
        question: 'What is sameAs in Person schema?',
        answer:
          'sameAs links your author entity to verified profiles on other platforms (LinkedIn, Twitter, Wikipedia), helping AI build a trusted identity graph.',
      },
      {
        question: 'Do I need author pages for AI visibility?',
        answer:
          'Strongly recommended. Author pages give AI models a canonical reference point for the author entity, improving attribution accuracy.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'No author attribution', to: '/problems/no-author-attribution' },
      { label: 'Trust signals guide', to: '/signals/trust-signals' },
      { label: 'Schema.org markup', to: '/signals/schema-org' },
    ],
    ctaText: 'Audit author markup',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'faq-schema',
    cluster: 'signals',
    title: 'Can FAQ Schema Help My Content Get Cited in AI Answers?',
    metaTitle: 'Can FAQ Schema Help My Content Get Cited in AI Answers?',
    metaDescription:
      'FAQ schema is the highest-impact signal for AI answer inclusion. Mark up your Q&A content for direct extraction by AI models.',
    primaryKeyword: 'faq schema ai answers',
    secondaryKeyword: 'faqpage schema ai visibility',
    hook: "FAQ schema directly tells AI models: 'Here are questions and here are authoritative answers.' It's the single highest-impact signal for appearing in AI-generated answer boxes.",
    sections: [
      {
        heading: 'Why FAQ Schema Has Maximum Impact',
        content: [
          'AI answer engines (Perplexity, Google AI Overviews, ChatGPT) actively look for FAQ schema to find pre-formatted Q&A content they can cite directly.',
          'Pages with FAQ schema provide extraction-ready answers that AI models can use without interpretation, reducing hallucination risk and increasing citation confidence.',
        ],
      },
      {
        heading: 'FAQ Schema Implementation',
        content: [
          'Use FAQPage type with mainEntity array. Each entry is a Question type with name (the question) and acceptedAnswer containing the answer text.',
          "FAQ schema must match visible on-page content. Don't add schema for invisible or hidden Q&A pairs.",
          'Keep answers concise and self-contained: 2-4 sentences that fully answer the question without requiring external context.',
        ],
      },
      {
        heading: 'FAQ Content Strategy',
        content: [
          'Write questions in natural conversational language matching how people ask AI models.',
          "Target questions your audience actually asks, not marketing-driven questions. 'How does X work?' > 'Why is X the best?'.",
          'Add FAQ sections to every content page where questions naturally arise, not just dedicated FAQ pages.',
        ],
      },
    ],
    faqs: [
      {
        question: 'How many FAQs should I add per page?',
        answer:
          '3-8 per page is optimal. Enough to provide value without FAQ-stuffing. Each should address a genuine question your audience asks.',
      },
      {
        question: 'Can I reuse FAQ schema across pages?',
        answer:
          "Each page should have unique FAQs relevant to that page's topic. Duplicate FAQ schema across pages reduces the value of each.",
      },
      {
        question: 'Does FAQ schema work on product pages?',
        answer:
          'Yes, product pages benefit greatly from FAQ schema addressing common buyer questions, shipping details, and compatibility information.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Missing FAQ schema', to: '/problems/missing-faq-schema' },
      { label: 'JSON-LD guide', to: '/signals/json-ld' },
      { label: 'Schema.org overview', to: '/signals/schema-org' },
    ],
    ctaText: 'Check your FAQ schema',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'breadcrumb-schema',
    cluster: 'signals',
    title: 'Does Breadcrumb Schema Help AI Models Navigate My Site?',
    metaTitle: 'Does Breadcrumb Schema Help AI Models Navigate My Site?',
    metaDescription:
      "Breadcrumb schema helps AI models understand your site's hierarchy and content relationships. Easy to add, high impact.",
    primaryKeyword: 'breadcrumb schema ai',
    secondaryKeyword: 'breadcrumblist schema ai visibility',
    hook: "Breadcrumb schema maps your site's hierarchy for AI models. It shows where a page sits in your content structure, improving context understanding and citation accuracy.",
    sections: [
      {
        heading: 'Breadcrumbs and AI Context',
        content: [
          'BreadcrumbList schema tells AI models the hierarchical path to the current page (Home > Blog > Category > Article). This context helps AI understand topic relationships.',
        ],
      },
      {
        heading: 'Implementation',
        content: [
          'Add BreadcrumbList JSON-LD to every page. Include the full navigation path from home to the current page.',
          'Each item in the breadcrumb list has a name and url. Ensure URLs are correct and accessible.',
          'Match your breadcrumb schema to visible breadcrumb navigation on the page for consistency.',
        ],
      },
      {
        heading: 'Impact on AI',
        content: [
          "AI models use breadcrumb data to strengthen topical classification. A page nested under 'Blog > AI Visibility > Signals' is clearly topically relevant.",
          'Breadcrumb schema is easy to implement and provides contextual signal that many competitors ignore, making it a quick competitive advantage.',
        ],
      },
    ],
    faqs: [
      {
        question: 'Is breadcrumb schema important for AI?',
        answer:
          "It's a supporting signal rather than a primary one. But it's easy to add and helps AI models understand content relationships, worth the minimal effort.",
      },
      {
        question: 'Do I need visible breadcrumbs?',
        answer:
          'Google recommends matching schema to visible UI. For AI visibility, the schema is what matters, but visible breadcrumbs also help users.',
      },
      {
        question: 'How deep should breadcrumbs go?',
        answer:
          'Match your actual site structure. 2-4 levels is typical: Home > Section > Subsection > Page.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Schema.org overview', to: '/signals/schema-org' },
      { label: 'Internal linking', to: '/signals/internal-linking' },
      { label: 'Heading hierarchy', to: '/signals/heading-hierarchy' },
    ],
    ctaText: 'Add breadcrumb schema',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'alt-text',
    cluster: 'signals',
    title: 'Does Image Alt Text Help AI Answer Engines Understand My Content?',
    metaTitle: 'Does Image Alt Text Help AI Answer Engines Understand My Content?',
    metaDescription:
      "AI language models can't see images, they read alt text. Write descriptive alt attributes for AI comprehension and citations.",
    primaryKeyword: 'alt text ai visibility',
    secondaryKeyword: 'image alt text ai',
    hook: 'Images are invisible to AI language models. Alt text is the only bridge between your visual content and AI understanding. Missing alt text = missing context.',
    sections: [
      {
        heading: 'Alt Text as AI Context',
        content: [
          "AI language models process text, not pixels. Your alt attribute is the only information they receive about an image's content and significance.",
        ],
      },
      {
        heading: 'Writing AI-Effective Alt Text',
        content: [
          "Be specific and factual: 'Bar chart showing 40% traffic increase from Q1 to Q3 2025' not 'chart'.",
          'Include relevant context: what the image shows and why it matters to the surrounding content.',
          "For decorative images, use alt='' (empty string) to signal no informational value. Don't fill decorative images with keywords.",
        ],
      },
      {
        heading: 'Alt Text at Scale',
        content: [
          'For large sites, prioritize alt text on content images (charts, infographics, product photos) over stock photos.',
          'Create alt text guidelines for content creators: include what, why, and how much detail per image type.',
          'Run an AI visibility audit to identify images missing alt text automatically.',
        ],
      },
    ],
    faqs: [
      {
        question: 'How long should alt text be?',
        answer:
          'Typically 125 characters or less for accessibility. For AI, focus on accuracy over length, concise factual descriptions work best.',
      },
      {
        question: 'Should I put keywords in alt text?',
        answer:
          'Only when genuinely relevant to the image. Keyword stuffing alt text is counterproductive, describe what the image actually shows.',
      },
      {
        question: 'Do multimodal AI models need alt text?',
        answer:
          'Multimodal models can process images directly, but alt text still provides verified context from the publisher. Both signals work together.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Images without alt text', to: '/problems/images-without-alt-text' },
      { label: 'Heading hierarchy', to: '/signals/heading-hierarchy' },
      { label: 'Content depth', to: '/signals/content-length' },
    ],
    ctaText: 'Find missing alt text',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'hreflang',
    cluster: 'signals',
    title: 'Do Hreflang Tags Help Multi-Language Sites Get Cited by AI?',
    metaTitle: 'Do Hreflang Tags Help Multi-Language Sites Get Cited by AI?',
    metaDescription:
      'Hreflang tags direct AI crawlers to the right language version of your content. Essential for multilingual AI visibility.',
    primaryKeyword: 'hreflang ai visibility',
    secondaryKeyword: 'multilingual ai citations',
    hook: "AI models serve answers in the user's language. Hreflang tags ensure they find and cite the correct language version of your content instead of guessing or serving the wrong one.",
    sections: [
      {
        heading: 'How AI Uses Hreflang',
        content: [
          "AI crawlers use hreflang to map language versions of content. When generating an answer in French, they look for hreflang='fr' to find your French version.",
        ],
      },
      {
        heading: 'Hreflang Implementation',
        content: [
          'Add hreflang link tags in the <head> of each page. Every language version must reference all other versions (including itself).',
          'Include x-default for your primary/fallback language version.',
          'Ensure reciprocal references: if your English page links to French, your French page must link back to English.',
        ],
      },
      {
        heading: 'Common Hreflang Mistakes',
        content: [
          'Non-reciprocal references: one-directional links create orphaned language versions.',
          "Wrong language codes (using 'uk' for Ukrainian instead of 'ua').",
          'Mixing language-only and language-region codes inconsistently (en vs en-US on different pages).',
        ],
      },
    ],
    faqs: [
      {
        question: 'Do I need hreflang for a single-language site?',
        answer:
          'No. Hreflang is only for sites that serve content in multiple languages or target different regions with the same language.',
      },
      {
        question: 'Can hreflang go in the sitemap?',
        answer:
          'Yes, hreflang can be specified in HTML head, HTTP headers, or the XML sitemap. HTML head is most common and easiest to validate.',
      },
      {
        question: 'What happens without hreflang on a multilingual site?',
        answer:
          'AI models may cite the wrong language version or treat translations as duplicate content, reducing citation confidence.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'No hreflang tags', to: '/problems/no-hreflang-tags' },
      { label: 'Canonical URLs', to: '/signals/canonical-urls' },
      { label: 'Duplicate content', to: '/problems/duplicate-content' },
    ],
    ctaText: 'Check your hreflang',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'content-length',
    cluster: 'signals',
    title: 'How Long Should My Content Be for AI to Cite It?',
    metaTitle: 'How Long Should Content Be for AI Answer Engines to Cite It?',
    metaDescription:
      'AI models prioritize comprehensive content. Learn the content depth signals that improve AI citation likelihood.',
    primaryKeyword: 'content depth ai visibility',
    secondaryKeyword: 'content length ai citations',
    hook: 'AI models cite sources that answer questions comprehensively. Thin pages get skipped; substantive, well-structured content gets cited, quoted, and linked.',
    sections: [
      {
        heading: 'Depth vs Length',
        content: [
          "Word count alone doesn't drive AI citations, content depth does. A 500-word page with specific data, examples, and expert insights outperforms a 2000-word page of padding.",
          'AI models value information density: facts per paragraph, specific claims per section, and actionable recommendations per page.',
        ],
      },
      {
        heading: 'Optimal Content Structure',
        content: [
          '800-2000 words for most content pages. Long enough for depth, short enough to stay focused.',
          'Clear section headings (H2/H3) that break content into extractable chunks AI models can cite individually.',
          'FAQ sections that provide direct answers to specific questions, the most citable content format for AI.',
        ],
      },
      {
        heading: 'Quality Signals AI Detects',
        content: [
          'Specific data points, statistics, and examples signal authority and depth.',
          "Original analysis or perspective that isn't available elsewhere gives AI a reason to cite you over competitors.",
          'Useful formatting: numbered steps, comparison tables, and checklists that provide structured information AI can extract.',
        ],
      },
    ],
    faqs: [
      {
        question: "What's the ideal word count for AI?",
        answer:
          '800-2000 words for most pages. Focus on covering the topic thoroughly rather than hitting a word count target.',
      },
      {
        question: 'Can a short page rank in AI answers?',
        answer:
          'Only if it contains highly specific, unique data. For general topics, comprehensive coverage is needed to compete for citations.',
      },
      {
        question: 'Does formatting affect AI citations?',
        answer:
          'Yes, headings, lists, tables, and FAQ sections make content more extractable. AI models prefer structured content they can cite precisely.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Thin content problem', to: '/problems/thin-content' },
      { label: 'Heading hierarchy', to: '/signals/heading-hierarchy' },
      { label: 'FAQ schema', to: '/signals/faq-schema' },
    ],
    ctaText: 'Audit content depth',
    ctaLink: '/app/analyze',
  },
  {
    slug: 'trust-signals',
    cluster: 'signals',
    title: 'What Trust Signals Do AI Models Check Before Citing My Site?',
    metaTitle: 'What Trust Signals Do AI Models Check Before Citing a Website?',
    metaDescription:
      'AI models assess trustworthiness before citing. Build the authority signals that make your content citation-worthy.',
    primaryKeyword: 'trust signals ai visibility',
    secondaryKeyword: 'authority signals ai citations',
    hook: "AI models don't cite everything they can read, they cite sources they trust. Trust signals are the combination of technical markup, content quality, and entity verification that earns citation privilege.",
    sections: [
      {
        heading: 'What AI Models Consider Trust',
        content: [
          'Author attribution (Person schema, bylines, author pages) establishes who is responsible for content.',
          'Organization schema with verified details (founding date, address, contact info) establishes publisher identity.',
          'External backlinks and mentions from authoritative domains signal third-party trust.',
        ],
      },
      {
        heading: 'Building Trust Signals',
        content: [
          'Complete Organization schema on every page with all verifiable business details.',
          'Author markup on all editorial content connecting to author pages with credentials.',
          'HTTPS everywhere, AI models may deprioritize non-HTTPS content as less trustworthy.',
          'Consistent NAP (Name, Address, Phone) information across your site and external listings.',
        ],
      },
      {
        heading: 'Trust vs Visibility',
        content: [
          'A page can be visible to AI (crawlable, well-structured) but not trusted enough to cite. Trust signals close this gap.',
          'Competing for AI citations in competitive niches requires both technical visibility and strong trust signals.',
          'Trust is cumulative: no single signal is decisive, but the combination of many trust signals creates citation-worthy authority.',
        ],
      },
    ],
    faqs: [
      {
        question: 'How do I increase AI trust quickly?',
        answer:
          'Start with Organization schema, author attribution, and HTTPS. These are the fastest trust signals to implement and have measurable impact.',
      },
      {
        question: 'Do backlinks still matter for AI?',
        answer:
          'Yes, AI models use link graphs as authority signals, similar to traditional search. Content cited by authoritative sites gets cited more by AI.',
      },
      {
        question: 'Can new sites earn AI citations?',
        answer:
          'Yes, but it takes longer to build trust signals. Focus on comprehensive structured data, expert authorship, and publishing authoritative content consistently.',
      },
    ],
    internalLinks: [
      { label: 'Run a free audit', to: '/app/analyze' },
      { label: 'Author entity guide', to: '/signals/author-entity' },
      { label: 'No author attribution', to: '/problems/no-author-attribution' },
      { label: 'Schema.org overview', to: '/signals/schema-org' },
    ],
    ctaText: 'Audit your trust signals',
    ctaLink: '/app/analyze',
  },
];
