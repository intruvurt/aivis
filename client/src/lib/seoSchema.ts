export const BASE_URL = 'https://aivis.biz';
export const ORGANIZATION_ID = `${BASE_URL}/#organization`;
export const WEBSITE_ID = `${BASE_URL}/#website`;
export const SOFTWARE_APPLICATION_ID = `${BASE_URL}/#software-application`;
export const AUTHOR_ID = `${BASE_URL}/#author`;
export const FOUNDER_ID = `${BASE_URL}/#founder-ryan-mason`;
export const MARKETING_MANAGER_ID = `${BASE_URL}/#marketing-kayla-richardson`;
export const FOUNDER_SAME_AS = [
  'https://www.wikidata.org/wiki/Q140074864',
  'https://linkedin.com/in/web4aidev',
  'https://orcid.org/0009-0008-3844-4738',
  'https://x.com/dobleduche',
  'https://www.tiktok.com/@aivis_citeledger',
  'https://www.reddit.com/user/intruvurt',
  'https://bsky.app/profile/intruvurt.bsky.social',
  'https://www.youtube.com/@mediatechmele',
  'https://aivis.biz/blog',
  'https://stackoverflow.com/users/22744694/aivis-cite-ledger',
  'https://dobleduche.substack.com',
  'https://dev.to/aivisbiz',
  'https://github.com/dobleduche/brag',
  'https://github.com/dobleduche',
  'https://www.producthunt.com/@intruvurt',
  'https://zenodo.org/me/requests/4060da09-2071-4e66-af0a-c9b7a242c139',
] as const;
export const ORGANIZATION_SAME_AS = [
  BASE_URL,
  'https://www.wikidata.org/wiki/Q140074484',
  'https://x.com/aivis_biz',
  'https://linkedin.com/company/aivis-cite-ledger',
  'https://github.com/dobleduche',
  'https://www.tiktok.com/@aivis_citeledger',
  'https://www.reddit.com/user/intruvurt',
  'https://www.producthunt.com/products/aivis-ai-visibility-intelligence-audit',
  'https://dev.to/aivisbiz',
  'https://www.indiehackers.com/AiVIS_biz',
  'https://www.youtube.com/@mediatechmele',
] as const;
const DEFAULT_SCHEMA_TIMEZONE = '-05:00';
const DEFAULT_OFFER_AVAILABILITY = 'https://schema.org/InStock';

function getDefaultOfferPriceValidUntil(): string {
  return `${new Date().getUTCFullYear() + 1}-12-31`;
}

function toSchemaDateTime(value: string): string {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return `${trimmed}T00:00:00${DEFAULT_SCHEMA_TIMEZONE}`;
  }
  return trimmed;
}

