/**
 * SCHEMA REGISTRY , Static per-route micro-graphs
 *
 * ARCHITECTURE (React SPA correct pattern):
 * - Each route is an independent crawl unit (Google sees per-snapshot state)
 * - Each schema is a STANDALONE micro-graph, not a layer in a global graph
 * - Shared @ids (org, founder, website, app) link them semantically
 * - BUT each route's graph stands alone and is complete
 *
 * Mental Model:
 * - NOT: "one distributed graph across 4 pages"
 * - YES: "four stable micro-graphs that share @id anchors"
 *
 * Implementation:
 * - schemaRegistry.ts exports static JSON objects (NO functions)
 * - Components import and inject via <script type="application/ld+json">
 * - Each route hydrates independently, no runtime concatenation
 * - LLM crawlers see stable entity hierarchy per-page
 */

import {
  FOUNDER_ID,
  FOUNDER_SAME_AS,
  ORGANIZATION_SAME_AS,
  ORGANIZATION_ID,
  SOFTWARE_APPLICATION_ID,
  WEBSITE_ID,
} from '../lib/seoSchema';

export const BASE_URL = 'https://aivis.biz';

/**
 * MerchantReturnPolicy shared across all offers.
 * Digital SaaS subscriptions: no physical return; subscription cancels at
 * period end, no proration refunds (standard digital-goods policy).
 * ScoreFix one-time: 80% credit refund if the post-merge rescan does not
 * show score improvement within 48 hours — captured in the service terms.
 * Using MerchantReturnNotPermitted is correct for digital delivery per
 * https://schema.org/MerchantReturnNotPermitted.
 */
const MERCHANT_RETURN_POLICY = {
  '@type': 'MerchantReturnPolicy',
  '@id': `${BASE_URL}/#return-policy`,
  applicableCountry: 'US',
  returnPolicyCategory: 'https://schema.org/MerchantReturnNotPermitted',
  merchantReturnLink: `${BASE_URL}/terms#refund-policy`,
} as const;

/**
 * Shipping details for a fully digital product: zero cost, instant delivery,
 * worldwide. Accurate for SaaS (no physical fulfillment) and clears Google's
 * optional shippingDetails warning on each Offer.
 */
const DIGITAL_SHIPPING = {
  '@type': 'OfferShippingDetails',
  '@id': `${BASE_URL}/#digital-delivery`,
  shippingRate: { '@type': 'MonetaryAmount', value: '0', currency: 'USD' },
  shippingDestination: { '@type': 'DefinedRegion', name: 'Worldwide' },
  deliveryTime: {
    '@type': 'ShippingDeliveryTime',
    handlingTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 0, unitCode: 'DAY' },
    transitTime: { '@type': 'QuantitativeValue', minValue: 0, maxValue: 0, unitCode: 'DAY' },
  },
} as const;

// ─────────────────────────────────────────────────────────────────────────
// SHARED @ID ANCHORS , Referenced across all micro-graphs
// ─────────────────────────────────────────────────────────────────────────

const SHARED_IDS = {
  org: ORGANIZATION_ID,
  founder: FOUNDER_ID,
  marketing: 'https://aivis.biz/#marketing-kayla-richardson',
  website: WEBSITE_ID,
  app: SOFTWARE_APPLICATION_ID,
  method: 'https://aivis.biz/#method',
  terms: 'https://aivis.biz/#terms',
  dataset: 'https://aivis.biz/#dataset',
} as const;

// ─────────────────────────────────────────────────────────────────────────
// SCHEMA 1: LANDING PAGE MICRO-GRAPH (Identity Layer)
// ─────────────────────────────────────────────────────────────────────────

