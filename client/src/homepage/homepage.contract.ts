/**
 * HOMEPAGE CONTRACT, SINGLE SOURCE OF TRUTH
 *
 * Every meta tag, OG tag, Twitter card, JSON-LD schema block, hero headline,
 * scoring category weight, and pricing number on the homepage MUST derive from
 * this contract. If a value appears hardcoded anywhere else, it is a bug.
 *
 * This file is the canonical artifact. The build will fail if anything drifts.
 */

import { PRICING, BRAG_ACRONYM, BRAG_EXPANSION, META_TAG_CHAR_REQUIREMENTS, CANONICAL_DIMENSION_META } from '@aivis/shared-types';
import { getLongTailKeywordString } from '../lib/longTailQueries.js';

/* ── Brand identity ─────────────────────────────────────────────────────── */

export const BRAND = {
    name: 'AiVIS Cite Ledger',
    product: 'CITE LEDGER',
    domain: 'https://aivis.biz',
    tagline: 'Know If AI Can Actually Cite Your Website',
    secondaryTagline: 'Survive the answers, evidence-backed AI citation readiness auditing',
    slogan: 'AiVIS Cite Ledger audits whether ChatGPT, Perplexity, Google AI Overviews, and Claude can extract, trust, and cite your website using CITE LEDGER evidence trails.',
    author: {
        name: 'Ryan Mason',
        email: 'founder@aivis.biz',
        twitter: 'https://twitter.com/aivis_biz',
        tiktok: 'https://www.tiktok.com/@aivis_citeledger',
        linkedin: 'https://www.linkedin.com/in/web4aidev/',
        github: 'https://github.com/dobleduche',
        medium: 'https://aivis.biz/blogs/',
        reddit: 'https://www.reddit.com/user/intruvurt/',
        substack: 'https://dobleduche.substack.com/',
        producthunt: 'https://www.producthunt.com/@intruvurt'
    },
} as const;

/* ── CITE LEDGER canonical definition ───────────────────────────────────── */

export const CITE_LEDGER_DEFINITION =
    'AiVIS.biz runs a premium core built Citation Ledger(evidence-backed record of what helps with being cited/sourced and what doesnt, and all locked in evidence registry for continued platform-to-user remediation use for fixes) and is only a part of the quad-pipeline infra, it\'s the source that feeds a valuable real life raw casestudies and AI visibility benchmarking audits results or issues that are stamped with BRAG real evidence IDs, validated and stored in a locked, unique dataset that ties every successful audit findings to stable on-page evidence. This deterministic and intentionally raw ecosystem, ensures transparency and accountability in AI citation readiness. Real evidence and repo connection, we now have the automated confidence to remediate the exact areas need to be touched and pull request submitted. Closed loop.' as const;

/* ── BRAG (re-exported from shared for colocation) ──────────────────────── */

export const BRAG = {
    acronym: BRAG_ACRONYM,
    expansion: BRAG_EXPANSION,
    repo: 'https://github.com/dobleduche/brag',
} as const;

/* ── Keyword cluster map (canonical clusters for pages / SEO) ───────────── */
export const KEYWORD_CLUSTER_MAP = {
    aiCitationDiagnostics: [
        'AI citation diagnostics',
        'AI citation visibility audit',
        'AI answer engine visibility report',
        'AI citation readiness checker',
        'AI source attribution analysis',
        'AI visibility scoring',
        'AI citation tracking',
        'AI search visibility audit',
    ],

    whyAiIgnoresYourSite: [
        'Why AI ignores your website',
        'Why my site is not cited by ChatGPT',
        'Why Perplexity ignores my website',
        'Why Google AI does not mention my brand',
        'Why my brand is missing from AI answers',
        'How to fix AI citation gaps',
        'How to improve AI search visibility',
    ],

    competitorRetrievalAnalysis: [
        'Competitor citation comparison',
        'Competitor content retrieval analysis',
        'Why competitors appear instead of my brand',
        'Compare my site against competitors in AI answers',
        'AI competitor mention tracking',
        'Who AI cites for my topic',
    ],

    semanticBridgeEntityIssues: [
        'Semantic bridge failure',
        'Entity recognition for AI visibility',
        'Entity score decay detection',
        'Brand entity extraction',
        'Entity alignment for AI answers',
        'Citation gap by entity',
        'Brand mention consistency',
    ],

    platformSpecificDebugging: [
        'ChatGPT citation logic',
        'Perplexity retrieval analysis',
        'Claude synthesis debugging',
        'Google AI citation behavior',
        'AI answer engine decision making',
        'Cross-platform AI visibility tracking',
    ],

    aeoGeoReporting: [
        'AEO scoring',
        'AI visibility report',
        'Answer engine optimization audit',
        'GEO keyword clustering',
        'AI brand visibility report',
        'AI prompt tracking',
        'AI visibility dashboard',
    ],
} as const;

/* ── Platform targets ───────────────────────────────────────────────────── */