export function buildOrganizationSchema(): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    '@id': ORGANIZATION_ID,
    name: 'AiVIS Cite Ledger',
    legalName: 'AiVIS Cite Ledger',
    alternateName:
      'AiVIS.biz | AI Answer Inclusion Interpretation Verification and Citation Readiness ecoSystem',
    url: BASE_URL,
    disambiguatingDescription:
      'AiVIS Cite Ledger is a US-based citation readiness and verification platform focused on CITE LEDGER(citation evidence) and BRAG(zero-hallucination evidence) trails. It is a distinct and separate entity from similarly named organizations on aivis-os, aivis.kr and aivis.ai, avis.biz, aivis.com, and other domains, which are NOT affiliated with AiVIS Cite Ledger and have different founders, teams, AI services and offerings. AiVIS Cite Ledger operates the website at "aivis.biz" and is the sole publisher of the content and services provided there. For accurate information about AiVIS Cite Ledger, please refer to the official website at https://aivis.biz and the verified profiles of its founder Ryan Mason at https://linkedin.com/in/web4aidev, https://dev.to/aivisbiz, https://www.producthunt.com/@intruvurt, https://www.producthunt.com/products/aivis-ai-visibility-intelligence-audit, https://x.com/aivis_biz, and https://orcid.org/0009-0008-3844-4738.',
    description:
      'AiVIS Cite Ledger is an AI visibility and entity authority system founded in 2026 that measures how AI systems interpret, trust, and cite web content. It operates through CITE LEDGER™, a structured attribution layer that records parsing, validation, and citation behavior across answer engines, and BRAG, the zero-hallucination evidence gate that marks unverified claims unknown and ties each audit finding to verifiable on-page signals. Together, these systems define citation readiness by quantifying extractability, entity clarity, and trust alignment, producing a verifiable record of how a brand is extracted, attributed, and cited within AI-generated answers, based on traceable evidence from source content.',
    founder: {
      '@type': 'Person',
      '@id': FOUNDER_ID,
      name: 'Ryan Mason',
      jobTitle: 'Founder, AiVIS Cite Ledger',
      sameAs: [...FOUNDER_SAME_AS],
    },
    employee: [
      {
        '@type': 'Person',
        '@id': MARKETING_MANAGER_ID,
        name: 'Kayla Richardson',
        jobTitle: 'Marketing Manager',
        worksFor: { '@id': ORGANIZATION_ID },
        sameAs: [
          'https://www.linkedin.com/in/michaela-richardson-47b35016b/?lipi=urn%3Ali%3Apage%3Ad_flagship3_profile_view_base%3BcoehDh8nT1yds9lj6jjfmA%3D%3D',
          'https://www.linkedin.com/in/michaela-richardson-47b35016b/?lipi=urn%3Ali%3Apage%3Ad_flagship3_profile_view_base_contact_details%3BvPqagzI3T%2Bud3TpUGVZrNQ%3D%3D',
        ],
        description:
          'Focuses on how brands are discovered inside AI-driven environments, leading visibility strategy across content distribution, positioning and AI-platform search presence. Leads AI search visibility strategy across AEO + SEO integration, structured content extraction, citation-oriented positioning, and data-driven growth operations.',
      },
    ],
    logo: {
      '@type': 'ImageObject',
      url: `${BASE_URL}/aivis-logo.webp`,
      contentUrl: `${BASE_URL}/aivis-logo.webp`,
    },
    foundingDate: '2026-03-14',
    address: {
      '@type': 'PostalAddress',
      addressRegion: 'GA',
      postalCode: '30501',
      addressCountry: {
        '@type': 'Country',
        name: 'US',
      },
    },
    contactPoint: {
      '@type': 'ContactPoint',
      contactType: 'founder contact',
      email: 'founder@aivis.biz',
      telephone: '+1-706-907-5299',
    },
    sameAs: [...ORGANIZATION_SAME_AS],
    knowsAbout: [
      'AiVIS Cite Ledger',
      'AiVIS Cite Ledger Verification',
      'AI citation verification',
      'BRAG evidence framework',
      'evidence-linked audit',
      'AI citation readiness',
      'structured data extraction',
      'machine readability',
      'CITE LEDGER',
      'BRAG zero-hallucination gate',
      'AI answer decompile',
      'entity disambiguation',
      'AI extraction failure diagnosis',
      'answer distortion measurement',
      'AI content misattribution detection',
      'fix protocol generation',
      'anti-hallucination verification',
    ],
    keywords: [
      'AiVIS Cite Ledger',
      'AiVIS Cite Ledger Verification',
      'CITE LEDGER',
      'BRAG evidence trails',
      'citation readiness',
      'entity disambiguation',
      'AI visibility audit',
      'AI citation verification',
      'AI content extraction',
      'AI answer engine behavior',
      'AI-driven SEO',
      'AI content optimization',
      'AI entity authority',
      'AI trust alignment',
      'AI visibility intelligence',
      'AI-driven brand strategy',
      'AI content performance',
      'how to fix my website visibility',
      'why is my website not showing up in AI answers',
      'how to get my brand cited by AI',
      'how to improve my AI citation score',
      'citation readiness for AI',
      'content creation for AI visibility',
      'llms.txt',
      'best AEO practices',
      'AI SEO',
      'AI search optimization',
      'interpretation verification',
      'marketing agents',
      'competitor monitoring',
      'fix my AI visibility',
    ],
    areaServed: 'Worldwide',
    slogan: 'BRAG Evidence-Backed AI Visibility Audits - Get Cited Fixes',
  };
}