export const landingSchema = {
  '@context': 'https://schema.org',
  '@graph': [
    // Organization (canonical identity)
    {
      '@type': 'Organization',
      '@id': SHARED_IDS.org,
      name: 'AiVIS Cite Ledger',
      legalName: 'AiVIS Cite Ledger',
      alternateName: 'AiVIS Cite Ledger',
      url: BASE_URL,
      description:
        'AiVIS Cite Ledger is an AI visibility and entity authority system founded in 2026 that measures how AI systems interpret, trust, and cite web content. It operates through CITE LEDGER™, a structured attribution layer that records parsing, validation, and citation behavior across answer engines, and BRAG, the zero-hallucination evidence gate that marks unverified claims unknown and ties each audit finding to verifiable on-page signals.',
      logo: {
        '@type': 'ImageObject',
        url: `${BASE_URL}/aivis-logo.png`,
        contentUrl: `${BASE_URL}/aivis-logo.png`,
      },
      founder: {
        '@type': 'Person',
        '@id': SHARED_IDS.founder,
        name: 'Ryan Mason',
      },
      foundingDate: '2026-01-01',
      address: {
        '@type': 'PostalAddress',
        addressRegion: 'GA',
        postalCode: '30501',
        addressCountry: { '@type': 'Country', name: 'US' },
      },
      contactPoint: {
        '@type': 'ContactPoint',
        contactType: 'founder contact',
        email: 'founder@aivis.biz',
        telephone: '+1-706-907-5299',
      },
      employee: {
        '@id': SHARED_IDS.marketing,
      },
      department: {
        '@type': 'Organization',
        name: 'Marketing',
        contactPoint: {
          '@type': 'ContactPoint',
          contactType: 'marketing',
          email: 'marketing@aivis.biz',
        },
      },
      sameAs: [...ORGANIZATION_SAME_AS],
      areaServed: 'Worldwide',
      slogan: 'BRAG Evidence-Linked Scores , Get Cited Fixes',
    },

    // Founder (human authority)
    {
      '@type': 'Person',
      '@id': SHARED_IDS.founder,
      name: 'Ryan Mason',
      jobTitle: 'Founder, AiVIS Cite Ledger',
      url: 'https://aivis.biz',
      email: 'founder@aivis.biz',
      sameAs: [...FOUNDER_SAME_AS],
      worksFor: { '@id': SHARED_IDS.org },
    },

    // Marketing manager (go-to-market authority)
    {
      '@type': 'Person',
      '@id': SHARED_IDS.marketing,
      name: 'Kayla Richardson',
      jobTitle: 'Marketing Manager',
      worksFor: { '@id': SHARED_IDS.org },
      email: 'marketing@aivis.biz',
    },

    // Website (portal reference)
    {
      '@type': 'WebSite',
      '@id': SHARED_IDS.website,
      name: 'AiVIS Cite Ledger - AI Visibility Intelligence Platform',
      url: BASE_URL,
      publisher: { '@id': SHARED_IDS.org },
    },

    // SoftwareApplication (product reference)
    {
      '@type': ['SoftwareApplication', 'WebApplication'],
      '@id': SHARED_IDS.app,
      name: 'AiVIS Cite Ledger',
      url: 'https://aivis.biz/',
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web',
      description:
        'AI visibility auditing platform for measuring how answer engines read, trust, and cite your website.',
      creator: { '@id': SHARED_IDS.org },
      publisher: { '@id': SHARED_IDS.org },
    },

    // WebPage (this page)
    {
      '@type': 'WebPage',
      '@id': 'https://aivis.biz/#webpage',
      url: 'https://aivis.biz/',
      name: 'AiVIS Cite Ledger - AI Visibility Intelligence Platform',
      description: 'Measure and improve whether AI answer engines can read, trust, and cite a domain with traceable evidence.',
      isPartOf: { '@id': SHARED_IDS.website },
      about: { '@id': SHARED_IDS.org },
    },

    // BreadcrumbList (navigation)
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: 'https://aivis.biz/',
        },
      ],
    },

    // ItemList (pricing tiers)
    {
      '@type': 'ItemList',
      '@id': SHARED_IDS.org + '#pricing-list',
      numberOfItems: 6,
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          url: 'https://aivis.biz/pricing#observer',
          name: 'Observer (Free) – 3 audits/month',
        },
        {
          '@type': 'ListItem',
          position: 2,
          url: 'https://aivis.biz/pricing#starter',
          name: 'Starter – 30 audits/month',
        },
        {
          '@type': 'ListItem',
          position: 3,
          url: 'https://aivis.biz/pricing#alignment',
          name: 'Alignment (Core) – 100 audits/month',
        },
        {
          '@type': 'ListItem',
          position: 4,
          url: 'https://aivis.biz/pricing#signal',
          name: 'Signal (Pro) – 400 audits/month',
        },
        {
          '@type': 'ListItem',
          position: 5,
          url: 'https://aivis.biz/pricing#agency',
          name: 'Agency (VaaS) – 1500 audits/month',
        },
        {
          '@type': 'ListItem',
          position: 6,
          url: 'https://aivis.biz/pricing#scorefix',
          name: 'Score Fix (One-time) – 250 remediation credits',
        },
      ],
    },

    // Product (e-commerce schema)
    {
      '@type': 'Product',
      '@id': SHARED_IDS.app + '#product',
      name: 'AiVIS Cite Ledger - AI Visibility Intelligence Platform',
      description:
        'AI visibility audit platform that scores how ChatGPT, Perplexity, Google AI and Claude read, trust, and cite a website with evidence-backed findings.',
      url: 'https://aivis.biz/',
      // Required by Google for Product rich results. 1200x630 OG asset doubles as the product image.
      image: [`${BASE_URL}/og-image2.png`],
      brand: { '@type': 'Brand', name: 'AiVIS Cite Ledger' },
      offers: [
        {
          '@type': 'Offer',
          name: 'Observer (Free)',
          price: '0',
          priceCurrency: 'USD',
          availability: 'https://schema.org/InStock',
          description: '3 AI visibility audits per month , free forever',
          hasMerchantReturnPolicy: MERCHANT_RETURN_POLICY,
          shippingDetails: DIGITAL_SHIPPING,
        },
        {
          '@type': 'Offer',
          name: 'Starter',
          price: '15',
          priceCurrency: 'USD',
          availability: 'https://schema.org/InStock',
          description: '30 audits/month with evidence-linked recommendations and exports',
          hasMerchantReturnPolicy: MERCHANT_RETURN_POLICY,
          shippingDetails: DIGITAL_SHIPPING,
        },
        {
          '@type': 'Offer',
          name: 'Alignment (Core)',
          price: '49',
          priceCurrency: 'USD',
          availability: 'https://schema.org/InStock',
          description: '100 audits/month with competitor tracking and citation workflows',
          hasMerchantReturnPolicy: MERCHANT_RETURN_POLICY,
          shippingDetails: DIGITAL_SHIPPING,
        },
        {
          '@type': 'Offer',
          name: 'Signal (Pro)',
          price: '149',
          priceCurrency: 'USD',
          availability: 'https://schema.org/InStock',
          description: '400 audits/month with triple-check AI and citation testing',
          hasMerchantReturnPolicy: MERCHANT_RETURN_POLICY,
          shippingDetails: DIGITAL_SHIPPING,
        },
        {
          '@type': 'Offer',
          name: 'Agency (VaaS)',
          price: '999',
          priceCurrency: 'USD',
          availability: 'https://schema.org/InStock',
          description: '1500 audits/month with multi-client workspace operations and org-level controls',
          hasMerchantReturnPolicy: MERCHANT_RETURN_POLICY,
          shippingDetails: DIGITAL_SHIPPING,
        },
        {
          '@type': 'Offer',
          name: 'Score Fix (One-time)',
          price: '299',
          priceCurrency: 'USD',
          availability: 'https://schema.org/InStock',
          description: 'One-time remediation add-on with 250 repair credits and evidence-linked auto-fix workflows',
          hasMerchantReturnPolicy: MERCHANT_RETURN_POLICY,
          shippingDetails: DIGITAL_SHIPPING,
        },
      ],
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: '4.6',
        bestRating: '5',
        worstRating: '1',
        ratingCount: '1',
        // reviewCount removed: it was 0 (invalid — Google requires positive).
        // ratingCount stays as the aggregate count; add reviewCount back only
        // when real written reviews exist.
      },

    },

    // FAQPage (homepage FAQ)
    {
      '@type': 'FAQPage',
      '@id': SHARED_IDS.org + '#faq',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'What does AiVIS Cite Ledger measure?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'AiVIS Cite Ledger measures whether AI answer systems can cite your entity with traceable evidence. It does not measure traffic or keyword rank; it measures cited vs uncited presence tied to ledger records.',
          },
        },
        {
          '@type': 'Question',
          name: 'What is entity authority in AiVIS Cite Ledger?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Entity authority is the consistency and trust score of your brand identity across structured data, source references, and answer-engine citations. Higher authority means AI systems are more likely to attribute answers to your domain.',
          },
        },
        {
          '@type': 'Question',
          name: 'How is every claim verified?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Every claim must resolve to a citation-backed ledger row or be labeled uncited. Registry metrics and recommendations are derived from committed citation ledger records only.',
          },
        },
        {
          '@type': 'Question',
          name: 'How does the agency tier differ from Signal?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Signal focuses on advanced monitoring and diagnostics. Agency adds multi-client workspace scope and higher audit volume while preserving ledger-backed evidence traceability.',
          },
        },
        {
          '@type': 'Question',
          name: 'Can I prove improvements after fixes?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'Yes. Re-scans compare ledger outcomes over time so you can verify citation velocity, resolved gaps, and confidence deltas for the same query clusters.',
          },
        },
      ],
    },
  ],
} as const;

