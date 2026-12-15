import type { ScrapeResult } from './scraper.js';
import { buildEntityProfile } from './entityProfile.js';
import { classifyTopics } from './topicClassifier.js';

type DiscoverySchemaSignal = {
    detected: string[];
    count: number;
};

type DiscoveryPageSignals = {
    homepageTitle: string;
    repeatedConcepts: string[];
};

type ContentGraph = {
    root: string;
    branches: string[];
};

type EntityHealthComponents = {
    schemaClarity: number;
    brandConsistency: number;
    topicAuthority: number;
    contentDepth: number;
    semanticCoverage: number;
};

type AIUnderstandingComponents = {
    entityRecognition: number;
    categoryClarity: number;
    audienceUnderstanding: number;
    authoritySignals: number;
    semanticConsistency: number;
};

type AIUnderstandingWeights = {
    entityRecognition: number;
    categoryClarity: number;
    audienceUnderstanding: number;
    authoritySignals: number;
    semanticConsistency: number;
};

type EntityConfusionReport = {
    ambiguous: boolean;
    interpretations: string[];
    confidenceLoss: number;
    conflictingSignals: string[];
};

export type EntityDiscoveryResult = {
    profile: {
        detectedEntity: string;
        entityType: 'organization' | 'product' | 'person' | 'unknown';
        websiteType: string;
        industry: string;
        primaryNiche: string;
        secondaryTopics: string[];
        targetAudience: string[];
        serviceCategories: string[];
        entityConfidence: number;
    };
    identityGraph: {
        entityName: string;
        entityType: 'organization' | 'product' | 'person' | 'unknown';
        industry: string;
        niche: string;
        audience: string[];
        serviceCategories: string[];
        confidenceScore: number;
    };
    discoverySignals: {
        structuredData: DiscoverySchemaSignal;
        pageSignals: DiscoveryPageSignals;
        contentGraph: ContentGraph;
        evidenceSources: string[];
        schemaSignals: Record<string, unknown>;
        contentSignals: Record<string, unknown>;
        navigationSignals: Record<string, unknown>;
    };
    confusion: EntityConfusionReport;
    entityHealthScore: {
        score: number;
        components: EntityHealthComponents;
        weights: EntityHealthComponents;
    };
    aiUnderstandingScore: {
        score: number;
        components: AIUnderstandingComponents;
        weights: AIUnderstandingWeights;
        recognizedAs: string;
        weakness: string | null;
        evidence: string[];
        schema: number;
        semanticClarity: number;
        knowledgeGraphSignals: number;
    };
};

const ENTITY_SCHEMA_TYPES = [
    'softwareapplication',
    'organization',
    'product',
    'website',
    'webpage',
    'faqpage',
    'article',
    'person',
    'review',
];

const AUDIENCE_PATTERNS: Array<{ label: string; patterns: RegExp[] }> = [
    {
        label: 'Marketing teams',
        patterns: [/\bmarketing\b/i, /\bgrowth team\b/i, /\bdemand gen\b/i, /\bbrand team\b/i],
    },
    {
        label: 'SaaS founders',
        patterns: [/\bfounder\b/i, /\bstartup\b/i, /\bsaas\b/i, /\boperator\b/i],
    },
    {
        label: 'SEO professionals',
        patterns: [/\bseo\b/i, /\bsearch engine\b/i, /\brank\b/i, /\borganic traffic\b/i],
    },
    {
        label: 'Enterprise content teams',
        patterns: [/\benterprise\b/i, /\bcontent team\b/i, /\beditorial\b/i, /\bknowledge base\b/i],
    },
    {
        label: 'Ecommerce operators',
        patterns: [/\becommerce\b/i, /\bstore\b/i, /\bproduct catalog\b/i, /\bmerchant\b/i],
    },
    {
        label: 'Developers',
        patterns: [/\bdeveloper\b/i, /\bapi\b/i, /\bsdk\b/i, /\bintegration\b/i],
    },
];