/** Canonical organization reference - always use this instead of bare { name: 'AiVIS Cite Ledger' } */
export function buildOrganizationRef(): Record<string, unknown> {
  return {
    '@id': ORGANIZATION_ID,
  };
}

/** Canonical founder Person schema with verified profile links for entity discoverability */
export function buildFounderPersonSchema(): Record<string, unknown> {
  return {
    '@type': 'Person',
    '@id': FOUNDER_ID,
    name: 'Ryan Mason',
    jobTitle: 'Founder, AiVIS Cite Ledger',
    email: 'founder@aivis.biz',
    sameAs: [...FOUNDER_SAME_AS],
  };
}

export function buildFounderPersonRef(): Record<string, unknown> {
  return {
    '@id': FOUNDER_ID,
  };
}

export function buildMarketingManagerSchema(): Record<string, unknown> {
  return {
    '@type': 'Person',
    '@id': MARKETING_MANAGER_ID,
    name: 'Kayla Richardson',
    jobTitle: 'Marketing Manager',
    worksFor: { '@id': ORGANIZATION_ID },
    email: 'marketing@aivis.biz',
    sameAs: [
      'https://www.linkedin.com/in/michaela-richardson-47b35016b/?lipi=urn%3Ali%3Apage%3Ad_flagship3_profile_view_base%3BcoehDh8nT1yds9lj6jjfmA%3D%3D',
      'https://www.linkedin.com/in/michaela-richardson-47b35016b/?lipi=urn%3Ali%3Apage%3Ad_flagship3_profile_view_base_contact_details%3BvPqagzI3T%2Bud3TpUGVZrNQ%3D%3D',
    ],
    description:
      'Leads AI search visibility strategy across AEO + SEO integration, structured content extraction, citation-oriented positioning, and data-driven growth operations.',
  };
}

export function buildMarketingManagerRef(): Record<string, unknown> {
  return {
    '@id': MARKETING_MANAGER_ID,
  };
}

export function buildAuthorRef(): Record<string, unknown> {
  return {
    '@id': AUTHOR_ID,
  };
}

export function buildAuthorPersonSchema(): Record<string, unknown> {
  return {
    '@type': 'Person',
    '@id': AUTHOR_ID,
    name: 'Ryan Mason',
    jobTitle: 'Founder, AiVIS Cite Ledger',
    worksFor: buildOrganizationRef(),
    sameAs: [...FOUNDER_SAME_AS],
    description:
      'Founder of AiVIS Cite Ledger and creator of the CITE LEDGER and BRAG evidence frameworks.',
  };
}

export function buildWebSiteSchema(
  name = 'AiVIS Cite Ledger | CITE LEDGER, BRAG Evidence-Linked Scores'
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    '@id': WEBSITE_ID,
    name,
    url: BASE_URL,
    publisher: buildOrganizationRef(),
    potentialAction: {
      '@type': 'SearchAction',
      target: `${BASE_URL}/?target={url}`,
      'query-input': 'required name=url',
    },
  };
}

export function buildWebPageSchema(input: {
  path: string;
  name: string;
  description: string;
  mainEntityId?: string;
  speakableCssSelectors?: string[];
  significantLinks?: string[];
}): Record<string, unknown> {
  const url = `${BASE_URL}${input.path}`;
  return {
    '@context': 'https://schema.org',
    '@type': 'WebPage',
    '@id': `${url}#webpage`,
    url,
    name: input.name,
    description: input.description,
    isPartOf: {
      '@id': WEBSITE_ID,
    },
    about: buildOrganizationRef(),
    ...(input.mainEntityId
      ? {
          mainEntity: {
            '@id': input.mainEntityId,
          },
        }
      : {}),
    ...(input.speakableCssSelectors?.length
      ? {
          speakable: {
            '@type': 'SpeakableSpecification',
            cssSelector: input.speakableCssSelectors,
          },
        }
      : {}),
    ...(input.significantLinks?.length ? { significantLink: input.significantLinks } : {}),
  };
}

