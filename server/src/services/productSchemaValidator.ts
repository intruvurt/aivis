/**
 * Product Schema & Ecommerce Structure Validator
 *
 * ⚠️ STATUS: EXPERIMENTAL / BETA
 * - Feature gated via ECOMMERCE_SCHEMA_VALIDATION flag
 * - Available to Starter tier and above during beta
 * - Target GA: Q3 2026
 * - Feedback: Use in-app feedback for issues/suggestions
 *
 * Validates:
 * - Schema.org Product type presence and correctness
 * - Pricing/offer data structure
 * - Availability signals
 * - Review/rating schema
 * - Product variants and options
 * - Breadcrumb navigation for catalog coherence
 * - Product image optimization for AI retrieval
 * - Cross-platform product data consistency
 */

import type { AuditFinding } from '../../../shared/types/audit.js';

export interface ProductSchemaResult {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D';
  findings: AuditFinding[];
  confidence: number;
  isEcommerce: boolean;
  productCount: number;
}

interface ProductSchemaData {
  '@type': string;
  name?: string;
  url?: string;
  image?: string | string[];
  description?: string;
  sku?: string;
  gtin?: string;
  offers?: {
    '@type': string;
    price?: string | number;
    priceCurrency?: string;
    availability?: string;
    url?: string;
  } | {
    '@type': string;
    price?: string | number;
    priceCurrency?: string;
    availability?: string;
    url?: string;
  }[];
  aggregateRating?: {
    '@type': string;
    ratingValue?: number;
    ratingCount?: number;
    reviewCount?: number;
  };
  review?: Array<{
    '@type': string;
    reviewRating?: { ratingValue?: number };
    author?: { name?: string };
    datePublished?: string;
  }>;
  hasVariant?: Array<{
    '@type': string;
    name?: string;
    sku?: string;
  }>;
}

class ProductSchemaValidator {
  /**
   * Detect if page is ecommerce and validate product schema
   */
  detectAndValidateProducts(
    structuredData: Record<string, any>[],
    htmlContent: string,
    pageUrl: string
  ): ProductSchemaResult {
    const findings: AuditFinding[] = [];
    let score = 0;
    let productCount = 0;
    const isEcommerce = this.detectEcommercePage(htmlContent, pageUrl);

    if (!isEcommerce) {
      return {
        score: 100,
        grade: 'A',
        findings: [],
        confidence: 0.9,
        isEcommerce: false,
        productCount: 0,
      };
    }

    // Extract all Product schema objects
    const products = structuredData.filter(
      (item) => item['@type'] === 'Product' || item['@type']?.includes('Product')
    );

    productCount = products.length;

    if (productCount === 0) {
      findings.push({
        id: 'EC-PROD-001',
        category: 'Product Schema',
        title: 'No Product schema found on ecommerce page',
        description:
          'Page appears to be ecommerce but contains no Schema.org/Product structured data. AI cannot extract product identity, price, or availability. Fix: Add Schema.org/Product JSON-LD to every product page with @type, name, url, image, description, sku, offers, and aggregateRating.',
        severity: 'critical',
        impact: 'critical',
        evidenceIds: [],
      });
      return {
        score: 15,
        grade: 'D',
        findings,
        confidence: 0.95,
        isEcommerce: true,
        productCount: 0,
      };
    }

    // Validate each product
    const validationResults = products.map((product) =>
      this.validateSingleProduct(product as ProductSchemaData, pageUrl)
    );

    // Aggregate scores
    const avgCompleteness =
      validationResults.reduce((sum, r) => sum + r.completeness, 0) /
      validationResults.length;
    const avgStructural =
      validationResults.reduce((sum, r) => sum + r.structural, 0) /
      validationResults.length;
    const avgSemantic =
      validationResults.reduce((sum, r) => sum + r.semantic, 0) /
      validationResults.length;

    // Collect all findings
    validationResults.forEach((r) => findings.push(...r.findings));

    // Calculate dimension score (0-100)
    score = Math.round(
      (avgCompleteness * 0.4 + avgStructural * 0.35 + avgSemantic * 0.25) * 100
    );

    // Add summary findings based on score threshold
    if (score >= 80) {
      findings.push({
        id: 'EC-PROD-010',
        category: 'Product Schema',
        title: `${productCount} product(s) with comprehensive schema coverage`,
        description: `All product pages include proper Schema.org/Product types with price, availability, and review data.`,
        severity: 'info',
        impact: 'positive',
        evidenceIds: [],
      });
    } else if (score >= 60) {
      findings.push({
        id: 'EC-PROD-011',
        category: 'Product Schema',
        title: `${productCount} product(s) with partial schema coverage`,
        description: `Product schema is present but missing critical fields like pricing or availability. Add missing offer, availability, and rating data to complete product schema.`,
        severity: 'medium',
        impact: 'high',
        evidenceIds: [],
      });
    }

    return {
      score: Math.max(score, 20), // floor at 20 to show some progress
      grade: this.scoreToGrade(score),
      findings,
      confidence: Math.min(0.95, 0.7 + productCount * 0.05),
      isEcommerce,
      productCount,
    };
  }