const STOPWORDS = new Set([
    'the', 'and', 'for', 'with', 'your', 'from', 'that', 'this', 'into', 'what', 'when',
    'where', 'which', 'will', 'about', 'have', 'has', 'are', 'was', 'were', 'you', 'our',
    'can', 'get', 'all', 'any', 'not', 'how', 'more', 'best', 'tool', 'platform', 'solution',
]);

function clampScore(value: number): number {
    return Math.max(0, Math.min(100, Math.round(value)));
}

function words(input: string): string[] {
    return String(input || '')
        .toLowerCase()
        .replace(/[^a-z0-9\s-]/g, ' ')
        .split(/\s+/)
        .map((token) => token.trim())
        .filter((token) => token.length >= 3 && token.length <= 30 && !STOPWORDS.has(token));
}

function topConcepts(corpus: string, max = 6): string[] {
    const counts = new Map<string, number>();
    for (const token of words(corpus)) {
        counts.set(token, (counts.get(token) || 0) + 1);
    }
    return Array.from(counts.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, max)
        .map(([token]) => token);
}

export function resolveEntityName(scrape: ScrapeResult): string {
    const data = scrape.data || {};
    const sd = data.structuredData;
    const entities = Array.isArray(sd?.entities) ? sd.entities : [];
    const orgEntity = entities.find((entity) => /organization/i.test(String(entity.type || '')));
    const entityName = typeof orgEntity?.name === 'string' ? orgEntity.name.trim() : '';
    if (entityName) return entityName;

    // Priority (server/AGENTS.md): JSON-LD Organization, og:site_name,
    // metadata, hostname. og:title and <title> often carry a slogan
    // ("GitHub · Change is constant. GitHub keeps you ahead."), so only their
    // first segment is used.
    const ogSiteName = String((data.meta as { ogSiteName?: string } | undefined)?.ogSiteName || '').trim();
    if (ogSiteName) return ogSiteName.slice(0, 80);

    const firstSegment = (value: string) => value.split(/\s[|\-:·–—]\s|[|·]/)[0].trim().slice(0, 80);
    const title = String(data.title || '').trim();
    if (title && firstSegment(title)) return firstSegment(title);

    const ogTitle = String(data.meta?.ogTitle || '').trim();
    if (ogTitle && firstSegment(ogTitle)) return firstSegment(ogTitle);

    try {
        const host = new URL(scrape.url).hostname.replace(/^www\./i, '');
        return host.split('.')[0] || host;
    } catch {
        return 'Unknown Entity';
    }
}

function detectAudience(corpus: string): string[] {
    const matches: string[] = [];
    for (const entry of AUDIENCE_PATTERNS) {
        if (entry.patterns.some((pattern) => pattern.test(corpus))) {
            matches.push(entry.label);
        }
    }
    return matches.slice(0, 6);
}

function deriveEntityType(schemaTypes: string[]): 'organization' | 'product' | 'person' | 'unknown' {
    const normalized = schemaTypes.map((item) => item.toLowerCase());
    if (normalized.some((item) => item.includes('organization'))) return 'organization';
    if (normalized.some((item) => item.includes('softwareapplication') || item.includes('product'))) return 'product';
    if (normalized.some((item) => item.includes('person'))) return 'person';
    return 'unknown';
}

function deriveIndustry(primaryNiche: string, topics: string[]): string {
    const corpus = `${primaryNiche} ${topics.join(' ')}`.toLowerCase();
    if (/ecommerce|shop|retail/.test(corpus)) return 'Ecommerce';
    if (/saas|software|platform|ai/.test(corpus)) return 'Software';
    if (/local business|restaurant|plumber|dentist|law firm|near me/.test(corpus)) return 'Local Business';
    if (/health|medical|clinic/.test(corpus)) return 'Healthcare';
    if (/finance|bank|fintech|insurance/.test(corpus)) return 'Finance';
    if (/agency|consult/.test(corpus)) return 'Professional Services';
    return 'General';
}