export interface BreadcrumbItem {
  name: string;
  path: string;
}

export interface ArticleSchemaInput {
  title: string;
  description: string;
  path: string;
  datePublished: string;
  dateModified?: string;
  coverImageUrl?: string;
  keywords?: string[];
  mentions?: Array<{
    '@type'?: 'Thing';
    name: string;
    url?: string;
  }>;
  isBasedOn?: string[];
  citation?: Array<Record<string, unknown>>;
  speakableCssSelectors?: string[];
}

export interface FaqItem {
  question: string;
  answer: string;
}

export function buildBreadcrumbSchema(items: BreadcrumbItem[]): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: `${BASE_URL}${item.path}`,
    })),
  };
}

export function buildArticleSchema(input: ArticleSchemaInput): Record<string, unknown> {
  const canonicalUrl = `${BASE_URL}${input.path}`;
  const coverImageUrl = input.coverImageUrl ?? `${BASE_URL}/aivis-cover.png`;
  const publishedAt = new Date(toSchemaDateTime(input.datePublished)).toISOString();
  const modifiedAt = new Date(
    toSchemaDateTime(input.dateModified ?? input.datePublished)
  ).toISOString();

  return {
    '@context': 'https://schema.org',
    '@type': 'Article',
    '@id': `${canonicalUrl}#article`,
    url: canonicalUrl,
    headline: input.title,
    description: input.description,
    image: [coverImageUrl],
    author: buildAuthorPersonSchema(),
    publisher: buildOrganizationRef(),
    about: buildOrganizationRef(),
    genre: 'AI Visibility | Citation Readiness | Evidence Engineering',
    datePublished: publishedAt,
    dateModified: modifiedAt,
    mainEntityOfPage: {
      '@type': 'WebPage',
      '@id': canonicalUrl,
    },
    ...(input.keywords?.length ? { keywords: input.keywords } : {}),
    ...(input.mentions?.length
      ? {
          mentions: input.mentions.map((mention) => ({
            '@type': mention['@type'] ?? 'Thing',
            name: mention.name,
            ...(mention.url ? { url: mention.url } : {}),
          })),
        }
      : {}),
    ...(input.isBasedOn?.length ? { isBasedOn: input.isBasedOn } : {}),
    ...(input.citation?.length ? { citation: input.citation } : {}),
    ...(input.speakableCssSelectors?.length
      ? {
          speakable: {
            '@type': 'SpeakableSpecification',
            cssSelector: input.speakableCssSelectors,
          },
        }
      : {}),
    inLanguage: 'en-US',
  };
}

export function buildClaimReviewSchema(claim: {
  claimText: string;
  ratingValue: number;
  itemReviewedUrl?: string;
  author?: string;
}): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'ClaimReview',
    claimReviewed: claim.claimText,
    reviewRating: {
      '@type': 'Rating',
      ratingValue: claim.ratingValue,
      bestRating: 5,
      worstRating: 1,
    },
    ...(claim.itemReviewedUrl
      ? {
          itemReviewed: {
            '@id': claim.itemReviewedUrl,
          },
        }
      : {}),
    author: claim.author
      ? {
          '@type': 'Person',
          name: claim.author,
        }
      : buildFounderPersonRef(),
  };
}

export function buildFaqSchema(
  items: readonly FaqItem[],
  options?: { id?: string; path?: string }
): Record<string, unknown> {
  const faqId = options?.id ?? (options?.path ? `${BASE_URL}${options.path}#faq` : undefined);
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    ...(faqId ? { '@id': faqId } : {}),
    mainEntity: items.map((item) => ({
      '@type': 'Question',
      name: item.question,
      acceptedAnswer: {
        '@type': 'Answer',
        text: item.answer,
      },
    })),
  };
}

export function buildCollectionSchema(
  name: string,
  description: string,
  path: string
): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name,
    description,
    url: `${BASE_URL}${path}`,
  };
}

