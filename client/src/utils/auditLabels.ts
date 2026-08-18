/**
 * Utility functions for handling audit labels that come from backend data
 * rather than hardcoded strings in UI components
 */

/**
 * Map audit type identifiers to their human-readable labels
 * This ensures UI labels are driven by backend data, not hardcoded strings
 */
export const getAuditLabel = (auditType: string): string => {
    const labelMap: Record<string, string> = {
        // Add mappings based on actual backend audit types
        'signal': 'AI Signal Audit',
        'citation': 'Citation Readiness Audit',
        'visibility': 'AI Visibility Audit',
        'compliance': 'Compliance Audit',
        'security': 'Security Audit',
        'performance': 'Performance Audit',
        'schema': 'Schema Markup Audit',
        'seo': 'SEO Audit',
        'accessibility': 'Accessibility Audit',
        'technical': 'Technical Audit',
        'brand': 'Brand Authority Audit',
        'competitor': 'Competitor Benchmark Audit',
        'risk': 'Risk Assessment Audit',
        'trust': 'Trust Signals Audit',
        'retrieval': 'Retrieval Performance Audit',
        'interpretability': 'Interpretability Audit',
        'fact': 'Fact Verification Audit',
        'relationship': 'Relationship Mapping Audit',
        'structural': 'Structural Clarity Audit',
        'freshness': 'Freshness Integrity Audit',
        'entity': 'Entity Clarity Audit',
        'technical_integrity': 'Technical Integrity Audit',
        'accessibility_surface': 'Accessibility Surface Audit',
        'security_exposure': 'Security Exposure Audit',
        'evidence_availability': 'Evidence Availability Audit',
        'extractability': 'Extractability Audit',
        'source': 'Source Reliability Audit'
    };

    return labelMap[auditType] || auditType;
};

/**
 * Get a standardized label for audit types that may vary in naming
 * This helps maintain consistency when backend data varies slightly
 */
export const getStandardizedAuditLabel = (rawLabel: string): string => {
    if (!rawLabel) return '';

    // Normalize common variations
    const normalized = rawLabel.toLowerCase();

    const standardLabels: Record<string, string> = {
        'ai signal audit': 'AI Signal Audit',
        'ai visibility audit': 'AI Visibility Audit',
        'citation readiness audit': 'Citation Readiness Audit',
        'schema markup audit': 'Schema Markup Audit',
        'seo audit': 'SEO Audit',
        'security audit': 'Security Audit',
        'performance audit': 'Performance Audit',
        'accessibility audit': 'Accessibility Audit',
        'technical audit': 'Technical Audit',
        'brand authority audit': 'Brand Authority Audit',
        'competitor benchmark audit': 'Competitor Benchmark Audit',
        'risk assessment audit': 'Risk Assessment Audit',
        'trust signals audit': 'Trust Signals Audit',
        'retrieval performance audit': 'Retrieval Performance Audit',
        'interpretability audit': 'Interpretability Audit',
        'fact verification audit': 'Fact Verification Audit',
        'relationship mapping audit': 'Relationship Mapping Audit',
        'structural clarity audit': 'Structural Clarity Audit',
        'freshness integrity audit': 'Freshness Integrity Audit',
        'entity clarity audit': 'Entity Clarity Audit',
        'technical integrity audit': 'Technical Integrity Audit',
        'accessibility surface audit': 'Accessibility Surface Audit',
        'security exposure audit': 'Security Exposure Audit',
        'evidence availability audit': 'Evidence Availability Audit',
        'extractability audit': 'Extractability Audit',
        'source reliability audit': 'Source Reliability Audit'
    };

    return standardLabels[normalized] || rawLabel;
};