function inferServiceCategories(topics: string[], repeatedConcepts: string[]): string[] {
    const source = [...topics, ...repeatedConcepts].join(' ').toLowerCase();
    const catalog: Array<{ category: string; pattern: RegExp }> = [
        { category: 'Analytics', pattern: /analytics|insight|reporting|dashboard/ },
        { category: 'Monitoring', pattern: /monitor|tracking|observability|audit/ },
        { category: 'SEO', pattern: /seo|search|ranking|serp|citation/ },
        { category: 'Automation', pattern: /automation|autofix|workflow|agent/ },
        { category: 'Content Optimization', pattern: /content|schema|markup|entity/ },
    ];
    return catalog
        .filter((entry) => entry.pattern.test(source))
        .map((entry) => entry.category)
        .slice(0, 6);
}

function detectEntityConfusion(args: {
    title: string;
    metaDescription: string;
    body: string;
    schemaTypes: string[];
    primaryNiche: string;
    secondaryTopics: string[];
}): EntityConfusionReport {
    const interpretations = new Set<string>();
    const conflicts: string[] = [];
    const corpus = `${args.title} ${args.metaDescription} ${args.primaryNiche} ${args.secondaryTopics.join(' ')}`.toLowerCase();

    if (/seo|search|rank|serp|citation/.test(corpus)) interpretations.add('SEO SaaS');
    if (/security|vulnerability|threat|scanner/.test(corpus)) interpretations.add('Security SaaS');
    if (/marketing|demand gen|campaign|growth/.test(corpus)) interpretations.add('Marketing Automation');
    if (/ecommerce|shop|catalog|merchant/.test(corpus)) interpretations.add('Ecommerce Platform');

    const schemaLower = args.schemaTypes.map((item) => item.toLowerCase());
    const hasSoftwareApp = schemaLower.some((item) => item.includes('softwareapplication'));
    const hasArticle = schemaLower.some((item) => item.includes('article'));
    const hasProduct = schemaLower.some((item) => item.includes('product'));

    if (hasSoftwareApp && hasArticle) conflicts.push('Schema mixes SoftwareApplication and Article emphasis');
    if (hasProduct && /agency|consult/i.test(args.body)) conflicts.push('Product schema conflicts with service-led copy');
    if (interpretations.size >= 3) conflicts.push('Multiple business interpretations detected across content signals');

    const confidenceLoss = clampScore(Math.max(0, (interpretations.size - 1) * 9 + conflicts.length * 6));
    return {
        ambiguous: interpretations.size >= 2 || conflicts.length > 0,
        interpretations: Array.from(interpretations).slice(0, 5),
        confidenceLoss,
        conflictingSignals: conflicts,
    };
}

function mapWebsiteType(pageClass: string): string {
    if (pageClass === 'saas_tool') return 'SaaS / AI Analytics Platform';
    if (pageClass === 'ecommerce') return 'Ecommerce Platform';
    if (pageClass === 'agency') return 'Agency / Service Business';
    if (pageClass === 'content_site') return 'Media / Publisher Site';
    return 'Custom Website';
}

function buildStructuredDataSignal(scrape: ScrapeResult): DiscoverySchemaSignal {
    const unique = Array.isArray(scrape.data?.structuredData?.uniqueTypes)
        ? scrape.data.structuredData.uniqueTypes.map((type) => String(type).toLowerCase())
        : [];
    const detected = ENTITY_SCHEMA_TYPES.filter((schemaType) => unique.some((item) => item.includes(schemaType)));
    return {
        detected,
        count: detected.length,
    };
}

function brandConsistencyScore(scrape: ScrapeResult, entityName: string): number {
    const title = String(scrape.data?.title || '').toLowerCase();
    const ogTitle = String(scrape.data?.meta?.ogTitle || '').toLowerCase();
    const canonical = String(scrape.data?.canonical || '').toLowerCase();
    const normalizedEntity = String(entityName || '').toLowerCase();
    let score = 0;
    if (normalizedEntity && title.includes(normalizedEntity)) score += 40;
    if (normalizedEntity && ogTitle.includes(normalizedEntity)) score += 35;
    if (normalizedEntity && canonical.includes(normalizedEntity.replace(/\s+/g, ''))) score += 25;
    return clampScore(score);
}