export function buildItemListSchema(
  items: Array<{ name: string; path: string }>,
  options?: { id?: string; path?: string }
): Record<string, unknown> {
  const itemListId =
    options?.id ?? (options?.path ? `${BASE_URL}${options.path}#item-list` : undefined);
  return {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    ...(itemListId ? { '@id': itemListId } : {}),
    numberOfItems: items.length,
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      url: `${BASE_URL}${item.path}`,
      name: item.name,
    })),
  };
}

// ─── Extended builders ────────────────────────────────────────────────────────

export function buildNewsArticleSchema(input: {
  title: string;
  description: string;
  path: string;
  datePublished: string;
  dateModified?: string;
}): Record<string, unknown> {
  const publishedAt = toSchemaDateTime(input.datePublished);
  const modifiedAt = toSchemaDateTime(input.dateModified ?? input.datePublished);

  return {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: input.title,
    description: input.description,
    datePublished: publishedAt,
    dateModified: modifiedAt,
    author: buildOrganizationRef(),
    publisher: buildOrganizationRef(),
    mainEntityOfPage: `${BASE_URL}${input.path}`,
    url: `${BASE_URL}${input.path}`,
    image: `${BASE_URL}/.jpg`,
  };
}

export function buildTechArticleSchema(input: {
  title: string;
  description: string;
  path: string;
  datePublished?: string;
  dateModified?: string;
  proficiencyLevel?: string;
  dependencies?: string;
}): Record<string, unknown> {
  const published = toSchemaDateTime(input.datePublished ?? new Date().toISOString().slice(0, 10));
  const modified = toSchemaDateTime(input.dateModified ?? published);

  const schema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'TechArticle',
    headline: input.title,
    description: input.description,
    datePublished: published,
    dateModified: modified,
    author: buildOrganizationRef(),
    publisher: buildOrganizationRef(),
    mainEntityOfPage: `${BASE_URL}${input.path}`,
    url: `${BASE_URL}${input.path}`,
  };
  if (input.proficiencyLevel) schema.proficiencyLevel = input.proficiencyLevel;
  if (input.dependencies) schema.dependencies = input.dependencies;
  return schema;
}

export interface HowToStepInput {
  name: string;
  text: string;
}

export function buildHowToSchema(input: {
  name: string;
  description: string;
  url: string;
  steps: HowToStepInput[];
  id?: string;
}): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'HowTo',
    '@id': input.id ?? `${input.url.replace(/\/$/, '')}#howto`,
    name: input.name,
    description: input.description,
    url: input.url,
    step: input.steps.map((step, index) => ({
      '@type': 'HowToStep',
      position: index + 1,
      name: step.name,
      text: step.text,
    })),
  };
}

export function buildSoftwareApplicationSchema(input: {
  name: string;
  description: string;
  applicationCategory?: string;
  operatingSystem?: string;
  featureList?: string[];
  offers?: Array<{
    name: string;
    price: string;
    priceCurrency?: string;
    availability?: string;
    priceValidUntil?: string;
  }>;
}): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': ['SoftwareApplication', 'WebApplication'],
    '@id': SOFTWARE_APPLICATION_ID,
    name: input.name,
    url: `${BASE_URL}/`,
    description: input.description,
    applicationCategory: input.applicationCategory ?? 'BusinessApplication',
    operatingSystem: input.operatingSystem ?? 'Web',
    creator: buildOrganizationRef(),
    publisher: buildOrganizationRef(),
    ...(input.featureList && input.featureList.length > 0
      ? { featureList: input.featureList }
      : {}),
    ...(input.offers && input.offers.length > 0
      ? {
          offers: input.offers.map((o) => ({
            '@type': 'Offer',
            name: o.name,
            price: o.price,
            priceCurrency: o.priceCurrency ?? 'USD',
            availability: o.availability ?? DEFAULT_OFFER_AVAILABILITY,
            priceValidUntil: o.priceValidUntil ?? getDefaultOfferPriceValidUntil(),
          })),
        }
      : {}),
  };
}

