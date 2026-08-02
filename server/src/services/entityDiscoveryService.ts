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

export type EntityDiscoveryResult = {
    profile: {
        detectedEntity: string;
        websiteType: string;
        primaryNiche: string;
        secondaryTopics: string[];
        targetAudience: string[];
        entityConfidence: number;
    };
    discoverySignals: {
        structuredData: DiscoverySchemaSignal;
        pageSignals: DiscoveryPageSignals;
        contentGraph: ContentGraph;
    };
    entityHealthScore: {
        score: number;
        components: EntityHealthComponents;
        weights: EntityHealthComponents;
    };
    aiUnderstandingScore: {
        score: number;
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

function resolveEntityName(scrape: ScrapeResult): string {
    const data = scrape.data || {};
    const sd = data.structuredData;
    const entities = Array.isArray(sd?.entities) ? sd.entities : [];
    const orgEntity = entities.find((entity) => /organization/i.test(String(entity.type || '')));
    const entityName = typeof orgEntity?.name === 'string' ? orgEntity.name.trim() : '';
    if (entityName) return entityName;

    const ogTitle = String(data.meta?.ogTitle || '').trim();
    if (ogTitle) return ogTitle.slice(0, 80);

    const title = String(data.title || '').trim();
    if (title) return title.split(/[|\-:]/)[0].trim().slice(0, 80);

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
        ...(Array.isArray(data.headings?.h1) ? data.headings?.h1 : []),
        ...(Array.isArray(data.headings?.h2) ? data.headings?.h2 : []),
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
    const structuredData = buildStructuredDataSignal(scrape);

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

    const aiUnderstandingScore = clampScore(
        schemaClarity * 0.35 + semanticCoverage * 0.35 + topicAuthority * 0.3,
    );

    return {
        profile: {
            detectedEntity,
            websiteType: mapWebsiteType(topicProfile.pageClass),
            primaryNiche,
            secondaryTopics,
            targetAudience,
            entityConfidence,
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
        },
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
            schema: schemaClarity,
            semanticClarity: semanticCoverage,
            knowledgeGraphSignals: topicAuthority,
        },
    };
}
