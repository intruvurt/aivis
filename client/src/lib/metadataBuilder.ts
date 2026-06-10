/**
 * Unified Metadata Builder
 *
 * Single source of truth for all page metadata (title, description, canonical, OG, Twitter, JSON-LD).
 * Prevents duplication and ensures deterministic generation across all pages.
 *
 * Architecture:
 * - Base metadata for all pages
 * - Route-specific overrides
 * - Social media (OG/Twitter) helpers
 * - Canonical URL validation
 */

export const BASE_URL = 'https://aivis.biz';

/**
 * Site-wide meta keywords (110+ on-topic terms for AI visibility / GEO / AEO /
 * citation). Emitted as <meta name="keywords"> on every prerendered page and in
 * the static shell (client/index.html). Keep terms relevant — irrelevant
 * stuffing is the only real downside of the keywords tag.
 */
export const SITE_KEYWORDS = [
    'AiVIS', 'AiVIS Cite Ledger', 'AI visibility', 'AI visibility platform', 'AI visibility audit',
    'AI citation audit', 'AI citation readiness', 'AI citation tracking', 'AI citation monitoring', 'cite ledger',
    'generative engine optimization', 'GEO', 'GEO tool', 'answer engine optimization', 'AEO', 'AEO tool',
    'AI SEO', 'AI SEO tool', 'AI SEO software', 'LLM SEO', 'AI search optimization', 'AI search visibility',
    'generative search optimization', 'generative search rankings', 'AI answer presence', 'answer inclusion',
    'share of voice AI', 'brand visibility in AI', 'AI brand monitoring', 'get cited by AI', 'rank in AI answers',
    'appear in AI search', 'ChatGPT SEO', 'ChatGPT citations', 'optimize for ChatGPT', 'Perplexity SEO',
    'Perplexity citations', 'Claude citations', 'Claude SEO', 'Google AI Overviews', 'Google AI Mode',
    'AI Overviews optimization', 'SGE optimization', 'Gemini citations', 'Bing Copilot', 'Copilot citations',
    'DeepSeek', 'Grok', 'Meta AI', 'Mistral', 'You.com', 'Arc Search', 'AI search engine optimization',
    'GPTBot', 'PerplexityBot', 'ClaudeBot', 'Google-Extended', 'OAI-SearchBot', 'AI crawler access',
    'bot access optimization', 'retrieval augmented generation', 'RAG', 'RAG visibility', 'LLM retrieval',
    'semantic search optimization', 'entity SEO', 'entity optimization', 'entity disambiguation',
    'knowledge graph optimization', 'brand entity', 'schema markup', 'structured data', 'JSON-LD', 'FAQ schema',
    'Organization schema', 'llms.txt', 'robots.txt optimization', 'canonical tags', 'meta tags optimization',
    'Open Graph', 'content depth', 'heading structure', 'AI readability', 'machine readable content',
    'citation-ready content', 'answer blocks', 'structured answers', 'citation frequency', 'citation divergence',
    'query coverage', 'prompt visibility', 'hallucination detection', 'source authority', 'trust signals',
    'E-E-A-T', 'evidence-based SEO', 'BRAG', 'technical SEO', 'on-page SEO', 'off-page SEO',
    'content optimization for AI', 'content marketing AI', 'digital marketing AI', 'SaaS SEO', 'agency SEO',
    'enterprise AI visibility', 'increase AI citations', 'improve AI visibility', 'AI traffic', 'LLM traffic',
    'zero-click search', 'AI search rankings', 'website AI audit', 'AI readiness score', 'competitor AI analysis',
    'AI competitor tracking',
].join(', ');

export interface MetadataBase {
    title: string;
    description: string;
    image?: string;
    canonical: string;
}

export interface SocialMetadata {
    og_title?: string;
    og_description?: string;
    og_image?: string;
    og_url?: string;
    og_type?: 'website' | 'article';

    twitter_card?: 'summary' | 'summary_large_image';
    twitter_title?: string;
    twitter_description?: string;
    twitter_image?: string;
}

export type SemanticTelemetryVector =
    | 'citation_frequency'
    | 'answer_inclusion_probability'
    | 'retrieval_consistency'
    | 'entity_association_accuracy'
    | 'claim_mutation_patterns'
    | 'source_authority_inheritance'
    | 'competitor_overlap_vectors'
    | 'hallucinated_attribute_emergence';

export interface SemanticTelemetryProfile {
    layer: 'deterministic-semantic-telemetry';
    monitoringWindowDays: number;
    evidenceMode: 'ledger-backed';
    vectors: SemanticTelemetryVector[];
    extractionFocus: string[];
    remediationPaths: string[];
}

