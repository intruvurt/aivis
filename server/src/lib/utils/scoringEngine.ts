// Comprehensive Evidence-Based Scoring Engine for SEO and AI Visibility
import type { Evidence } from '@aivis/shared-types/evidence';
import { META_TAG_CHAR_REQUIREMENTS } from '@aivis/shared-types/server';

export interface ScoreComponents {
  contentDepth: number;
  schema: number;
  aiReadability: number;
  technicalSEO: number;
  metaTags: number;
  headingStructure: number;
  securityTrust: number;
}

export interface ComputedScores {
  overall: number;
  components: ScoreComponents;
}

export interface Risk {
  severity: 'critical' | 'high' | 'medium' | 'low';
  category: string;
  description: string;
  impact: string;
  recommendation: string;
  evidence?: string;
}

/**
 * Comprehensive scoring function analyzing real forensic evidence
 * Evaluates SEO technical foundation, content quality, UX, and AI search optimization
 */
import { scoreEvidence } from '../../services/scoringEngine.js';

/**
 * Compatibility computeScores adapter — delegates to canonical `scoreEvidence`.
 *
 * This file used to contain standalone scoring formulas. To eliminate
 * competing scoring authorities we delegate to the canonical scorer and map
 * its categories into the lightweight `ComputedScores` shape expected by
 * callers in the `lib` space. This preserves APIs while centralizing
 * the scoring brain in `server/src/services/scoringEngine.ts`.
 */
export function computeScores(
  evidence: Evidence[],
  _discoveryData: any,
  _technicalData: any,
  _contentData: any,
  _extractedData?: any
): ComputedScores {
  const canonical = scoreEvidence(evidence as any);

  const findCategory = (key: string) => {
    const cat = (canonical.categories || []).find((c: any) => c.category === key);
    return cat ? (cat.score_0_100 ?? 0) : 0;
  };

  const components: ScoreComponents = {
    contentDepth: findCategory('content_depth'),
    schema: findCategory('schema_structured_data'),
    aiReadability: findCategory('citation_signal_quality'),
    technicalSEO: findCategory('crawlability_bot_access'),
    metaTags: findCategory('meta_tags_open_graph'),
    headingStructure: findCategory('entity_heading_signals'),
    securityTrust: findCategory('security_trust_signals'),
  };

  return {
    overall: canonical.overall_score ?? 0,
    components,
  };
}

// Legacy granular calculators removed — computeScores now delegates to canonical scorer.
// The risk generation below remains in this file; it is explanatory/remediation text only.

function hasInternationalSignals(technicalData: any, extractedData?: any): boolean {
  const alternateLinks = Array.isArray(extractedData?.links?.alternate)
    ? extractedData.links.alternate
    : [];
  const hasAlternateLocales = alternateLinks.some(
    (link: any) => typeof link?.hreflang === 'string' && link.hreflang.trim().length > 0,
  );

  const ogLocaleAlternate = typeof extractedData?.metaTags?.['og:locale:alternate'] === 'string'
    ? extractedData.metaTags['og:locale:alternate'].trim()
    : '';

  return hasAlternateLocales || ogLocaleAlternate.length > 0 || (technicalData?.hreflang?.count ?? 0) > 1;
}

/**
 * Determine visibility status based on overall score
 */
export function determineVisibilityStatus(score: number): 'visible' | 'risky' | 'invisible' {
  if (score >= 75) return 'visible';
  if (score >= 45) return 'risky';
  return 'invisible';
}

/**
 * Generate comprehensive risks from real evidence
 * Identifies specific, actionable issues with SEO and AI visibility impact
 */
