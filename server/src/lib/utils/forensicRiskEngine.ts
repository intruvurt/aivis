import { META_TAG_CHAR_REQUIREMENTS } from '@aivis/shared-types/server';

export interface Risk {
    severity: 'critical' | 'high' | 'medium' | 'low';
    category: string;
    description: string;
    impact: string;
    recommendation: string;
    evidence?: string;
}

export function hasInternationalSignals(technicalData: any, extractedData?: any): boolean {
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

export function generateRecommendations(scores: any, risks: Risk[]) {
    // Simple recommendations: surface the high/critical risk recommendations first
    const recs: Array<{ reason: string; recommendation: string; severity: string }> = [];

    for (const r of risks) {
        recs.push({ reason: r.category, recommendation: r.recommendation, severity: r.severity });
    }

    // Deduplicate by recommendation text while preserving severity ordering
    const seen = new Set<string>();
    const ordered = recs
        .sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : a.severity === 'high' ? -1 : 1))
        .filter((r) => {
            if (seen.has(r.recommendation)) return false;
            seen.add(r.recommendation);
            return true;
        });

    return ordered;
}

export function generateRisks(
    scores: any,
    technicalData: any,
    contentData: any,
    extractedData?: any,
): Risk[] {
    const risks: Risk[] = [];

    // Critical: No HTTPS
    if (!technicalData?.https?.enforced) {
        risks.push({
            severity: 'critical',
            category: 'Security & Trust',
            description: 'Website not using HTTPS encryption',
            impact: 'AI systems and search engines deprioritize non-HTTPS sites. Users see security warnings. Massive trust and ranking penalty.',
            recommendation: "Install SSL certificate immediately and enforce HTTPS redirects.",
            evidence: 'HTTP protocol detected without secure connection',
        });
    }

    // Critical: No structured data
    if (!technicalData?.schema?.present || technicalData?.schema?.types?.length === 0) {
        risks.push({
            severity: 'critical',
            category: 'AI Visibility',
            description: 'No structured data (Schema.org markup) found',
            impact: 'AI systems cannot understand your content context, entities, or relationships. Severely limits AI visibility, citation eligibility, and rich results.',
            recommendation: "Implement JSON-LD structured data for Organization, WebSite, Article, Product, or relevant schema types.",
            evidence: 'No JSON-LD or microdata detected in page source',
        });
    }

    // Thin content
    if (contentData?.thinContent || (contentData?.wordCount && contentData.wordCount < 300)) {
        risks.push({
            severity: 'critical',
            category: 'Content Quality',
            description: `Thin content detected (${contentData?.wordCount || 0} words)`,
            impact: 'AI systems require substantial content to understand topic depth and authority. Thin pages are filtered from AI-generated answers and search results.',
            recommendation: 'Expand content to minimum 800-1200 words with comprehensive coverage of the topic.',
            evidence: `Word count: ${contentData?.wordCount || 0} (below 300-word threshold)`,
        });
    }

    // High priority: canonical
    if (!technicalData?.canonical?.present) {
        risks.push({
            severity: 'high',
            category: 'Technical SEO',
            description: 'No canonical tag present',
            impact: 'Search engines and AI systems may index wrong URL variations, diluting your ranking signals and causing duplicate content issues.',
            recommendation: 'Add self-referencing canonical tag to every page.',
            evidence: 'Canonical link element missing from <head>',
        });
    } else if (!technicalData?.canonical?.correct) {
        risks.push({
            severity: 'high',
            category: 'Technical SEO',
            description: 'Canonical tag points to different URL',
            impact: "Tells search engines this page is a duplicate. You're voluntarily giving ranking power to another URL.",
            recommendation: 'Update canonical tag to self-reference this page, or confirm if this is intentional duplicate content.',
            evidence: 'Canonical URL does not match current page URL',
        });
    }

    // Meta tags length checks
    const title = typeof extractedData?.title === 'string' ? extractedData.title.trim() : '';
    const metaTags = extractedData?.metaTags && typeof extractedData.metaTags === 'object' ? extractedData.metaTags : {};
    const description = typeof metaTags.description === 'string' ? metaTags.description.trim() : '';
    const titleLength = title.length;
    const descriptionLength = description.length;
    const { min: titleMin, max: titleMax } = META_TAG_CHAR_REQUIREMENTS.title;
    const { min: descriptionMin, max: descriptionMax } = META_TAG_CHAR_REQUIREMENTS.description;

    if ((title && (titleLength < titleMin || titleLength > titleMax)) || (description && (descriptionLength < descriptionMin || descriptionLength > descriptionMax))) {
        risks.push({
            severity: 'medium',
            category: 'Meta Tags',
            description: 'Title tag or meta description is outside the published character window',
            impact: 'Out-of-range metadata reduces snippet consistency and makes the audit rubric less deterministic.',
            recommendation: `Keep the title between ${titleMin}-${titleMax} chars and the meta description between ${descriptionMin}-${descriptionMax} chars.`,
            evidence: `Title: ${titleLength || 0} chars; description: ${descriptionLength || 0} chars`,
        });
    }

    // Performance / compression
    if (!technicalData?.compression?.enabled) {
        risks.push({
            severity: 'medium',
            category: 'Performance',
            description: 'No content compression enabled',
            impact: 'Larger page sizes slow down AI crawlers and user experience.',
            recommendation: 'Enable GZIP or Brotli compression on your web server.',
            evidence: 'No Content-Encoding header detected in HTTP response',
        });
    }

    // Low priority signals
    if (!contentData?.entitySignals || contentData.entitySignals.length === 0) {
        risks.push({
            severity: 'low',
            category: 'Semantic Clarity',
            description: 'Weak entity signals detected',
            impact: "AI systems identify entities to understand content. Weak signals reduce AI's confidence in citing your content.",
            recommendation: 'Strengthen entity references: add clear organization info, author names, product identifiers.',
            evidence: 'No strong entity identifiers found in structured data or content',
        });
    }

    // Order by severity
    const severityOrder: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
    risks.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity]);

    return risks;
}

export default {
    hasInternationalSignals,
    generateRisks,
    generateRecommendations,
};