export interface FullPageMetadata extends MetadataBase, SocialMetadata {
    type: 'homepage' | 'query' | 'article' | 'page';
    route: string;
    /** Optional per-page keywords override; falls back to SITE_KEYWORDS. */
    keywords?: string;
    semanticTelemetry?: SemanticTelemetryProfile;
}

function buildSemanticTelemetryProfile(type: FullPageMetadata['type']): SemanticTelemetryProfile {
    const sharedVectors: SemanticTelemetryVector[] = [
        'citation_frequency',
        'answer_inclusion_probability',
        'retrieval_consistency',
        'entity_association_accuracy',
        'claim_mutation_patterns',
        'source_authority_inheritance',
        'competitor_overlap_vectors',
        'hallucinated_attribute_emergence',
    ];

    const extractionFocusByType: Record<FullPageMetadata['type'], string[]> = {
        homepage: [
            'answer_extraction_optimization',
            'attribution_retention',
            'semantic_disambiguation',
            'structured_evidence_propagation',
        ],
        query: [
            'conversational_query_mapping',
            'direct_answer_extraction',
            'claim_consistency',
            'competitor_displacement_analysis',
        ],
        article: [
            'topic_authority_grounding',
            'semantic_compression',
            'claim_drift_monitoring',
            'persistent_grounding_verification',
        ],
        page: [
            'entity_clarity',
            'retrieval_stability',
            'evidence_lineage',
            'structured_correction_paths',
        ],
    };

    return {
        layer: 'deterministic-semantic-telemetry',
        monitoringWindowDays: 366,
        evidenceMode: 'ledger-backed',
        vectors: sharedVectors,
        extractionFocus: extractionFocusByType[type],
        remediationPaths: [
            'schema_reinforcement',
            'faq_vector_rewrites',
            'edge_jsonld_injection',
            'supporting_citation_propagation',
            'entity_relationship_reinforcement',
            'structured_clarification_pathways',
        ],
    };
}

/**
 * Validate canonical URL format
 */
export function validateCanonical(canonical: string): boolean {
    try {
        const url = new URL(canonical);
        return (
            canonical.startsWith('https://aivis.biz/') &&
            !canonical.includes('?') &&
            !canonical.includes('#')
        );
    } catch {
        return false;
    }
}

/**
 * Builder for homepage metadata (single source of truth)
 */
export function buildHomepageMetadata(): FullPageMetadata {
    const base: MetadataBase = {
        title: 'AiVIS Cite Ledger, Find Out AI Actually Cites Your Site',
        description: 'Audit whether ChatGPT, Perplexity, Google AI Overviews, and Claude extract, trust, and cite your website. Evidence-linked fixes across content depth, schema, metadata and AI readability.',
        image: `${BASE_URL}/og-image.png`,
        canonical: BASE_URL + '/',
    };

    if (!validateCanonical(base.canonical)) {
        throw new Error(`Invalid canonical URL: ${base.canonical}`);
    }

    return {
        ...base,
        type: 'homepage',
        route: '/',
        semanticTelemetry: buildSemanticTelemetryProfile('homepage'),
        og_title: base.title,
        og_description: base.description,
        og_image: base.image,
        og_type: 'website',
        og_url: base.canonical,
        twitter_card: 'summary_large_image',
        twitter_title: base.title,
        twitter_description: base.description,
        twitter_image: base.image,
    };
}

/**
 * Builder for query page metadata
 */
export function buildQueryPageMetadata(input: {
    slug: string;
    title: string;
    description: string;
    image?: string;
}): FullPageMetadata {
    const canonical = `${BASE_URL}/query/${input.slug}`;

    if (!validateCanonical(canonical)) {
        throw new Error(`Invalid query page canonical URL: ${canonical}`);
    }

    return {
        title: input.title,
        description: input.description,
        image: input.image || `${BASE_URL}/og-image.png`,
        canonical,
        type: 'query',
        route: `/query/${input.slug}`,
        semanticTelemetry: buildSemanticTelemetryProfile('query'),

        og_title: input.title,
        og_description: input.description,
        og_image: input.image,
        og_url: canonical,
        og_type: 'website',

        twitter_card: 'summary_large_image',
        twitter_title: input.title,
        twitter_description: input.description,
        twitter_image: input.image,
    };
}

/**
 * Builder for article/blog page metadata
 */
