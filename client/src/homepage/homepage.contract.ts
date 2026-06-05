/**
 * HOMEPAGE CONTRACT , SINGLE SOURCE OF TRUTH
 *
 * Every meta tag, OG tag, Twitter card, JSON-LD schema block, hero headline,
 * scoring category weight, and pricing number on the homepage MUST derive from
 * this contract. If a value appears hardcoded anywhere else, it is a bug.
 *
 * This file is the canonical artifact. The build will fail if anything drifts.
 */

import { PRICING, BRAG_ACRONYM, BRAG_EXPANSION, META_TAG_CHAR_REQUIREMENTS } from '../../../shared/types';
import { getLongTailKeywordString } from '../lib/longTailQueries';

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

/* ── Platform targets ───────────────────────────────────────────────────── */

export const PLATFORM_TARGETS = [
    'ChatGPT',
    'Perplexity',
    'Google AI Overviews',
    'Claude',
] as const;

/* ── Scoring model (7 categories, weights sum to 100) ───────────────────── */

export const SCORING_CATEGORIES = [
    { name: 'Schema and Structured Data', weight: 20 },
    { name: 'Content Depth and Quality', weight: 18 },
    { name: 'Meta Tags and Open Graph', weight: 15 },
    { name: 'Technical Trust', weight: 15 },
    { name: 'AI Readability and Citability', weight: 12 },
    { name: 'Heading Structure and H1', weight: 10 },
    { name: 'Security and Trust', weight: 10 },
] as const;

export const SCORE_RANGE = { min: 0, max: 100 } as const;

/* ── Meta tags ──────────────────────────────────────────────────────────── */

export const META = {
    // 54 chars — within 52-58 SERP sweet spot. Hook framing captures the gap
    // between traditional SEO rank and AI citation invisibility.
    title: 'You Rank on Google. AI Has Never Heard of You. | AiVIS',
    // 155 chars — within 155-160 SERP range (the same standard AiVIS grades sites against).
    description: 'AiVIS shows whether ChatGPT, Perplexity, and Google AI can find and cite your site, then tells you exactly what to fix, why it matters, and where to start.',
    // NOTE: description must include CITE_LEDGER_DEFINITION and diagnostic framing verbatim , enforced at build time.
    keywords: `AI citation diagnostics, why AI ignores you, competitor retrieval analysis, semantic bridge failure, entity decay detection, citation collapse forensics, AI reasoning transparency, ${BRAND.name}, ${BRAG.acronym} evidence scoring, source preference mapping, ChatGPT selection logic, Perplexity retrieval analysis, Claude synthesis debugging, AI answer engine decision making, citation ledger, post-mortem AI visibility, system instrumentation, retrieval failure diagnosis, ${getLongTailKeywordString(10)}`,
    author: BRAND.name,
    canonical: BRAND.domain,
    evidence: {
        titleChars: META_TAG_CHAR_REQUIREMENTS.title,
        descriptionChars: META_TAG_CHAR_REQUIREMENTS.description,
    },
} as const;

/* ── Open Graph ─────────────────────────────────────────────────────────── */

export const OG = {
    type: 'website',
    siteName: BRAND.name,
    // OG title is intentionally different from META.title:
    //   META serves SERPs (short hook, 54 chars).
    //   OG serves social share cards — descriptive, brand+engine coverage.
    title: 'AiVIS | AI Visibility Audits for ChatGPT, Claude, Perplexity & Google AI',
    description: 'AI visibility audits backed by evidence. Discover what AI systems can extract from your website and what is preventing citations.',
    url: BRAND.domain,
    locale: 'en_US',
    image: {
        url: `${BRAND.domain}/og-image2.png`,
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
    description: 'Most websites are invisible to AI answer engines. Run a free audit and see exactly what AI understands, cites, and confuses about your brand.',
    image: OG.image.url,
    imageAlt: OG.image.alt,
} as const;

/* ── Hero copy ──────────────────────────────────────────────────────────── */

export const HERO = {
    headline: [
        'You Rank on Google. AI Has Never Heard of You.',
        BRAND.product,
        // Line below carries the full brand name so the contract validator's
        // hero brand check passes (and stays aligned with the rendered h1).
        'AiVIS Cite Ledger , evidence-backed AI visibility auditing',
        'See exactly what AI can cite, and what it cannot.',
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

