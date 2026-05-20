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
import { HOMEPAGE_FAQ_QUERY_SEEDS } from '../lib/longTailQueries';

/* ── FAQ items (contract-sourced definitions) ───────────────────────────── */

export const HOMEPAGE_FAQ_ITEMS = [
    {
        q: 'What is AiVIS Cite Ledger?',
        a: 'AiVIS Cite Ledger is an evidence-backed AI answer audit and remediation system that measures whether answer engines can extract, trust, and cite your content. It is built for citation readiness, not rank tracking. Each result maps to either a citation state or a corrective action path.',
    },
    {
        q: 'How does AiVIS Cite Ledger differ from traditional SEO tools?',
        a: 'Traditional SEO tools measure rankings, backlinks, and traffic. AiVIS Cite Ledger measures whether AI systems can structurally extract and cite your entity in generated answers. The system reports evidence-linked blockers and deterministic fixes instead of generic optimization checklists.',
    },
    {
        q: 'What does CITE LEDGER mean and why does it matter?',
        a: 'CITE LEDGER is the structured attribution layer that records how AI systems cite, paraphrase, or ignore your content. It matters because every score movement and recommendation must trace to verifiable on-page evidence. If a claim cannot be verified, BRAG marks it unknown instead of forcing certainty.',
    },
    {
        q: 'What is the BRAG gate in AiVIS Cite Ledger?',
        a: 'BRAG is the AiVIS Cite Ledger zero-hallucination gate for evidence entry. It began as a belligerent anti-guessing rule in early eval-consistency work and still enforces the same standard: if a claim cannot be retrieved from the live page or verified through the citation path, aivis.biz marks it unknown and keeps it out of scoring, recommendations, and remediation output. That makes the audit more reproducible, more defensible, and less dependent on a model pretending certainty where none exists.',
    },
    {
        q: 'Which AI platforms does AiVIS Cite Ledger audit?',
        a: 'AiVIS Cite Ledger audits citation readiness for ChatGPT, Perplexity, Google AI Overviews, and Claude so teams can compare platform-level inclusion risk. aivis.biz reports where your page is extractable, where trust is weak, and which blockers reduce citation probability by engine. This helps prioritize fixes for the systems that drive your highest discovery and revenue impact.',
    },
    {
        q: 'What does a visibility score of 50 mean in practice?',
        a: 'A visibility score of 50 in AiVIS Cite Ledger indicates partial readiness with material citation risk. In practice, aivis.biz interprets this as relevant content that still lacks enough structural trust, extraction clarity, or evidence continuity for reliable attribution in AI answers. Teams should treat 50 as a remediation threshold, not a stable performance baseline.',
    },
    {
        q: 'Who should use AiVIS Cite Ledger and when?',
        a: 'AiVIS Cite Ledger is built for founders, marketers, and agencies navigating the shift from ranking pages to becoming cited sources in AI answers. aivis.biz is most useful before launches, after major content or schema changes, and when competitors appear in AI answers more often than your brand. It is also valuable when attribution is unclear but answer-engine visibility is already affecting demand.',
    },
    {
        q: 'What is the most common citation blocker AiVIS Cite Ledger finds?',
        a: 'The most common blocker AiVIS Cite Ledger identifies is weak entity clarity combined with non-extractable answer structure. aivis.biz often finds pages that describe offerings broadly but fail to present concise, attributable statements supported by aligned headings and schema. When models cannot confidently resolve who the entity is and what claim is authoritative, citation likelihood drops quickly.',
    },
    {
        q: HOMEPAGE_FAQ_QUERY_SEEDS[0],
        a: 'SEO is changing faster in 2026 because answer engines compress discovery into cited summaries instead of link lists. AiVIS Cite Ledger tracks that shift through CITE LEDGER evidence, showing whether your page is merely indexable or actually extractable, trusted, and citation-ready in AI answers. That difference is what turns search visibility into answer-engine inclusion.',
    },
    {
        q: HOMEPAGE_FAQ_QUERY_SEEDS[1],
        a: 'A site can sit near 1% visibility in AI answers when entity meaning, schema, headings, and reference-grade answer blocks do not line up clearly enough for machine extraction. AiVIS Cite Ledger uses CITE LEDGER to isolate where citation probability collapses, then ranks the fixes that restore extractability and trust fastest. The result is a corrective path, not a vague score explanation.',
    },
    {
        q: HOMEPAGE_FAQ_QUERY_SEEDS[2],
        a: 'To make AI actually cite your business, the source page needs concise factual claims, aligned entity framing, machine-readable structure, and evidence continuity that survives retrieval. AiVIS Cite Ledger audits those conditions directly, then shows which fixes improve citation probability for ChatGPT, Perplexity, Google AI Overviews, and Claude. The goal is not more generic traffic. The goal is becoming the source the model can quote safely.',
    },
    {
        q: HOMEPAGE_FAQ_QUERY_SEEDS[3],
        a: 'A CITE LEDGER score measures whether AI systems can read, resolve, trust, and cite your page using stable on-page evidence. It matters because AiVIS Cite Ledger treats every score as a traceable citation state or a corrective action path, not as a decorative benchmark. If a recommendation cannot be tied back to evidence, BRAG keeps it out of the result.',
    },
    {
        q: 'How much content does a homepage need for reliable AI extraction?',
        a: 'For citation readiness, a homepage should present direct answer-first sections with enough factual depth to resolve entity meaning and implementation context. AiVIS Cite Ledger typically treats thin pages as extraction-risk surfaces because answer engines cannot reliably quote claims that lack supporting detail, bounded headings, or evidence-linked context.',
    },
    {
        q: 'Why should FAQ answers be visible in initial HTML instead of hidden behind interaction?',
        a: 'Answer engines and crawl layers score what they can reliably extract from rendered HTML. If key answers only appear after interaction, citation probability can drop because the evidence path is weaker or inconsistent across crawlers. AiVIS Cite Ledger therefore recommends extraction-ready FAQ answers in initial render output with schema alignment to improve reproducibility and trust.',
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
        name: 'AiVIS Cite Ledger',
        alternateName: 'AiVIS Cite Ledger',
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
        name: 'AiVIS Cite Ledger',
        alternateName: 'AiVIS Cite Ledger',
        url: 'https://aivis.biz',
        image: `${BASE_URL}/aivis-logo.png`,
        description:
            'AiVIS Cite Ledger audits whether AI answer engines including ChatGPT, Perplexity AI, Google AI Overviews, and Claude can extract, resolve, trust, and cite your website. Every score is tied to live on-page evidence through CITE LEDGER and the BRAG zero-hallucination gate, then mapped to prioritized fixes across content structure, entity consistency, schema, metadata, and AI readability.',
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
        buildWebSiteSchema('AiVIS Cite Ledger | AI Citation Readiness Audit - CITE LEDGER Score'),
        homepageWebApplicationSchema,
        homepageSoftwareApplicationSchema,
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