export function generateRisks(
  scores: ComputedScores,
  technicalData: any,
  contentData: any,
  extractedData?: any
): Risk[] {
  const risks: Risk[] = [];

  // === CRITICAL RISKS ===

  // No HTTPS
  if (!technicalData?.https?.enforced) {
    risks.push({
      severity: 'critical',
      category: 'Security & Trust',
      description: 'Website not using HTTPS encryption',
      impact: 'AI systems and search engines deprioritize non-HTTPS sites. Users see security warnings. Massive trust and ranking penalty.',
      recommendation: 'Install SSL certificate immediately and enforce HTTPS redirects. Use Let\'s Encrypt for free SSL.',
      evidence: 'HTTP protocol detected without secure connection'
    });
  }

  // No structured data
  if (!technicalData?.schema?.present || technicalData?.schema?.types?.length === 0) {
    risks.push({
      severity: 'critical',
      category: 'AI Visibility',
      description: 'No structured data (Schema.org markup) found',
      impact: 'AI systems cannot understand your content context, entities, or relationships. Severely limits AI visibility, citation eligibility, and rich results.',
      recommendation: 'Implement JSON-LD structured data for Organization, WebSite, Article, Product, or relevant schema types. Use Google\'s Structured Data Testing Tool to validate.',
      evidence: 'No JSON-LD or microdata detected in page source'
    });
  }

  // Thin content
  if (contentData?.thinContent || (contentData?.wordCount && contentData.wordCount < 300)) {
    risks.push({
      severity: 'critical',
      category: 'Content Quality',
      description: `Thin content detected (${contentData?.wordCount || 0} words)`,
      impact: 'AI systems require substantial content to understand topic depth and authority. Thin pages are filtered from AI-generated answers and search results.',
      recommendation: 'Expand content to minimum 800-1200 words with comprehensive coverage of the topic. Add sections addressing common questions, use cases, and detailed explanations.',
      evidence: `Word count: ${contentData?.wordCount || 0} (below 300-word threshold)`
    });
  }

  // === HIGH PRIORITY RISKS ===

  // Missing or incorrect canonical
  if (!technicalData?.canonical?.present) {
    risks.push({
      severity: 'high',
      category: 'Technical SEO',
      description: 'No canonical tag present',
      impact: 'Search engines and AI systems may index wrong URL variations, diluting your ranking signals and causing duplicate content issues.',
      recommendation: 'Add self-referencing canonical tag: <link rel="canonical" href="https://yourdomain.com/page" /> to every page.',
      evidence: 'Canonical link element missing from <head>'
    });
  } else if (!technicalData?.canonical?.correct) {
    risks.push({
      severity: 'high',
      category: 'Technical SEO',
      description: 'Canonical tag points to different URL',
      impact: 'Tells search engines this page is a duplicate. You\'re voluntarily giving ranking power to another URL.',
      recommendation: 'Update canonical tag to self-reference this page, or confirm if this is intentional duplicate content.',
      evidence: 'Canonical URL does not match current page URL'
    });
  }

  // No H1 or multiple H1s
  const h1Count = contentData?.headingStructure?.h1Count ?? 0;
  if (h1Count === 0) {
    risks.push({
      severity: 'high',
      category: 'Content Structure',
      description: 'Missing H1 heading tag',
      impact: 'AI systems use H1 to identify primary page topic. Missing H1 makes it difficult for AI to understand page purpose and categorization.',
      recommendation: 'Add a single, descriptive H1 tag that clearly states the page\'s main topic. Place it near the top of the content.',
      evidence: 'No <h1> tags found in page structure'
    });
  } else if (h1Count > 1) {
    risks.push({
      severity: 'high',
      category: 'Content Structure',
      description: `Multiple H1 tags found (${h1Count})`,
      impact: 'Multiple H1 tags confuse AI about primary page topic. Dilutes topical clarity and keyword focus.',
      recommendation: 'Consolidate to single H1 tag representing main topic. Convert other H1s to H2 or H3 based on content hierarchy.',
      evidence: `${h1Count} H1 tags detected - should have exactly one`
    });
  }

  // === MEDIUM PRIORITY RISKS ===

  // No Open Graph tags
  if (!technicalData?.openGraph?.present || technicalData?.openGraph?.tags?.length === 0) {
    risks.push({
      severity: 'medium',
      category: 'Social & AI Signals',
      description: 'Missing Open Graph meta tags',
      impact: 'Social platforms and AI systems use OG tags for content understanding and previews. Missing tags result in poor social sharing and reduced AI comprehension.',
      recommendation: 'Add Open Graph tags: og:title, og:description, og:image, og:type, og:url. These help AI systems understand your content context.',
      evidence: 'No og: meta tags found in page head'
    });
  }

  const title = typeof extractedData?.title === 'string' ? extractedData.title.trim() : '';
  const metaTags = extractedData?.metaTags && typeof extractedData.metaTags === 'object'
    ? extractedData.metaTags
    : {};
  const description = typeof metaTags.description === 'string' ? metaTags.description.trim() : '';
  const titleLength = title.length;
  const descriptionLength = description.length;
  const { min: titleMin, max: titleMax } = META_TAG_CHAR_REQUIREMENTS.title;
  const { min: descriptionMin, max: descriptionMax } = META_TAG_CHAR_REQUIREMENTS.description;
  const titleOutOfRange = title && (titleLength < titleMin || titleLength > titleMax);
  const descriptionOutOfRange = description && (descriptionLength < descriptionMin || descriptionLength > descriptionMax);

  if (titleOutOfRange || descriptionOutOfRange) {
    risks.push({
      severity: 'medium',
      category: 'Meta Tags',
      description: 'Title tag or meta description is outside the published character window',
      impact: 'Character windows keep the homepage summary concise enough for answer engines while still carrying the evidence-led claim. Out-of-range metadata reduces snippet consistency and makes the audit rubric less deterministic.',
      recommendation: `Keep the title between ${titleMin}-${titleMax} chars and the meta description between ${descriptionMin}-${descriptionMax} chars.`,
      evidence: `Title: ${titleLength || 0} chars (target ${titleMin}-${titleMax}); description: ${descriptionLength || 0} chars (target ${descriptionMin}-${descriptionMax})`,
    });
  }

  // Poor heading structure
  const totalHeadings = contentData?.headingStructure?.totalHeadings ?? 0;
  if (totalHeadings < 3 && (contentData?.wordCount ?? 0) > 300) {
    risks.push({
      severity: 'medium',
      category: 'Content Organization',
      description: 'Insufficient heading structure',
      impact: 'AI systems use heading hierarchy to understand content sections and importance. Poor structure reduces AI\'s ability to extract and cite your content.',
      recommendation: 'Add H2 and H3 headings to organize content into clear sections. Use headings to break up content every 200-400 words.',
      evidence: `Only ${totalHeadings} heading tags found (recommend 5+ for content pages)`
    });
  }

  // No compression
  if (!technicalData?.compression?.enabled) {
    risks.push({
      severity: 'medium',
      category: 'Performance',
      description: 'No content compression enabled',
      impact: 'Larger page sizes slow down AI crawlers and user experience. May result in incomplete indexing by resource-constrained AI systems.',
      recommendation: 'Enable GZIP or Brotli compression on your web server. This typically reduces HTML size by 70-80%.',
      evidence: 'No Content-Encoding header detected in HTTP response'
    });
  }

  // No viewport meta tag (not mobile-friendly)
  if (!technicalData?.viewport?.present) {
    risks.push({
      severity: 'medium',
      category: 'Mobile Optimization',
      description: 'Missing viewport meta tag',
      impact: 'Page not optimized for mobile devices. AI systems prioritize mobile-friendly content. Poor mobile UX reduces rankings and AI citation likelihood.',
      recommendation: 'Add viewport meta tag: <meta name="viewport" content="width=device-width, initial-scale=1">',
      evidence: 'No viewport meta tag found in <head>'
    });
  }

  // === LOW PRIORITY RISKS ===

  // Redirect chains
  if (technicalData?.redirects?.hasRedirects && technicalData?.redirects?.count > 0) {
    risks.push({
      severity: 'low',
      category: 'Performance',
      description: `${technicalData.redirects.count} redirect(s) in chain`,
      impact: 'Each redirect adds latency and consumes crawler budget. May cause AI systems to stop crawling before reaching final content.',
      recommendation: 'Update links to point directly to final URL. Remove unnecessary redirects from your server configuration.',
      evidence: `${technicalData.redirects.count} HTTP redirects detected before final page load`
    });
  }

  // No caching headers
  if (!technicalData?.caching?.configured) {
    risks.push({
      severity: 'low',
      category: 'Performance',
      description: 'No cache control headers configured',
      impact: 'Browsers and AI systems must re-fetch resources on every visit, slowing performance and wasting bandwidth.',
      recommendation: 'Configure Cache-Control headers with appropriate max-age values for static assets (images, CSS, JS).',
      evidence: 'No Cache-Control header found in HTTP response'
    });
  }

  // Missing entity signals
  if (!contentData?.entitySignals || contentData.entitySignals.length === 0) {
    risks.push({
      severity: 'low',
      category: 'Semantic Clarity',
      description: 'Weak entity signals detected',
      impact: 'AI systems identify entities (people, organizations, products) to understand content. Weak signals reduce AI\'s confidence in citing your content.',
      recommendation: 'Strengthen entity references: add clear organization info, author names, product identifiers. Implement Organization or Person schema markup.',
      evidence: 'No strong entity identifiers found in structured data or content'
    });
  }

  // No contact information
  if (!contentData?.hasContact) {
    risks.push({
      severity: 'low',
      category: 'Trust Signals',
      description: 'No contact information found',
      impact: 'Contact details build trust with AI systems evaluating site authority. Missing info may reduce trust scores.',
      recommendation: 'Add contact page or footer with email, phone, address. Include ContactPoint schema markup.',
      evidence: 'No contact-related content detected on page'
    });
  }

  // Sort by severity
  const severityOrder = { critical: 0, high: 1, medium: 2, low: 3 };
  risks.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

  return risks;
}
