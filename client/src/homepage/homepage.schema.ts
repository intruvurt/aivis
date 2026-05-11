/**
 * HOMEPAGE SCHEMA GENERATOR — locked to homepage.contract.ts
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
    SOFTWARE_APPLICATION_ID,
    buildWebSiteSchema,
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
        q: 'What is AiVIS and what problem does it solve?',
        a: 'AiVIS is a forensic AI visibility engine that audits whether answer systems can read, resolve, trust, and cite your website. aivis.biz solves the gap where pages rank in search yet still fail entity resolution or disappear from AI-generated answers. Each audit identifies structural blockers, citation gaps, and entity inconsistencies, then returns evidence-linked fixes tied to what machines can actually extract and verify.',
    },
    {
        q: 'How does AiVIS differ from traditional SEO tools?',
        a: 'AiVIS measures citation eligibility in AI-generated answers, while traditional SEO tools focus on link-based ranking factors such as backlinks and keyword positions. aivis.biz evaluates entity clarity, extractability, schema alignment, and trust signals used during answer synthesis. The output is evidence-linked to your audited page instead of a generic optimization checklist.',
    },
    {
        q: 'What does CITE LEDGER mean and why does it matter?',
        a: 'CITE LEDGER is the AiVIS verification layer that ties score outcomes to verifiable evidence from the live URL you submit. It matters because citation claims are weak unless they can be traced to concrete on-page proof. With aivis.biz, every finding maps to evidence identifiers, so teams can validate why a score moved and what to fix next.',
    },
    {
        q: 'What is the BRAG gate in AiVIS?',
        a: 'BRAG is the AiVIS zero-hallucination gate for evidence entry. It began as a belligerent anti-guessing rule in early eval-consistency work and still enforces the same standard: if a claim cannot be retrieved from the live page or verified through the citation path, aivis.biz marks it unknown and keeps it out of scoring, recommendations, and remediation output. That makes the audit more reproducible, more defensible, and less dependent on a model pretending certainty where none exists.',
    },
    {
        q: 'Which AI platforms does AiVIS audit?',
        a: 'AiVIS audits citation readiness for ChatGPT, Perplexity, Google AI Overviews, and Claude so teams can compare platform-level inclusion risk. aivis.biz reports where your page is extractable, where trust is weak, and which blockers reduce citation probability by engine. This helps prioritize fixes for the systems that drive your highest discovery and revenue impact.',
    },
    {
        q: 'What does a visibility score of 50 mean in practice?',
        a: 'A visibility score of 50 in AiVIS indicates partial readiness with material citation risk. In practice, aivis.biz interprets this as relevant content that still lacks enough structural trust, extraction clarity, or evidence continuity for reliable attribution in AI answers. Teams should treat 50 as a remediation threshold, not a stable performance baseline.',
    },
    {
        q: 'Who should use AiVIS and when?',
        a: 'AiVIS is built for founders, marketers, and agencies navigating the shift from ranking pages to becoming cited sources in AI answers. aivis.biz is most useful before launches, after major content or schema changes, and when competitors appear in AI answers more often than your brand. It is also valuable when attribution is unclear but answer-engine visibility is already affecting demand.',
    },
    {
        q: 'What is the most common citation blocker AiVIS finds?',
        a: 'The most common blocker AiVIS identifies is weak entity clarity combined with non-extractable answer structure. aivis.biz often finds pages that describe offerings broadly but fail to present concise, attributable statements supported by aligned headings and schema. When models cannot confidently resolve who the entity is and what claim is authoritative, citation likelihood drops quickly.',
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
        name: 'AiVIS.biz',
        alternateName: 'AiVIS Cite Ledger',
        url: BRAND.domain,
        logo: {
            '@type': 'ImageObject',
            url: `${BASE_URL}/aivis-logo.png`,
            contentUrl: `${BASE_URL}/aivis-logo.png`,
        },
        image: `${BASE_URL}/aivis-logo.png`,
        description:
            'AiVIS is a forensic AI visibility engine that audits how answer systems read, resolve, and cite websites using CITE LEDGER, entity fingerprinting, and the BRAG zero-hallucination evidence gate.',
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
        alternateName: 'AiVIS Cite Ledger',
        url: 'https://aivis.biz',
        image: `${BASE_URL}/aivis-logo.png`,
        description:
            'AiVIS audits whether AI answer engines including ChatGPT, Perplexity AI, Google AI Overviews, and Claude can extract, resolve, trust, and cite your website. Every score is tied to live on-page evidence through CITE LEDGER and the BRAG zero-hallucination gate, then mapped to prioritized fixes across content structure, entity consistency, schema, metadata, and AI readability.',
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
        image: `${BASE_URL}/aivis-logo.png`,
        description:
            'AI citation readiness auditing tool that measures whether websites can be extracted, entity-resolved, trusted, and cited by AI answer engines including ChatGPT, Perplexity, Google AI Overviews, and Claude, then prioritizes evidence-linked fixes.',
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
                'Run a CITE LEDGER audit to find out whether AI answer engines can read, resolve, trust, and cite your website.',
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

    return [...schemas, buildSharedProductSchema()];
}
