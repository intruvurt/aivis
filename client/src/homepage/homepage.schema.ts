/**
 * HOMEPAGE SCHEMA GENERATOR — locked to homepage.contract.ts
 *
 * Produces JSON-LD structured data arrays using ONLY values from the contract.
 * Reuses the existing seoSchema.ts builders for format consistency.
 */

import {
    BASE_URL,
    ORGANIZATION_ID,
    SOFTWARE_APPLICATION_ID,
    buildWebSiteSchema,
    buildHowToSchema,
    buildFaqSchema,
} from '../lib/seoSchema';
import {
    BRAND,
    getTierSnapshot,
} from './homepage.contract';

/* ── FAQ items (contract-sourced definitions) ───────────────────────────── */

export const HOMEPAGE_FAQ_ITEMS = [
    {
        q: 'What is AiVIS.biz?',
        a: 'AiVIS.biz is an AI visibility and citation readiness platform founded in 2026. It measures whether AI answer engines — including ChatGPT, Perplexity AI, Google AI Overviews, and Claude — can read, trust, and cite a website when generating responses. Every audit produces a CITE LEDGER score from 0 to 100 backed by verifiable evidence identifiers from the live page.',
    },
    {
        q: 'Who is AiVIS.biz for?',
        a: 'AiVIS.biz is built for brands, founders, marketing teams, and agencies who need to know whether their website is present in AI-generated answers. It is particularly high-value for businesses where being cited by ChatGPT or Perplexity directly affects brand discovery, lead generation, or competitive positioning.',
    },
    {
        q: 'What does an AI visibility score between 0 and 100 actually mean?',
        a: 'Your CITE LEDGER score reflects how citation-ready your page is to AI answer engines right now. A score above 80 means the major structural signals are in place and AI systems have what they need to extract, attribute, and cite your content. A score below 50 means critical signals are missing and your page is likely invisible to AI-generated answers even when your content is directly relevant to the query.',
    },
    {
        q: 'How much does AiVIS.biz cost?',
        a: 'AiVIS.biz offers five tiers. Observer is free and includes 3 scans per month. Starter is $15 per month with 15 scans, full recommendations, and implementation code. Alignment is $49 per month with 60 scans, competitor tracking, and brand mention scanning across 19 sources. Signal is $149 per month with 200 scans, a triple-check AI pipeline, and team workspaces. Score Fix is a $299 one-time automated PR that deploys schema and content fixes directly to your repository.',
    },
    {
        q: 'What makes AiVIS.biz different from SEO tools?',
        a: 'SEO tools optimize for search engine rankings using signals like backlinks and keyword density. AiVIS.biz audits the AI citation layer — the structural signals that determine whether AI systems use your content in generated responses. AiVIS evaluates entity clarity, schema coverage, machine readability, and citability. Every recommendation references the specific crawled evidence that triggered it, not a generic checklist.',
    },
    {
        q: 'Which AI systems does AiVIS audit for?',
        a: 'AiVIS measures citation readiness across ChatGPT (OpenAI), Perplexity AI, Google AI Overviews, and Claude (Anthropic). These are the four primary AI answer engines that currently surface web content in synthesized responses. Platform-level scores are reported separately for each engine.',
    },
    {
        q: 'How is BRAG different from a standard audit methodology?',
        a: 'BRAG stands for Based-Retrieval-Auditable-Grading. Every finding in your report is tied to a verifiable evidence identifier from your live page. If it cannot be proven from the page, it does not make it into the score. Standard audit methodologies score against general benchmarks. BRAG scores against your actual page as AI systems see it.',
    },
    {
        q: 'How long does an audit take?',
        a: 'The audit runs in real time against your live URL. Most results are returned within 60 to 90 seconds depending on page complexity and server response time.',
    },
    {
        q: 'Will fixing my AiVIS score guarantee AI citations?',
        a: 'No tool can guarantee AI citation because models make probabilistic decisions at inference time. What AiVIS guarantees is that structural barriers preventing AI systems from reading, trusting, and citing your content are identified and quantified. Remove those barriers and your citation probability increases.',
    },
] as const;

/* ── Structured data generator ──────────────────────────────────────────── */

export function generateHomepageStructuredData(): Record<string, unknown>[] {
    const tiers = getTierSnapshot();
    const publishedAt = '2026-04-24';
    const modifiedAt = '2026-05-02';

    const homepageOrganizationSchema: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'Organization',
        '@id': ORGANIZATION_ID,
        name: 'AiVIS',
        alternateName: 'AiVIS.biz',
        url: BRAND.domain,
        description:
            'AiVIS is an AI visibility and citation readiness platform that audits how AI answer engines read, interpret, and cite websites using CITE LEDGER and BRAG evidence-linked grading.',
        contactPoint: {
            '@type': 'ContactPoint',
            contactType: 'customer support',
            email: 'support@aivis.biz',
            telephone: '+1-706-907-5299',
        },
        hasOfferCatalog: {
            '@type': 'OfferCatalog',
            name: 'AI Visibility Audit Services',
            itemListElement: [
                {
                    '@type': 'Offer',
                    itemOffered: {
                        '@type': 'Service',
                        name: 'Free AI Visibility Audit',
                        description:
                            'Enter any URL to receive a 0 to 100 CITE LEDGER score with BRAG evidence-linked findings, category grades, and prioritized fixes.',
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
        name: 'AiVIS',
        alternateName: 'AiVIS.biz',
        url: 'https://aivis.biz',
        description:
            'AiVIS audits whether AI answer engines including ChatGPT, Perplexity AI, Google AI Overviews, and Claude can read, trust, and cite your website. Every score is tied to real on-page evidence through CITE LEDGER and BRAG evidence identifiers.',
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
        name: 'AiVIS AI Visibility Audit',
        operatingSystem: 'Web',
        applicationCategory: 'UtilitiesApplication',
        url: 'https://aivis.biz',
        description:
            'AI citation readiness auditing tool that scores websites on their ability to be extracted, attributed, and cited by AI answer engines including ChatGPT, Perplexity, Google AI Overviews, and Claude.',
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

    const schemas: Record<string, unknown>[] = [
        homepageOrganizationSchema,
        buildWebSiteSchema('AiVIS.biz | AI Citation Readiness Audit - CITE LEDGER Score'),
        homepageWebApplicationSchema,
        homepageSoftwareApplicationSchema,
        buildFaqSchema(
            HOMEPAGE_FAQ_ITEMS.map((item) => ({ question: item.q, answer: item.a })),
            { path: '/' },
        ),
        buildHowToSchema({
            id: 'https://aivis.biz/#howto-home-audit',
            name: 'How to run an AI visibility audit on AiVIS.biz',
            description:
                'Run a CITE LEDGER audit to find out whether AI answer engines can read, trust, and cite your website.',
            url: `${BASE_URL}/`,
            steps: [
                {
                    name: 'Enter your URL',
                    text: 'Go to AiVIS.biz and enter the full URL of the page you want to audit into the audit tool.',
                },
                {
                    name: 'AiVIS crawls the live page',
                    text: 'AiVIS crawls the live rendered page the same way AI answer engine crawlers do, parsing the actual output as AI systems see it.',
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

    return schemas;
}