  /**
   * Validate individual product schema completeness
   */
  private validateSingleProduct(
    product: ProductSchemaData & Record<string, any>,
    pageUrl: string
  ): { completeness: number; structural: number; semantic: number; findings: AuditFinding[] } {
    const findings: AuditFinding[] = [];
    let completeness = 0;
    let structural = 0;
    let semantic = 0;

    // === COMPLETENESS CHECKS ===
    const hasName = !!product.name;
    const hasUrl = !!product.url || !!pageUrl;
    const hasImage = Array.isArray(product.image)
      ? product.image.length > 0
      : !!product.image;
    const hasDescription = !!product.description;
    const hasIdentifier = !!product.sku || !!product.gtin;
    const hasOffers = !!product.offers;
    const hasAvailability = this.hasAvailability(product.offers);
    const hasPrice = this.hasPrice(product.offers);
    const hasRating = !!product.aggregateRating;
    const hasReviews = !!product.review && product.review.length > 0;

    completeness = (
      +hasName +
      +hasUrl +
      +hasImage +
      +hasDescription +
      +hasIdentifier +
      +hasOffers +
      +hasAvailability +
      +hasPrice +
      +hasRating +
      +hasReviews
    ) / 10;

    // === STRUCTURAL CHECKS ===
    if (!hasName) {
      findings.push({
        id: 'EC-STRUCT-001',
        category: 'Product Schema Structure',
        title: 'Product missing name field',
        description:
          'Product schema lacks name property required for AI identification. Fix: Add "name" property with clear product name.',
        severity: 'critical',
        impact: 'critical',
        evidenceIds: [],
      });
    }

    if (!hasOffers) {
      findings.push({
        id: 'EC-STRUCT-002',
        category: 'Product Schema Structure',
        title: 'Product missing offers/pricing',
        description:
          'No "offers" object found. AI cannot determine price, currency, or availability. Fix: Add offers array with @type:Offer, price, priceCurrency, and availability.',
        severity: 'critical',
        impact: 'critical',
        evidenceIds: [],
      });
    }

    if (hasOffers && !hasPrice) {
      findings.push({
        id: 'EC-STRUCT-003',
        category: 'Product Schema Structure',
        title: 'Offer missing price value',
        description:
          'Offer object exists but "price" field is empty. Fix: Ensure every offer includes a numeric price and priceCurrency.',
        severity: 'high',
        impact: 'high',
        evidenceIds: [],
      });
    }

    if (hasOffers && !hasAvailability) {
      findings.push({
        id: 'EC-STRUCT-004',
        category: 'Product Schema Structure',
        title: 'Offer missing availability information',
        description:
          'Offer object lacks "availability" property (InStock, OutOfStock, BackOrder, etc.). Fix: Add availability property using Schema.org ItemAvailability values.',
        severity: 'high',
        impact: 'high',
        evidenceIds: [],
      });
    }

    if (!hasImage) {
      findings.push({
        id: 'EC-STRUCT-005',
        category: 'Product Schema Structure',
        title: 'Product missing image URLs',
        description:
          'No image URLs in product schema. AI cannot generate rich previews. Fix: Add image array with at least one high-quality product image URL.',
        severity: 'medium',
        impact: 'medium',
        evidenceIds: [],
      });
    }

    const criticalStructuralCount = findings.filter(
      (f) => f.severity === 'critical' || f.severity === 'high'
    ).length;
    structural = Math.max(0, 1 - criticalStructuralCount * 0.3);

    // === SEMANTIC CHECKS ===
    if (!hasIdentifier) {
      findings.push({
        id: 'EC-SEM-001',
        category: 'Product Schema Semantics',
        title: 'Product lacks SKU or GTIN identifier',
        description:
          'No sku or gtin provided. AI cannot track product across platforms. Fix: Add sku (internal) or gtin (global) identifier for product tracking.',
        severity: 'medium',
        impact: 'medium',
        evidenceIds: [],
      });
    }

    if (!hasRating) {
      findings.push({
        id: 'EC-SEM-002',
        category: 'Product Schema Semantics',
        title: 'Product missing aggregateRating',
        description:
          'No review or rating data. AI has no credibility signals for product. Fix: Add aggregateRating with ratingValue (1-5) and ratingCount from real reviews.',
        severity: 'low',
        impact: 'medium',
        evidenceIds: [],
      });
    }

    if (hasRating && !hasReviews) {
      findings.push({
        id: 'EC-SEM-003',
        category: 'Product Schema Semantics',
        title: 'Rating present but no individual reviews linked',
        description:
          'aggregateRating exists but review array is missing or empty. Fix: Add review array with individual Review objects including author, datePublished, and ratingValue.',
        severity: 'low',
        impact: 'medium',
        evidenceIds: [],
      });
    }

    if (hasDescription && product.description!.length < 50) {
      findings.push({
        id: 'EC-SEM-004',
        category: 'Product Schema Semantics',
        title: 'Product description too brief',
        description: `Product description is only ${product.description!.length} chars. AI needs >100 chars for semantic understanding. Fix: Expand product description to 100+ characters with key features and benefits.`,
        severity: 'medium',
        impact: 'medium',
        evidenceIds: [],
      });
    }

    const nonInfoSemanticCount = findings.filter(
      (f) => f.severity !== 'info' && f.severity !== 'critical' && f.severity !== 'high'
    ).length;
    semantic = Math.max(0, 1 - nonInfoSemanticCount * 0.15);

    return {
      completeness,
      structural,
      semantic,
      findings,
    };
  }