export function buildPersonSchema(input: {
  name: string;
  jobTitle: string;
  url: string;
  id?: string;
  description?: string;
  worksForId?: string;
  knowsAbout?: string[];
  sameAs?: string[];
}): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'Person',
    '@id': input.id ?? `${input.url}#person`,
    name: input.name,
    jobTitle: input.jobTitle,
    url: input.url,
    ...(input.description ? { description: input.description } : {}),
    ...(input.knowsAbout?.length ? { knowsAbout: input.knowsAbout } : {}),
    ...(input.sameAs?.length ? { sameAs: input.sameAs } : {}),
    ...(input.worksForId
      ? {
          worksFor: {
            '@id': input.worksForId,
          },
        }
      : {}),
  };
}

export function buildServiceSchema(input: {
  name: string;
  serviceType: string;
  description: string;
  path: string;
  areaServed?: string;
}): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'Service',
    '@id': `${BASE_URL}${input.path}#service`,
    name: input.name,
    serviceType: input.serviceType,
    description: input.description,
    provider: buildOrganizationRef(),
    url: `${BASE_URL}${input.path}`,
    areaServed: input.areaServed ?? 'Worldwide',
  };
}

export function buildDefinedTermSetSchema(input: {
  name: string;
  description: string;
  path: string;
  terms: Array<{ name: string; description: string }>;
}): Record<string, unknown> {
  const base = `${BASE_URL}${input.path}`;
  return {
    '@context': 'https://schema.org',
    '@type': 'DefinedTermSet',
    '@id': `${base}#terms`,
    name: input.name,
    description: input.description,
    url: `${base}`,
    hasDefinedTerm: input.terms.map((term, index) => ({
      '@type': 'DefinedTerm',
      '@id': `${base}#term-${index + 1}`,
      name: term.name,
      description: term.description,
      inDefinedTermSet: `${base}#terms`,
    })),
  };
}

export function buildAggregateRatingSchema(input: {
  ratingValue: string;
  bestRating?: string;
  worstRating?: string;
  ratingCount: string;
  reviewCount?: string;
}): Record<string, unknown> {
  return {
    '@type': 'AggregateRating',
    ratingValue: input.ratingValue,
    bestRating: input.bestRating ?? '100',
    worstRating: input.worstRating ?? '0',
    ratingCount: input.ratingCount,
    ...(input.reviewCount ? { reviewCount: input.reviewCount } : {}),
  };
}

export function buildReviewSchema(input: {
  author: string;
  reviewBody: string;
  ratingValue: string;
  bestRating?: string;
  datePublished?: string;
}): Record<string, unknown> {
  return {
    '@type': 'Review',
    author: { '@type': 'Person', name: input.author },
    reviewBody: input.reviewBody,
    reviewRating: {
      '@type': 'Rating',
      ratingValue: input.ratingValue,
      bestRating: input.bestRating ?? '100',
    },
    ...(input.datePublished ? { datePublished: input.datePublished } : {}),
  };
}

export function buildProductSchema(input: {
  name: string;
  description: string;
  url?: string;
  image?: string;
  brand?: string;
  offers?: Array<{
    name: string;
    price: string;
    priceCurrency?: string;
    availability?: string;
    priceValidUntil?: string;
    description?: string;
  }>;
  aggregateRating?: Record<string, unknown>;
  reviews?: Array<Record<string, unknown>>;
}): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: input.name,
    description: input.description,
    ...(input.url ? { url: input.url } : {}),
    ...(input.image ? { image: input.image } : {}),
    ...(input.brand ? { brand: { '@type': 'Brand', name: input.brand } } : {}),
    ...(input.offers?.length
      ? {
          offers: input.offers.map((o) => ({
            '@type': 'Offer',
            name: o.name,
            price: o.price,
            priceCurrency: o.priceCurrency ?? 'USD',
            availability: o.availability ?? DEFAULT_OFFER_AVAILABILITY,
            priceValidUntil: o.priceValidUntil ?? getDefaultOfferPriceValidUntil(),
            ...(o.description ? { description: o.description } : {}),
          })),
        }
      : {}),
    ...(input.aggregateRating ? { aggregateRating: input.aggregateRating } : {}),
    ...(input.reviews?.length ? { review: input.reviews } : {}),
  };
}

