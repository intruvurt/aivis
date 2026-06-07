/**
 * HOMEPAGE SCHEMA GENERATOR , locked to homepage.contract.ts
 *
 * Produces JSON-LD structured data arrays using ONLY values from the contract.
 * Reuses the existing seoSchema.ts builders for format consistency.
 */

import {
    BASE_URL,
    FOUNDER_ID,
    FOUNDER_SAME_AS,
    ORGANIZATION_ID,
    ORGANIZATION_SAME_AS,
    WEBSITE_ID,
    SOFTWARE_APPLICATION_ID,
    buildWebSiteSchema,
    buildWebPageSchema,
    buildHowToSchema,
    buildFaqSchema,
    buildSharedProductSchema,
} from '../lib/seoSchema';
import {
    BRAND,
    getTierSnapshot,
} from './homepage.contract';

/* ── FAQ items (contract-sourced definitions) ───────────────────────────── */

export const HOMEPAGE_FAQ_ITEMS = [
    {
        q: 'What is AiVIS Cite Ledger?',
        a: 'AiVIS Cite Ledger is a citation readiness audit tool that models how answer engines are likely to retrieve and cite your pages using observable web evidence. It produces a 0-to-100 diagnostic score from crawlable content, structured data, and trust signals, then maps the highest impact fixes. It does not use private ranking telemetry from AI platforms.',
    },
    {
        q: 'Does AiVIS.biz directly query ChatGPT or Perplexity internal ranking systems?',
        a: 'No. AiVIS.biz does not access internal ranking systems, private citation logs, or proprietary platform telemetry from ChatGPT, Perplexity, Claude, Gemini, or Google AI Overviews. It computes diagnostics from observable retrieval behavior and verifiable on-page evidence.',
    },
    {
        q: 'What makes AiVIS Cite Ledger(AiVIS.biz) different from other AI visibility and AI citation interpretation verification tools?',
        a: 'Most tools simulate or estimate. AiVIS Cite Ledger only reports findings it can prove from your live page using the BRAG standard - Based, Retrieval, Auditable, Grading. Every finding links back to a specific crawl observation: a missing JSON-LD block, a broken heading hierarchy, an absent trust page. If something cannot be verified from the page it is not in your score. That eliminates the false positive problem where tools tell you a page is citation-ready when it is not.',
    },
    {
        q: 'What does AiVIS Cite Ledger(AiVIS.biz) actually fix?',
        a: 'This deterministic platform identifies the specific structural gaps stopping AI engines from citing you - schema coverage, heading hierarchy, meta tag completeness, content depth, AI readability, and technical trust signals. Score Fix is the paid remediation add-on, and the homepage should only promise GitHub pull-request automation when the GitHub App connection and fix worker are live in the workspace. You are not getting a vague report; you are getting a remediation path tied back to evidence.',
    },
    {
        q: 'What is the CITE LEDGER?',
        a: 'The CITE LEDGER is the verified record AiVIS builds from each audit. It takes raw page data and runs it through a pipeline that confirms each finding is real, stable, and provable before it becomes a recommendation. Every citation in the ledger has a hash that traces back to the original rendered HTML. Nothing goes into the ledger that cannot be independently verified.',
    },
    {
        q: 'Who should use AiVIS Cite Ledger?',
        a: 'Founders, marketers, developers, and agencies who want to know why their content is not showing up in AI answers - and want the specific edits to fix it, not a list of general SEO tips.',
    },
    {
        q: 'Is AiVIS.biz or AiVIS Cite Ledger free?',
        a: 'Yes. The Observer plan is permanently free, includes three audits per month, and gives you the full 0-to-100 score across 7+ categories with prioritized findings. No card required.',
    },
    {
        q: 'Does a high Google ranking mean AI will cite me?',
        a: 'No. A page can rank first in Google and still be invisible to AI answer engines. Google reads pages differently than ChatGPT or Perplexity. AI engines need clean schema, clear entity signals, answer-ready content blocks, and trust verification. Most pages that rank well in search are missing at least two of those. AiVIS Cite Ledger measures the ones search tools do not check.',
    },
    {
        q: 'What is the Agency tier and who is it for?',
        a: 'The Agency tier (1500 audits/month) is built for visibility operations teams, SEO agencies, and consultancies running multi-client citation monitoring. It provides the full signal pipeline with multi-workspace orchestration, bulk scan throughput, and priority model access , all traceable to the same CITE LEDGER evidence standard.',
    },
] as const;