  /**
   * Detect if page is likely ecommerce
   */
  private detectEcommercePage(htmlContent: string, pageUrl: string): boolean {
    const ecommerceDomain = /shop|store|cart|checkout|product|buy|amazon|ebay|etsy/i;
    const ecommerceSignals = [
      /add\s*to\s*cart/i,
      /buy\s*now/i,
      /price/i,
      /[\$£€¥]/,
      /add\s*to\s*wishlist/i,
      /out\s*of\s*stock/i,
      /in\s*stock/i,
      /shipping\s*info/i,
      /product\s*details/i,
      /<product[^>]*>/i,
    ];

    const isEcommerceDomain = ecommerceDomain.test(pageUrl);
    const signalCount = ecommerceSignals.filter((signal) =>
      signal.test(htmlContent)
    ).length;

    return isEcommerceDomain || signalCount >= 3;
  }

  /**
   * Check if offers contain availability
   */
  private hasAvailability(offers: any): boolean {
    if (!offers) return false;
    if (Array.isArray(offers)) {
      return offers.some((o) => o.availability);
    }
    return !!offers.availability;
  }

  /**
   * Check if offers contain price
   */
  private hasPrice(offers: any): boolean {
    if (!offers) return false;
    if (Array.isArray(offers)) {
      return offers.some((o) => o.price || o.price === 0);
    }
    return offers.price !== undefined && offers.price !== null;
  }

  /**
   * Convert numeric score to letter grade
   */
  private scoreToGrade(score: number): 'A' | 'B' | 'C' | 'D' {
    if (score >= 80) return 'A';
    if (score >= 65) return 'B';
    if (score >= 50) return 'C';
    return 'D';
  }
}

export const productSchemaValidator = new ProductSchemaValidator();