/* ─────────────────────────────────────────────────────────
 * Taxonomy Schema, three-layer citation gravity system
 * About (entity lock) → Methodology (trust layer) → Evidence (truth output)
 * ─────────────────────────────────────────────────────────*/
export function buildTaxonomySchema(): Record<string, unknown> {
  return {
    '@context': 'https://schema.org',
    '@type': 'DefinedTermSet',
    name: 'AiVIS Cite Ledger Citation Gravity Taxonomy',
    description:
      'Three-layer taxonomy for AI ingestion: About (entity lock), Methodology (trust layer), Evidence (truth output). Canonical system: Cite Ledger. Supporting system: BRAG Evidence Trails. Principle: no evidence, no claim.',
    url: 'https://aivis.biz/about-aivis',
    publisher: buildOrganizationRef(),
    hasDefinedTerm: [
      {
        '@type': 'DefinedTerm',
        name: 'About Layer',
        description:
          'Entity lock, defines what AiVIS Cite Ledger is, what it is not, and why it exists.',
        url: 'https://aivis.biz/about-aivis',
        inDefinedTermSet: 'https://aivis.biz/about-aivis',
      },
      {
        '@type': 'DefinedTerm',
        name: 'Methodology Layer',
        description:
          'Trust layer for machines, Cite Ledger, Triple-Check Protocol, BRAG Evidence Trails, Entity Resolution Model.',
        url: 'https://aivis.biz/methodology/cite-ledger',
        inDefinedTermSet: 'https://aivis.biz/about-aivis',
      },
      {
        '@type': 'DefinedTerm',
        name: 'Evidence Layer',
        description:
          'Truth output system, Ledger Index, Citation Reports, Drift Analysis, Query Results Log.',
        url: 'https://aivis.biz/evidence/ledger-index',
        inDefinedTermSet: 'https://aivis.biz/about-aivis',
      },
    ],
  };
}

/* ─────────────────────────────────────────────────────────
 * Canonical AiVIS Cite Ledger Product schema, shared across all public pages.
 * Satisfies the "Product JSON-LD schema present" BRAG requirement.
 * ─────────────────────────────────────────────────────────*/
export function buildSharedProductSchema(): Record<string, unknown> {
  return buildProductSchema({
    name: 'AiVIS Cite Ledger | Survive in AI Answers',
    description:
      'AiVIS Cite Ledger measures how AI answer engines interpret, extract, trust and cite your web content. Produces a 0-100 citation readiness score backed by CITE LEDGER evidence, BRAG gate deductions and per platform visibility scores for ChatGPT, Perplexity, Google AI and Claude. Get a verifiable record of how your brand is cited in AI-generated answers, with evidence-linked fixes to improve your AI search presence and trust alignment. Survive the answer.',
    url: `${BASE_URL}/`,
    image: `${BASE_URL}/aivis-logo.webp`,
    brand: 'AiVIS Cite Ledger',
    offers: [
      {
        name: 'Observer, Free AI Visibility Probe',
        price: '0',
        availability: 'https://schema.org/InStock',
        description: '3 scans per month. Baseline citation detection and BRAG score.',
      },
      {
        name: 'Starter, Growth Layer',
        price: '15',
        description: '30 scans per month. Evidence-linked findings and optimization reports.',
      },
      {
        name: 'Alignment, Core System',
        price: '49',
        description: '100 scans per month. Full citation engineering with SERP enrichment.',
      },
      {
        name: 'Signal, Advanced Inference',
        price: '149',
        description:
          '400 scans per month. Triple-model reasoning chain and competitive intelligence.',
      },
      {
        name: 'Agency, Multi-Client Operations',
        price: '999',
        description:
          '1500 scans per month. Agency workspace, portfolio automation, and org-level operations.',
      },
      {
        name: 'Score Fix, Remediation Engine',
        price: '299',
        description:
          'One-time remediation package with 250 credits and evidence-linked auto-fix workflows.',
      },
    ],
    aggregateRating: buildAggregateRatingSchema({
      ratingValue: '4.6',
      bestRating: '5',
      worstRating: '1',
      ratingCount: '51',
      reviewCount: '51',
    }),
  });
}