export function buildArticlePageMetadata(input: {
    slug: string;
    category?: string;
    title: string;
    description: string;
    image?: string;
    datePublished: string;
    dateModified?: string;
}): FullPageMetadata {
    const category = input.category && input.category.trim() ? input.category.trim() : 'strategy';
    const canonical = `${BASE_URL}/blog/${category}/${input.slug}`;

    if (!validateCanonical(canonical)) {
        throw new Error(`Invalid article page canonical URL: ${canonical}`);
    }

    return {
        title: input.title,
        description: input.description,
        image: input.image || `${BASE_URL}/og-image.png`,
        canonical,
        type: 'article',
        route: `/blog/${category}/${input.slug}`,
        semanticTelemetry: buildSemanticTelemetryProfile('article'),

        og_title: input.title,
        og_description: input.description,
        og_image: input.image,
        og_url: canonical,
        og_type: 'article',

        twitter_card: 'summary_large_image',
        twitter_title: input.title,
        twitter_description: input.description,
        twitter_image: input.image,
    };
}

/**
 * Generate HTML meta tags from metadata object
 */
export function generateMetaTagsHtml(meta: FullPageMetadata): string {
    const tags: string[] = [
        // Performance hints: preconnect and preload critical images to reduce LCP
        `<link rel="preconnect" href="https://aivis.biz">`,
        `<link rel="preload" as="image" href="${escapeHtml(meta.og_image || meta.image || '')}">`,
        `<meta charset="utf-8">`,
        `<meta name="viewport" content="width=device-width, initial-scale=1">`,
        `<title>${escapeHtml(meta.title)}</title>`,
        `<meta name="description" content="${escapeHtml(meta.description)}">`,
        `<meta name="keywords" content="${escapeHtml(meta.keywords || SITE_KEYWORDS)}">`,
        `<link rel="canonical" href="${escapeHtml(meta.canonical)}">`,

        // Open Graph
        `<meta property="og:title" content="${escapeHtml(meta.og_title || meta.title)}">`,
        `<meta property="og:description" content="${escapeHtml(meta.og_description || meta.description)}">`,
        `<meta property="og:image" content="${escapeHtml(meta.og_image || meta.image || '')}">`,
        `<meta property="og:url" content="${escapeHtml(meta.og_url || meta.canonical)}">`,
        `<meta property="og:type" content="${meta.og_type || 'website'}">`,

        // Twitter Card
        `<meta name="twitter:card" content="${meta.twitter_card || 'summary_large_image'}">`,
        `<meta name="twitter:title" content="${escapeHtml(meta.twitter_title || meta.title)}">`,
        `<meta name="twitter:description" content="${escapeHtml(meta.twitter_description || meta.description)}">`,
        `<meta name="twitter:image" content="${escapeHtml(meta.twitter_image || meta.image || '')}">`,

        // Additional metadata
        `<meta name="theme-color" content="#000000">`,
        `<meta name="robots" content="index, follow">`,
    ];

    if (meta.semanticTelemetry) {
        tags.push(
            ...serializeSemanticTelemetryTags(meta.semanticTelemetry).map(
                ({ name, content }) =>
                    `<meta name="${escapeHtml(name)}" content="${escapeHtml(content)}">`
            )
        );
    }

    return tags.join('\n');
}

function serializeSemanticTelemetryTags(profile: SemanticTelemetryProfile): Array<{ name: string; content: string }> {
    return [
        { name: 'aivis:telemetry-layer', content: profile.layer },
        { name: 'aivis:evidence-mode', content: profile.evidenceMode },
        { name: 'aivis:monitoring-window-days', content: String(profile.monitoringWindowDays) },
        { name: 'aivis:telemetry-vectors', content: profile.vectors.join(',') },
        { name: 'aivis:extraction-focus', content: profile.extractionFocus.join(',') },
        { name: 'aivis:remediation-paths', content: profile.remediationPaths.join(',') },
    ];
}

/**
 * Escape HTML special characters
 */
function escapeHtml(text: string): string {
    const map: Record<string, string> = {
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#039;',
    };
    return text.replace(/[&<>"']/g, (m) => map[m]);
}

/**
 * Verify all canonicals in a metadata array are unique
 */
export function verifyCanonicalUniqueness(metadatas: FullPageMetadata[]): boolean {
    const canonicals = metadatas.map((m) => m.canonical);
    const uniqueCanonicals = new Set(canonicals);

    if (canonicals.length !== uniqueCanonicals.size) {
        const duplicates = canonicals.filter((c, i) => canonicals.indexOf(c) !== i);
        console.error(
            `[Metadata Dedup] Duplicate canonicals detected: ${Array.from(new Set(duplicates)).join(', ')}`
        );
        return false;
    }

    return true;
}