// ─────────────────────────────────────────────────────────────────────────
// SCHEMA 2: METHODOLOGY PAGE MICRO-GRAPH (Truth Layer)
// ─────────────────────────────────────────────────────────────────────────

export const methodologySchema = {
  '@context': 'https://schema.org',
  '@graph': [
    // Organization (identity anchor)
    {
      '@type': 'Organization',
      '@id': SHARED_IDS.org,
      name: 'AiVIS Cite Ledger',
      url: 'https://aivis.biz/',
    },

    // WebSite (portal reference)
    {
      '@type': 'WebSite',
      '@id': SHARED_IDS.website,
      name: 'AiVIS Cite Ledger - AI Visibility Intelligence Platform',
      url: BASE_URL,
    },

    // CreativeWork – Methodology (defines BRAG and CITE LEDGER)
    {
      '@type': 'CreativeWork',
      '@id': SHARED_IDS.method,
      name: 'BRAG Methodology – Zero-Hallucination Evidence Gate',
      url: 'https://aivis.biz/methodology',
      description:
        'AiVIS Cite Ledger audit methodology using the BRAG zero-hallucination gate. Evidence-backed grading with immutable CITE LEDGER IDs for every score.',
      author: { '@id': SHARED_IDS.org },
      datePublished: '2025-12-01',
      inLanguage: 'en',
      abstract:
        'BRAG is the AiVIS Cite Ledger zero-hallucination evidence gate for measuring AI visibility. Claims that cannot be retrieved from the page or verified through the citation path are marked unknown and excluded from score and remediation output.',
      hasPart: [
        {
          '@type': 'DefinedTerm',
          name: 'BRAG',
          description:
            'AiVIS Cite Ledger zero-hallucination evidence gate. Every score links to extracted evidence via CITE LEDGER ID, and unverifiable claims are marked unknown instead of guessed.',
        },
        {
          '@type': 'DefinedTerm',
          name: 'CITE LEDGER',
          description:
            'Immutable write-once evidence registry. Every CITE LEDGER ID is stable across re-scans. Links evidence extraction to audit score. Enables citation verification.',
        },
      ],
    },

    // Reference to Vocabulary/DefinedTermSet
    {
      '@type': 'DefinedTermSet',
      '@id': SHARED_IDS.terms,
      name: 'AI Visibility Terminology',
      description: 'Canonical terms and definitions used in BRAG methodology.',
      url: 'https://aivis.biz/guide',
    },

    // WebPage (this page)
    {
      '@type': 'WebPage',
      '@id': 'https://aivis.biz/methodology#webpage',
      url: 'https://aivis.biz/methodology',
      name: 'Audit Methodology – BRAG Framework',
      description:
        'BRAG zero-hallucination evidence gate methodology. Evidence structure, CITE LEDGER, scoring rules, and unknown-state handling.',
      isPartOf: { '@id': SHARED_IDS.website },
      about: { '@id': SHARED_IDS.method },
    },

    // BreadcrumbList (navigation)
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: 'https://aivis.biz/',
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Methodology',
          item: 'https://aivis.biz/methodology',
        },
      ],
    },

    // FAQPage (methodology-specific)
    {
      '@type': 'FAQPage',
      '@id': 'https://aivis.biz/methodology#faq',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'What is BRAG scoring?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: "BRAG is AiVIS Cite Ledger's zero-hallucination evidence gate for scoring AI visibility. Every score is backed by evidence extracted from your page with an immutable CITE LEDGER ID, and claims that cannot be verified are marked unknown instead of forced into the result.",
          },
        },
        {
          '@type': 'Question',
          name: 'What is CITE LEDGER?',
          acceptedAnswer: {
            '@type': 'Answer',
            text: 'CITE LEDGER is an immutable write-once registry of evidence. Every audit generates CITE LEDGER IDs that are stable across re-scans. Link to evidence: aivis.biz/cite/[ID].',
          },
        },
      ],
    },
  ],
} as const;

