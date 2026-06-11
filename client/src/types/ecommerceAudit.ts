/**
 * Ecommerce Audit Types
 * Extends core audit types for product schema and catalog validation
 */

import type { AuditFinding } from '../../../shared/types/audit';

export interface EcommerceDimensionScore {
  dimension: 'Product Schema & Ecommerce';
  score: number;
  grade: 'A' | 'B' | 'C' | 'D';
  isApplicable: boolean;
  productCount: number;
  findings: AuditFinding[];
  scoreBreakdown: {
    schemaPresence: number; // 30%
    pricingAvailability: number; // 25%
    reviewRatings: number; // 20%
    identifiers: number; // 15%
    catalogStructure: number; // 10%
  };
}

export interface ProductSchemaFinding extends AuditFinding {
  category: 'Product Schema Structure' | 'Product Schema Semantics' | 'Catalog Coherence';
  productId?: string;
  productName?: string;
  affectedProducts?: number;
}

export interface EcommerceFixPlan {
  tier: 'critical' | 'high' | 'medium' | 'low';
  findings: ProductSchemaFinding[];
  estimatedImpact: number; // percentage points
  estimatedTimeline: string;
  implementationSteps: string[];
  example?: string;
}

export interface EcommerceBenchmark {
  industry: 'retail' | 'marketplace' | 'saas' | 'media' | 'general';
  avgProductSchemaScore: number;
  avgPricingCompleteness: number;
  avgReviewCoverage: number;
  top10Percentile: number;
  recommendations: string[];
}

export interface ProductCatalogMetrics {
  totalProducts: number;
  productsWithSchema: number;
  productsWithPricing: number;
  productsWithAvailability: number;
  productsWithRating: number;
  productsWithReviews: number;
  productsWithImages: number;
  productsWithSKU: number;
  productsWithVariants: number;
  averageReviewCount: number;
  averageRating: number;
  catalogCompleteness: number;
}