function semanticCoverageScore(topics: string[], repeatedConcepts: string[]): number {
    if (!topics.length && !repeatedConcepts.length) return 20;
    const normalizedTopics = new Set(topics.map((topic) => topic.toLowerCase()));
    const overlap = repeatedConcepts.filter((concept) =>
        Array.from(normalizedTopics).some((topic) => topic.includes(concept) || concept.includes(topic)),
    ).length;
    const ratio = overlap / Math.max(1, Math.min(6, repeatedConcepts.length));
    return clampScore(35 + ratio * 65);
}

export async function buildEntityDiscoveryReport(scrape: ScrapeResult): Promise<EntityDiscoveryResult> {
    const data = scrape.data || {};
    const title = String(data.title || '');
    const metaDescription = String(data.meta?.description || '');
    const body = String(data.body || '');
    const headings = [
        ...(Array.isArray(data.headings?.h1) ? data.headings.h1 : []),
        ...(Array.isArray(data.headings?.h2) ? data.headings.h2 : []),
    ];

    const topicProfile = classifyTopics({
        title,
        description: metaDescription,
        headings,
        body,
    });

    const entityProfile = await buildEntityProfile({
        url: scrape.url,
        title,
        metaDescription,
        body,
        headings,
        schemaTypes: Array.isArray(data.structuredData?.uniqueTypes) ? data.structuredData?.uniqueTypes : [],
        fetchAbout: false,
    });

    const detectedEntity = resolveEntityName(scrape);
    const repeatedConcepts = topConcepts([title, metaDescription, body.slice(0, 8000)].join(' '), 8);
    const targetAudience = detectAudience([title, metaDescription, body.slice(0, 4000)].join(' '));
    const secondaryTopics = entityProfile.topics.slice(0, 7);
    const primaryNiche = entityProfile.niche || topicProfile.primaryTopic || 'General software';
    const industry = deriveIndustry(primaryNiche, secondaryTopics);
    const structuredData = buildStructuredDataSignal(scrape);
    const entityType = deriveEntityType(Array.isArray(data.structuredData?.uniqueTypes) ? data.structuredData.uniqueTypes.map((v) => String(v)) : []);
    const serviceCategories = inferServiceCategories(secondaryTopics, repeatedConcepts);

    const schemaClarity = clampScore(30 + Math.min(70, structuredData.count * 14));
    const brandConsistency = brandConsistencyScore(scrape, detectedEntity);
    const topicAuthority = clampScore(35 + Math.min(65, secondaryTopics.length * 9));
    const contentDepth = clampScore(20 + Math.min(80, Math.round((Number(data.wordCount || 0) / 1500) * 80)));
    const semanticCoverage = semanticCoverageScore(secondaryTopics, repeatedConcepts);

    const healthWeights: EntityHealthComponents = {
        schemaClarity: 0.2,
        brandConsistency: 0.2,
        topicAuthority: 0.2,
        contentDepth: 0.2,
        semanticCoverage: 0.2,
    };

    const entityHealthRaw =
        schemaClarity * healthWeights.schemaClarity +
        brandConsistency * healthWeights.brandConsistency +
        topicAuthority * healthWeights.topicAuthority +
        contentDepth * healthWeights.contentDepth +
        semanticCoverage * healthWeights.semanticCoverage;

    const confidenceSignals = [
        entityProfile.confidenceScore,
        structuredData.count > 0 ? 1 : 0,
        secondaryTopics.length >= 2 ? 1 : secondaryTopics.length > 0 ? 0.6 : 0,
        targetAudience.length > 0 ? 1 : 0.5,
    ];
    const entityConfidence = clampScore(
        (confidenceSignals.reduce((sum, value) => sum + value, 0) / confidenceSignals.length) * 100,
    );

    const confusion = detectEntityConfusion({
        title,
        metaDescription,
        body,
        schemaTypes: Array.isArray(data.structuredData?.uniqueTypes) ? data.structuredData.uniqueTypes.map((v) => String(v)) : [],
        primaryNiche,
        secondaryTopics,
    });

    const understandingWeights: AIUnderstandingWeights = {
        entityRecognition: 0.25,
        categoryClarity: 0.25,
        audienceUnderstanding: 0.2,
        authoritySignals: 0.15,
        semanticConsistency: 0.15,
    };

    const understandingComponents: AIUnderstandingComponents = {
        entityRecognition: clampScore((schemaClarity * 0.5) + (brandConsistency * 0.5)),
        categoryClarity: clampScore((topicAuthority * 0.6) + (semanticCoverage * 0.4)),
        audienceUnderstanding: clampScore(40 + Math.min(60, targetAudience.length * 14)),
        authoritySignals: clampScore((brandConsistency * 0.6) + (contentDepth * 0.4)),
        semanticConsistency: clampScore(Math.max(0, semanticCoverage - Math.round(confusion.confidenceLoss * 0.5))),
    };

    const aiUnderstandingScore = clampScore(
        understandingComponents.entityRecognition * understandingWeights.entityRecognition +
        understandingComponents.categoryClarity * understandingWeights.categoryClarity +
        understandingComponents.audienceUnderstanding * understandingWeights.audienceUnderstanding +
        understandingComponents.authoritySignals * understandingWeights.authoritySignals +
        understandingComponents.semanticConsistency * understandingWeights.semanticConsistency,
    );

    const weakness = targetAudience.length === 0
        ? 'Homepage copy does not clearly define buyer persona.'
        : confusion.ambiguous
            ? 'Conflicting category signals reduce interpretation confidence.'
            : null;

    const evidence = [
        structuredData.count > 0 ? 'Structured data types detected' : null,
        title ? 'Homepage title signal' : null,
        metaDescription ? 'Meta description signal' : null,
        secondaryTopics.length ? 'Topic classification profile' : null,
        targetAudience.length ? 'Audience cues in content' : null,
    ].filter((item): item is string => Boolean(item));

    const recognizedAs = [industry, primaryNiche].filter(Boolean).join(' / ');

    return {
        profile: {
            detectedEntity,
            entityType,
            websiteType: mapWebsiteType(topicProfile.pageClass),
            industry,
            primaryNiche,
            secondaryTopics,
            targetAudience,
            serviceCategories,
            entityConfidence,
        },
        identityGraph: {
            entityName: detectedEntity,
            entityType,
            industry,
            niche: primaryNiche,
            audience: targetAudience,
            serviceCategories,
            confidenceScore: entityConfidence,
        },
        discoverySignals: {
            structuredData,
            pageSignals: {
                homepageTitle: title,
                repeatedConcepts,
            },
            contentGraph: {
                root: detectedEntity,
                branches: [primaryNiche, ...secondaryTopics.slice(0, 5)],
            },
            evidenceSources: [
                'title',
                'meta_description',
                'structured_data',
                'heading_hierarchy',
                'body_content',
                'navigation_signals',
            ],
            schemaSignals: {
                uniqueTypes: Array.isArray(data.structuredData?.uniqueTypes) ? data.structuredData.uniqueTypes : [],
                entitiesCount: Array.isArray(data.structuredData?.entities) ? data.structuredData.entities.length : 0,
                detectedEntityTypes: structuredData.detected,
            },
            contentSignals: {
                wordCount: Number(data.wordCount || 0),
                repeatedConcepts,
                secondaryTopics,
                title,
                metaDescription,
            },
            navigationSignals: {
                hasRobots: Boolean(data.robots?.fetched),
                hasSitemap: Boolean(data.sitemap?.present),
                canonical: String(data.canonical || ''),
                linkCount: Number(Array.isArray(data.links) ? data.links.length : 0),
            },
        },
        confusion,
        entityHealthScore: {
            score: clampScore(entityHealthRaw),
            components: {
                schemaClarity,
                brandConsistency,
                topicAuthority,
                contentDepth,
                semanticCoverage,
            },
            weights: healthWeights,
        },
        aiUnderstandingScore: {
            score: aiUnderstandingScore,
            components: understandingComponents,
            weights: understandingWeights,
            recognizedAs,
            weakness,
            evidence,
            schema: schemaClarity,
            semanticClarity: semanticCoverage,
            knowledgeGraphSignals: topicAuthority,
        },
    };
}