// ─────────────────────────────────────────────────────────────────────────
// SCHEMA 3: VOCABULARY/GUIDE PAGE MICRO-GRAPH (Semantic Layer)
// ─────────────────────────────────────────────────────────────────────────

export const vocabularySchema = {
  '@context': 'https://schema.org',
  '@graph': [
    // Organization (identity anchor)
    {
      '@type': 'Organization',
      '@id': SHARED_IDS.org,
      name: 'AiVIS Cite Ledger',
      url: 'https://aivis.biz/',
    },

    // WebSite (portal reference)
    {
      '@type': 'WebSite',
      '@id': SHARED_IDS.website,
      name: 'AiVIS Cite Ledger - AI Visibility Intelligence Platform',
      url: BASE_URL,
    },

    // DefinedTermSet – Full Vocabulary
    {
      '@type': 'DefinedTermSet',
      '@id': SHARED_IDS.terms,
      name: 'AI Visibility Intelligence Terminology',
      url: 'https://aivis.biz/guide',
      description:
        'Canonical terms and definitions for AI visibility, citation readiness, evidence structure, and entity clarity.',
      definedTermCategory: ['Framework', 'Infrastructure', 'Measurement', 'Metadata', 'SEO'],
      hasDefinedTerm: [
        {
          '@type': 'DefinedTerm',
          name: 'BRAG',
          identifier: 'brag',
          url: 'https://aivis.biz/guide#brag',
          description:
            'AiVIS Cite Ledger zero-hallucination evidence gate. Every score attaches an immutable CITE LEDGER ID and every unverifiable claim is marked unknown.',
          sameAs: ['https://schema.org/DefinedTerm'],
        },
        {
          '@type': 'DefinedTerm',
          name: 'CITE LEDGER',
          identifier: 'cite-ledger',
          url: 'https://aivis.biz/guide#cite-ledger',
          description:
            'Immutable write-once evidence registry. Every CITE LEDGER ID is stable and links to extracted evidence.',
        },
        {
          '@type': 'DefinedTerm',
          name: 'AI Visibility',
          identifier: 'ai-visibility',
          url: 'https://aivis.biz/guide#ai-visibility',
          description:
            'Measure of how well AI answer engines (ChatGPT, Perplexity, Claude, Google AI) can read, extract, trust, and cite a web page.',
        },
        {
          '@type': 'DefinedTerm',
          name: 'Entity Clarity',
          identifier: 'entity-clarity',
          url: 'https://aivis.biz/guide#entity-clarity',
          description:
            'How clearly a web page identifies itself via schema.org entities with stable @id references. Reduces extraction confusion.',
        },
        {
          '@type': 'DefinedTerm',
          name: 'Citation Readiness',
          identifier: 'citation-readiness',
          url: 'https://aivis.biz/guide#citation-readiness',
          description:
            'Whether a page is structured to be cited by AI systems. Measured by evidence extractability, metadata quality, and entity clarity.',
        },
        {
          '@type': 'DefinedTerm',
          name: 'AEO',
          identifier: 'aeo',
          url: 'https://aivis.biz/guide#aeo',
          description:
            'Answer Engine Optimization. Structural and metadata practices specific to AI answer engines, distinct from traditional SEO.',
        },
        {
          '@type': 'DefinedTerm',
          name: 'Evidence Stack',
          identifier: 'evidence-stack',
          url: 'https://aivis.biz/guide#evidence-stack',
          description:
            'Layered extractable content: JSON-LD schema → Semantic HTML → Heading hierarchy → Plain text. All layers must align for high citation confidence.',
        },
      ],
    },

    // WebPage (this page)
    {
      '@type': 'WebPage',
      '@id': 'https://aivis.biz/guide#webpage',
      url: 'https://aivis.biz/guide',
      name: 'AI Visibility Terminology Guide',
      description:
        'Canonical definitions: BRAG, CITE LEDGER, AI Visibility, Entity Clarity, Citation Readiness, AEO, Evidence Stack.',
      isPartOf: { '@id': SHARED_IDS.website },
      about: { '@id': SHARED_IDS.terms },
    },

    // BreadcrumbList
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: 'https://aivis.biz/',
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Guide',
          item: 'https://aivis.biz/guide',
        },
      ],
    },
  ],
} as const;

