/**
 * Ecommerce Audit Service
 *
 * Orchestrates product schema validation and ecommerce-specific findings
 *
 * STATUS: BETA / EXPERIMENTAL
 * - Feature flag: ECOMMERCE_SCHEMA_VALIDATION
 * - Target GA: Q3 2026
 * - Feedback: Enabled for Starter tier and above during beta
 */

import { productSchemaValidator } from './productSchemaValidator.js';
import { isFeatureEnabled, hasFeatureAccess } from '../config/featureFlags.js';
import type { AuditFinding } from '../../../shared/types/audit.js';

export interface EcommerceAuditResult {
  isEcommerce: boolean;
  productCount: number;
  dimensionScore: number;
  findings: AuditFinding[];
  scoreFactors: Array<{
    factor: string;
    weight: number;
    contribution: number;
    status: 'present' | 'partial' | 'missing';
  }>;
}

export class EcommerceAuditService {
  /**
   * Audit page for ecommerce/product schema quality
   * Returns contribution to overall CITE LEDGER score
   *
   * BETA: Feature flagged. Returns neutral result if not enabled.
   */
  async auditEcommerce(
    structuredData: Record<string, any>[],
    htmlContent: string,
    pageUrl: string,
    traceId: string,
    userTier?: string
  ): Promise<EcommerceAuditResult> {
    // Check feature flag
    const featureEnabled = isFeatureEnabled('ECOMMERCE_SCHEMA_VALIDATION');
    const hasAccess =
      !userTier || hasFeatureAccess('ECOMMERCE_SCHEMA_VALIDATION', userTier);

    if (!featureEnabled || !hasAccess) {
      // Return neutral result if feature not enabled or user lacks access
      return {
        isEcommerce: false,
        productCount: 0,
        dimensionScore: 0,
        findings: [
          {
            id: 'BETA-FEATURE-001',
            category: 'System',
            title: 'Product Schema audit (beta) not available in your plan',
            description:
              'The Product Schema & Ecommerce dimension is currently in beta and available to Starter tier and above.',
            severity: 'info',
            evidenceIds: [],
          },
        ],
        scoreFactors: [],
      };
    }

    // Run product schema validator
    const productResult = productSchemaValidator.detectAndValidateProducts(
      structuredData,
      htmlContent,
      pageUrl
    );

    // If not ecommerce, return neutral result
    if (!productResult.isEcommerce) {
      return {
        isEcommerce: false,
        productCount: 0,
        dimensionScore: 100,
        findings: [],
        scoreFactors: [],
      };
    }

    // Build score factors for per-factor lineage
    const scoreFactors: EcommerceAuditResult['scoreFactors'] = [
      {
        factor: 'product_schema_presence',
        weight: 0.3,
        contribution: productResult.score * 0.3,
        status: productResult.score > 70 ? 'present' : 'partial',
      },
      {
        factor: 'pricing_availability_completeness',
        weight: 0.25,
        contribution:
          this.assessPricingCompleteness(productResult.findings) * 0.25,
        status: 'present',
      },
      {
        factor: 'review_rating_signals',
        weight: 0.2,
        contribution: this.assessReviewSignals(productResult.findings) * 0.2,
        status: 'present',
      },
      {
        factor: 'product_identifier_consistency',
        weight: 0.15,
        contribution:
          this.assessIdentifierConsistency(productResult.findings) * 0.15,
        status: 'present',
      },
      {
        factor: 'catalog_structure_coherence',
        weight: 0.1,
        contribution: this.assessCatalogStructure(productResult.findings) * 0.1,
        status: 'partial',
      },
    ];

    return {
      isEcommerce: true,
      productCount: productResult.productCount,
      dimensionScore: productResult.score,
      findings: productResult.findings,
      scoreFactors,
    };
  }

  /**
   * Generate prioritized remediation plan for ecommerce issues
   */
  generateFixPlan(findings: AuditFinding[]): Array<{
    priority: 'critical' | 'high' | 'medium' | 'low';
    issues: AuditFinding[];
    estimatedImpact: number;
    implementationSteps: string[];
  }> {
    const critical = findings.filter((f) => f.severity === 'critical');
    const high = findings.filter((f) => f.severity === 'high');
    const medium = findings.filter((f) => f.severity === 'medium');
    const low = findings.filter(
      (f) => f.severity === 'low' || !f.severity
    );

    const plan: Array<{
      priority: 'critical' | 'high' | 'medium' | 'low';
      issues: AuditFinding[];
      estimatedImpact: number;
      implementationSteps: string[];
    }> = [];

    if (critical.length > 0) {
      plan.push({
        priority: 'critical',
        issues: critical,
        estimatedImpact: 0.35,
        implementationSteps: [
          'Audit all product pages for missing schema elements',
          'Add Schema.org/Product @type with name, url, image to every product',
          'Implement offers with price, priceCurrency, and availability',
          'Test schema validation using Google Rich Results Test',
          'Deploy to production and monitor search appearance',
        ],
      });
    }

    if (high.length > 0) {
      plan.push({
        priority: 'high',
        issues: high,
        estimatedImpact: 0.25,
        implementationSteps: [
          'Review offers structure for missing price or availability',
          'Ensure all prices use consistent currency codes',
          'Update availability values to use Schema.org ItemAvailability enum',
          'Validate in structured data testing tools',
          'Roll out updates across catalog',
        ],
      });
    }

    if (medium.length > 0) {
      plan.push({
        priority: 'medium',
        issues: medium,
        estimatedImpact: 0.2,
        implementationSteps: [
          'Add product images to schema if missing',
          'Implement aggregateRating and review objects',
          'Add SKU/GTIN identifiers for product tracking',
          'Test with schema validators',
          'Monitor AI shopping query appearance',
        ],
      });
    }

    if (low.length > 0) {
      plan.push({
        priority: 'low',
        issues: low,
        estimatedImpact: 0.1,
        implementationSteps: [
          'Expand product descriptions to 100+ characters',
          'Add breadcrumb schema for catalog hierarchy',
          'Implement product variant schema if applicable',
          'Link individual reviews to products',
          'Monitor for impact on AI visibility',
        ],
      });
    }

    return plan;
  }

  /**
   * Assess pricing and availability completeness
   */
  private assessPricingCompleteness(findings: AuditFinding[]): number {
    const pricingIssues = findings.filter(
      (f) => f.id?.includes('STRUCT-002') || f.id?.includes('STRUCT-003')
    );
    return Math.max(0, 1 - pricingIssues.length * 0.25);
  }

  /**
   * Assess review and rating signal quality
   */
  private assessReviewSignals(findings: AuditFinding[]): number {
    const ratingIssues = findings.filter(
      (f) => f.id?.includes('SEM-002') || f.id?.includes('SEM-003')
    );
    return Math.max(0, 1 - ratingIssues.length * 0.2);
  }

  /**
   * Assess product identifier consistency
   */
  private assessIdentifierConsistency(findings: AuditFinding[]): number {
    const idIssues = findings.filter((f) => f.id?.includes('SEM-001'));
    return idIssues.length === 0 ? 1 : 0.6;
  }

  /**
   * Assess catalog structure and hierarchy
   */
  private assessCatalogStructure(findings: AuditFinding[]): number {
    // This would check for breadcrumb schema, category hierarchy, etc.
    // For now, return baseline
    return 0.7;
  }
}

export const ecommerceAuditService = new EcommerceAuditService();