/* ── Structured data generator ──────────────────────────────────────────── */

export function generateHomepageStructuredData(): Record<string, unknown>[] {
    const tiers = getTierSnapshot();
    const publishedAt = '2026-04-24';
    const modifiedAt = '2026-05-02';

    const homepageSignificantLinks = [
        '/blogs/from-schema-to-answer-mapping-the-entity-journey',
        '/blogs/the-hidden-entity-graph-problem-why-ai-cites-competitors-not-you',
        '/blogs/how-to-get-a-google-knowledge-graph-api-key-for-entity-disambiguation',
        '/blogs/answer-engine-optimization-2026-why-citation-readiness-matters',
        '/blogs/citation-velocity-the-new-kpi-beyond-organic-traffic',
        '/blogs/share-of-voice-vs-true-ai-visibility-do-you-need-it-to-measure-citation-reality',
        '/blogs/what-is-a-deterministic-semantic-telemetry-ai-visibility-and-citation-readiness-platform',
        '/blogs/brag-evidence-gates-how-aivis-cite-ledger-uses-proof-first-citation-filtering',
        '/blogs/how-aivis-works-under-the-hood-full-technical-breakdown',
    ] as const;

    const homepageDiscoveryClusterSchema: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        '@id': 'https://aivis.biz/#topic-coverage-clusters',
        name: 'AiVIS Cite Ledger topic coverage , entity foundation, citation operations, and deterministic visibility measurement',
        description:
            'Homepage discovery clusters that organize AiVIS around entity foundation, citation operations, and deterministic visibility measurement.',
        isPartOf: {
            '@id': WEBSITE_ID,
        },
        about: {
            '@id': ORGANIZATION_ID,
        },
        mainEntity: {
            '@type': 'ItemList',
            itemListElement: [
                {
                    '@type': 'ListItem',
                    position: 1,
                    name: 'Entity foundation',
                    url: `${BASE_URL}/blogs/from-schema-to-answer-mapping-the-entity-journey`,
                    item: {
                        '@type': 'WebPage',
                        '@id': 'https://aivis.biz/#entity-foundation-cluster',
                        url: `${BASE_URL}/blogs/from-schema-to-answer-mapping-the-entity-journey`,
                        name: 'Entity foundation',
                        description:
                            'Schema, sameAs, and knowledge graph alignment for stable brand identity.',
                    },
                },
                {
                    '@type': 'ListItem',
                    position: 2,
                    name: 'Citation operations',
                    url: `${BASE_URL}/blogs/answer-engine-optimization-2026-why-citation-readiness-matters`,
                    item: {
                        '@type': 'WebPage',
                        '@id': 'https://aivis.biz/#citation-operations-cluster',
                        url: `${BASE_URL}/blogs/answer-engine-optimization-2026-why-citation-readiness-matters`,
                        name: 'Citation operations',
                        description:
                            'Detection, velocity, and share-of-voice analysis for citation reality.',
                    },
                },
                {
                    '@type': 'ListItem',
                    position: 3,
                    name: 'Deterministic visibility measurement',
                    url: `${BASE_URL}/blogs/what-is-a-deterministic-semantic-telemetry-ai-visibility-and-citation-readiness-platform`,
                    item: {
                        '@type': 'WebPage',
                        '@id': 'https://aivis.biz/#deterministic-visibility-measurement-cluster',
                        url: `${BASE_URL}/blogs/what-is-a-deterministic-semantic-telemetry-ai-visibility-and-citation-readiness-platform`,
                        name: 'Deterministic visibility measurement',
                        description:
                            'Telemetry, BRAG filtering, and proof-first citation validation for reproducible visibility work.',
                    },
                },
            ],
        },
    };

    const homepageWebPageSchema = buildWebPageSchema({
        path: '/',
        name: 'AiVIS Cite Ledger , entity foundation, citation operations, and deterministic visibility measurement',
        description:
            'AiVIS Cite Ledger organizes homepage discovery around entity foundation, citation operations, and deterministic visibility measurement so the visible page and JSON-LD reinforce the same proof surfaces.',
        mainEntityId: SOFTWARE_APPLICATION_ID,
        significantLinks: [...homepageSignificantLinks],
    });

    const homepageOrganizationSchema: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'Organization',
        '@id': ORGANIZATION_ID,
        name: 'AiVIS Cite Ledger',
        alternateName: 'AiVIS Cite Ledger | Forensic AI visibility audits',
        url: BRAND.domain,
        logo: {
            '@type': 'ImageObject',
            url: `${BASE_URL}/aivis-logo.png`,
            contentUrl: `${BASE_URL}/aivis-logo.png`,
        },
        image: `${BASE_URL}/aivis-logo.png`,
        description:
            'AiVIS Cite Ledger is a forensic AI visibility engine that audits how answer systems read, resolve, and cite websites using CITE LEDGER, entity fingerprinting, and the BRAG zero-hallucination evidence gate.',
        founder: {
            '@type': 'Person',
            '@id': FOUNDER_ID,
            name: 'Ryan Mason',
            email: 'founder@aivis.biz',
            sameAs: [...FOUNDER_SAME_AS],
        },
        contactPoint: {
            '@type': 'ContactPoint',
            contactType: 'founder contact',
            email: 'founder@aivis.biz',
            telephone: '+1-706-907-5299',
        },
        sameAs: [...ORGANIZATION_SAME_AS],
        employee: [
            {
                '@type': 'Person',
                '@id': 'https://aivis.biz/#marketing-kayla-richardson',
                name: 'Kayla Richardson',
                jobTitle: 'Marketing Manager',
                worksFor: { '@id': ORGANIZATION_ID },
            },
        ],
        department: {
            '@type': 'Organization',
            name: 'Marketing',
            contactPoint: {
                '@type': 'ContactPoint',
                contactType: 'marketing',
                email: 'marketing@aivis.biz',
            },
        },
        hasOfferCatalog: {
            '@type': 'OfferCatalog',
            name: 'AI Observability Audits and Fixes Services',
            itemListElement: [
                {
                    '@type': 'Offer',
                    itemOffered: {
                        '@type': 'Service',
                        name: 'Free AI Visibility Audit',
                        description:
                            'Enter any URL to receive a Cite Ledger deterministic analysis with BRAG evidence-linked findings, category grades and real prioritized fixes, that can be automated with Fix Worker Agents.',
                    },
                    price: '0',
                    priceCurrency: 'USD',
                },
            ],
        },
    };

    const homepageWebApplicationSchema: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'WebApplication',
        '@id': 'https://aivis.biz/#webapp',
        name: 'AiVIS Cite Ledger',
        alternateName: 'AiVIS Cite Ledger',
        url: 'https://aivis.biz',
        image: `${BASE_URL}/aivis-logo.png`,
        description:
            'AiVIS Cite Ledger audits citation readiness for answer engines using observable retrieval behavior and verifiable on-page evidence. Scores are derived through CITE LEDGER and BRAG validation, then mapped to prioritized fixes across structure, entity consistency, schema, metadata, and readability.',
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Any',
        browserRequirements: 'Requires modern browser with JavaScript enabled',
        datePublished: publishedAt,
        dateModified: modifiedAt,
        offers: {
            '@type': 'Offer',
            name: 'Free AI visibility audit',
            price: '0',
            priceCurrency: 'USD',
        },
        featureList: [
            'AI citation readiness scoring',
            'CITE LEDGER evidence-linked audit',
            'BRAG auditable grading methodology',
            'Schema and structured data analysis',
            'Content depth measurement',
            'AI readability assessment',
            'Technical trust signal evaluation',
            'Heading structure audit',
            'Meta tag and Open Graph analysis',
            'ChatGPT citation readiness',
            'Perplexity citation readiness',
            'Google AI Overviews citation readiness',
            'Claude citation readiness',
        ],
        publisher: {
            '@id': ORGANIZATION_ID,
        },
    };

    const homepageSoftwareApplicationSchema: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        '@id': SOFTWARE_APPLICATION_ID,
        name: 'AiVIS Cite Ledger AI Visibility Audit',
        operatingSystem: 'Web',
        applicationCategory: 'UtilitiesApplication',
        url: 'https://aivis.biz',
        image: `${BASE_URL}/aivis-logo.png`,
        description:
            'AI citation-readiness auditing tool that estimates retrieval and citation probability from verifiable web evidence, then prioritizes evidence-linked fixes.',
        datePublished: publishedAt,
        dateModified: modifiedAt,
        offers: {
            '@type': 'Offer',
            name: 'Free AI visibility audit',
            price: String(tiers.observer.price),
            priceCurrency: 'USD',
            availability: 'https://schema.org/InStock',
        },
    };

    const telemetryDefinedTerms: Record<string, unknown>[] = [
        {
            '@type': 'DefinedTerm',
            '@id': 'https://aivis.biz/#telemetry-citation-frequency',
            name: 'citation frequency',
            description: 'Observed citation event rate for an entity across audited answer engines.',
            inDefinedTermSet: 'https://aivis.biz/#semantic-telemetry-vectors',
        },
        {
            '@type': 'DefinedTerm',
            '@id': 'https://aivis.biz/#telemetry-answer-inclusion-probability',
            name: 'answer inclusion probability',
            description: 'Probability that a brand claim appears in generated answers for mapped intents.',
            inDefinedTermSet: 'https://aivis.biz/#semantic-telemetry-vectors',
        },
        {
            '@type': 'DefinedTerm',
            '@id': 'https://aivis.biz/#telemetry-retrieval-consistency',
            name: 'retrieval consistency',
            description: 'Stability of retrieval outcomes across repeated query patterns over time.',
            inDefinedTermSet: 'https://aivis.biz/#semantic-telemetry-vectors',
        },
        {
            '@type': 'DefinedTerm',
            '@id': 'https://aivis.biz/#telemetry-entity-association-accuracy',
            name: 'entity association accuracy',
            description: 'Accuracy of model association between claims, entities, and canonical brand identity.',
            inDefinedTermSet: 'https://aivis.biz/#semantic-telemetry-vectors',
        },
        {
            '@type': 'DefinedTerm',
            '@id': 'https://aivis.biz/#telemetry-claim-mutation-patterns',
            name: 'claim mutation patterns',
            description: 'Detected claim distortions across summaries, rewrites, and model synthesis outputs.',
            inDefinedTermSet: 'https://aivis.biz/#semantic-telemetry-vectors',
        },
        {
            '@type': 'DefinedTerm',
            '@id': 'https://aivis.biz/#telemetry-source-authority-inheritance',
            name: 'source authority inheritance',
            description: 'Degree to which authority signals are inherited from source pages into generated answers.',
            inDefinedTermSet: 'https://aivis.biz/#semantic-telemetry-vectors',
        },
        {
            '@type': 'DefinedTerm',
            '@id': 'https://aivis.biz/#telemetry-competitor-overlap-vectors',
            name: 'competitor overlap vectors',
            description: 'Semantic overlap vectors where competitor entities displace target entity inclusion.',
            inDefinedTermSet: 'https://aivis.biz/#semantic-telemetry-vectors',
        },
        {
            '@type': 'DefinedTerm',
            '@id': 'https://aivis.biz/#telemetry-hallucinated-attribute-emergence',
            name: 'hallucinated attribute emergence',
            description: 'Emergence rate of unsupported or synthetic attributes in AI-generated descriptions.',
            inDefinedTermSet: 'https://aivis.biz/#semantic-telemetry-vectors',
        },
    ];

    const semanticTelemetrySchema: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'DefinedTermSet',
        '@id': 'https://aivis.biz/#semantic-telemetry-vectors',
        name: 'AiVIS Cite Ledger deterministic semantic telemetry vectors',
        description:
            'Deterministic machine-readable telemetry vectors used for AI visibility interpretation, verification, and evidence-based remediation.',
        hasDefinedTerm: telemetryDefinedTerms.map((term) => ({ '@id': term['@id'] })),
        publisher: {
            '@id': ORGANIZATION_ID,
        },
    };

    const longitudinalMonitoringSchema: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'Dataset',
        '@id': 'https://aivis.biz/#semantic-snapshot-dataset',
        name: 'AiVIS semantic visibility longitudinal snapshots',
        description:
            'Daily semantic telemetry snapshots for 366-day visibility intelligence including citation trendlines, answer volatility, retrieval regression, and model-specific divergence.',
        creator: {
            '@id': ORGANIZATION_ID,
        },
        variableMeasured: telemetryDefinedTerms.map((term) => ({ '@id': term['@id'] })),
        temporalCoverage: 'P366D',
        isAccessibleForFree: true,
    };

    const remediationWorkflowSchema: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'HowTo',
        '@id': 'https://aivis.biz/#semantic-remediation-loop',
        name: 'AiVIS Cite Ledger semantic remediation and verification loop',
        description:
            'Deterministic self-healing workflow that detects semantic degradation, applies structured corrections, and verifies propagation through citation telemetry.',
        about: {
            '@id': 'https://aivis.biz/#semantic-telemetry-vectors',
        },
        step: [
            {
                '@type': 'HowToStep',
                name: 'Detect semantic degradation',
                text: 'Track extraction failures, claim drift, and attribution loss from daily telemetry snapshots.',
            },
            {
                '@type': 'HowToStep',
                name: 'Deploy structured corrections',
                text: 'Apply schema reinforcement, FAQ answer-vector rewrites, and entity disambiguation patches.',
            },
            {
                '@type': 'HowToStep',
                name: 'Verify correction propagation',
                text: 'Re-run deterministic probes to confirm attribution retention and retrieval consistency recovery.',
            },
        ],
    };

    const schemas: Record<string, unknown>[] = [
        homepageOrganizationSchema,
        buildWebSiteSchema('AiVIS Cite Ledger , Find Out If AI Actually Cites Your Site'),
        homepageWebPageSchema,
        homepageWebApplicationSchema,
        homepageSoftwareApplicationSchema,
        homepageDiscoveryClusterSchema,
        semanticTelemetrySchema,
        ...telemetryDefinedTerms,
        longitudinalMonitoringSchema,
        remediationWorkflowSchema,
        buildFaqSchema(
            HOMEPAGE_FAQ_ITEMS.map((item) => ({ question: item.q, answer: item.a })),
            { path: '/' },
        ),
        buildHowToSchema({
            id: 'https://aivis.biz/#howto-home-audit',
            name: 'How to run an AI visibility audit on AiVIS Cite Ledger',
            description:
                'Run a CITE LEDGER audit to find out whether AI answer engines can read, resolve, trust, and cite your website.',
            url: `${BASE_URL}/`,
            steps: [
                {
                    name: 'Enter your URL',
                    text: 'Go to AiVIS Cite Ledger and enter the full URL of the page you want to audit into the audit tool.',
                },
                {
                    name: 'AiVIS Cite Ledger crawls the live page',
                    text: 'AiVIS Cite Ledger crawls the live rendered page the same way AI answer engine crawlers do, parsing the actual output as AI systems see it.',
                },
                {
                    name: 'CITE LEDGER scores your page',
                    text: 'Your page is scored across seven weighted dimensions and every finding is tied to a BRAG evidence identifier from your live page.',
                },
                {
                    name: 'Review your score and fix list',
                    text: 'Receive a 0 to 100 score, category grades, and a prioritized fix list ordered by impact on AI citation readiness.',
                },
                {
                    name: 'Fix issues and re-audit',
                    text: 'Implement the recommended fixes, re-run the audit, and track score improvement against the BRAG evidence trail.',
                },
            ],
        }),
    ];

    return [...schemas, buildSharedProductSchema()];
}