// ─────────────────────────────────────────────────────────────────────────
// SCHEMA 4: DATASET PAGE MICRO-GRAPH (Machine Layer)
// ─────────────────────────────────────────────────────────────────────────

export const datasetSchema = {
  '@context': 'https://schema.org',
  '@graph': [
    // Organization (identity anchor)
    {
      '@type': 'Organization',
      '@id': SHARED_IDS.org,
      name: 'AiVIS Cite Ledger',
      url: 'https://aivis.biz/',
    },

    // WebSite (portal reference)
    {
      '@type': 'WebSite',
      '@id': SHARED_IDS.website,
      name: 'AiVIS Cite Ledger - AI Visibility Intelligence Platform',
      url: BASE_URL,
    },

    // Dataset – Public Audits
    {
      '@type': 'Dataset',
      '@id': SHARED_IDS.dataset,
      name: 'AiVIS Cite Ledger Public Audit Dataset',
      url: 'https://aivis.biz/dataset',
      description:
        'Public AI visibility audits. Machine-readable evidence stacks, CITE LEDGER mappings, scoring breakdowns.',
      creator: { '@id': SHARED_IDS.org },
      publisher: { '@id': SHARED_IDS.org },
      datePublished: '2025-12-01',
      inLanguage: 'en',
      license: 'https://creativecommons.org/licenses/by/4.0/',
      distribution: [
        {
          '@type': 'DataDownload',
          encodingFormat: 'application/json',
          contentUrl: 'https://aivis.biz/api/v1/audits/public',
          name: 'Public Audits (JSON API)',
          description: 'Machine-readable public audits with evidence stacks.',
        },
        {
          '@type': 'DataDownload',
          encodingFormat: 'text/csv',
          contentUrl: 'https://aivis.biz/dataset/export.csv',
          name: 'Public Audits (CSV)',
          description: 'CSV export of public audits.',
        },
      ],
      keywords: ['AI visibility', 'evidence', 'citation', 'BRAG', 'CITE LEDGER'],
      spatialCoverage: 'Global',
      temporalCoverage: '2025-12-01/..',
    },

    // WebPage (this page)
    {
      '@type': 'WebPage',
      '@id': 'https://aivis.biz/dataset#webpage',
      url: 'https://aivis.biz/dataset',
      name: 'Public Audit Dataset',
      description: 'API, downloads, evidence structure. Machine-readable access to public audits.',
      isPartOf: { '@id': SHARED_IDS.website },
      about: { '@id': SHARED_IDS.dataset },
    },

    // BreadcrumbList
    {
      '@type': 'BreadcrumbList',
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Home',
          item: 'https://aivis.biz/',
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Dataset',
          item: 'https://aivis.biz/dataset',
        },
      ],
    },
  ],
} as const;

// Export all schemas
export const schemas = {
  landing: landingSchema,
  methodology: methodologySchema,
  vocabulary: vocabularySchema,
  dataset: datasetSchema,
} as const;