export const PLATFORM_TARGETS = [
    'ChatGPT',
    'Perplexity',
    'Google AI Overviews',
    'Claude',
] as const;

/* ── Scoring model (10 families, avs-v3 canonical weights sum to 100) ───── */

export const SCORING_CATEGORIES = CANONICAL_DIMENSION_META.map((m) => ({ name: m.label, weight: m.weight }));

export const SCORE_RANGE = { min: 0, max: 100 } as const;

/* ── Meta tags ──────────────────────────────────────────────────────────── */

export const META = {
    // Title optimized for CTR + clarity
    title: 'AiVIS Cite Ledger: AI Citation Audit Tool for Websites',
    // 159 chars — within 155-160 SERP range (the same standard AiVIS grades sites against).
    description: 'AiVIS Cite Ledger shows if ChatGPT, Perplexity, and Google AI can find and cite your site, then tells you what to fix, why it matters, and where to start next.',
    // NOTE: description must include CITE_LEDGER_DEFINITION and diagnostic framing verbatim, enforced at build time.
    keywords: `AI citation diagnostics, Why AI ignores your website, Competitor content retrieval analysis, Semantic bridge failure, ChatGPT citation logic, AEO scoring, AI visibility dashboard, ${getLongTailKeywordString(10)}`,
    author: BRAND.name,
    canonical: `${BRAND.domain}/`,
    evidence: {
        titleChars: META_TAG_CHAR_REQUIREMENTS.title,
        descriptionChars: META_TAG_CHAR_REQUIREMENTS.description,
    },
} as const;

/* ── Open Graph ─────────────────────────────────────────────────────────── */

export const OG = {
    type: 'website',
    siteName: BRAND.name,
    // OG title aligned with META title for consistency across channels
    title: 'AiVIS Cite Ledger: AI Citation Audit Tool',
    description: 'Audit whether ChatGPT, Perplexity, Claude, and Google AI can cite your website. Get a score and exact fixes to improve your AI visibility.',
    url: `${BRAND.domain}/`,
    locale: 'en_US',
    image: {
        url: `${BRAND.domain}/og-image.png`,
        type: 'image/png',
        width: 1200,
        height: 630,
        alt: 'AiVIS.biz citation audit showing a 0-to-100 visibility score, seven category grades, and evidence-linked fixes for ChatGPT, Perplexity, Claude, and Google AI based on your actual live page',
    },
} as const;

/* ── Twitter Card ───────────────────────────────────────────────────────── */

export const TWITTER = {
    card: 'summary_large_image',
    site: BRAND.author.twitter,
    creator: BRAND.author.twitter,
    // Twitter cards = social context, match OG for share consistency.
    title: OG.title,
    description: 'Audit whether ChatGPT, Perplexity, Claude, and Google AI can cite your website. Get a score and exact fixes to improve your AI visibility.',
    image: OG.image.url,
    imageAlt: OG.image.alt,
} as const;

/* ── Hero copy ──────────────────────────────────────────────────────────── */

export const HERO = {
    headline: [
        'AiVIS Cite Ledger',
        // Primary H1: clear product identity aligned with title/OG
        'Audit Whether AI Systems Cite Your Website',
        BRAND.product,
        // Full brand name for validator alignment
        'Evidence-backed AI citation readiness scores',
    ] as const,
    subHeadline:
        'Find out whether ChatGPT, Claude, Perplexity, and Google AI can actually understand and cite your website — then fix exactly what is stopping them.',
    description:
        'The audit scores content depth, schema, metadata, and AI readability against live page evidence, then prioritizes the fixes most likely to improve citation readiness.',
    ctaText: 'Run your free audit',
    inputPlaceholder: 'yourdomain.com',
} as const;

/* ── Tier pricing snapshot (derived from shared PRICING) ────────────────── */

export function getTierSnapshot() {
    return {
        observer: { name: PRICING.observer.name, price: PRICING.observer.billing.monthly, scans: PRICING.observer.limits.scans },
        starter: { name: PRICING.starter.name, price: PRICING.starter.billing.monthly, scans: PRICING.starter.limits.scans },
        alignment: { name: PRICING.alignment.name, price: PRICING.alignment.billing.monthly, scans: PRICING.alignment.limits.scans },
        signal: { name: PRICING.signal.name, price: PRICING.signal.billing.monthly, scans: PRICING.signal.limits.scans },
        scorefix: { name: PRICING.scorefix.name, price: PRICING.scorefix.billing.monthly, credits: PRICING.scorefix.credits },
    } as const;
}

/* ── Aggregate contract object ──────────────────────────────────────────── */

export const HOMEPAGE_CONTRACT = {
    brand: BRAND,
    citeLedgerDefinition: CITE_LEDGER_DEFINITION,
    brag: BRAG,
    platformTargets: PLATFORM_TARGETS,
    scoringCategories: SCORING_CATEGORIES,
    scoreRange: SCORE_RANGE,
    meta: META,
    og: OG,
    twitter: TWITTER,
    hero: HERO,
    getTierSnapshot,
} as const;

