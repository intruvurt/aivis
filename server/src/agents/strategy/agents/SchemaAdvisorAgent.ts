/**
 * SchemaAdvisorAgent
 *
 * Analyzes the page's existing schema markup against its actual content,
 * then recommends the optimal schema type(s) with confidence, reasoning,
 * and a ready-to-paste JSON-LD implementation.
 *
 * Output example:
 *   Recommended: FAQPage (96% confidence)
 *   Why: 14 detected Q/A pairs, 0 FAQ schema present
 *   Why not BlogPosting: 91% factual answer content, 9% narrative
 *   Expected AI benefit: HIGH — FAQPage is preferred for citation by Claude + Perplexity
 */

import { StrategyAgent } from '../StrategyAgent.js';
import type { AgentContext, AgentResult, AgentFinding, AgentRecommendation } from '@aivis/shared-types';

// Schema types and their detection signals
interface SchemaCandidate {
    type: string;
    score: number;
    reasons: string[];
    aiBenefit: 'HIGH' | 'MEDIUM' | 'LOW';
    effortMinutes: number;
    jsonLdTemplate: (signals: PageSignals) => Record<string, unknown>;
}

interface PageSignals {
    faqCount: number;
    hasHowToSteps: boolean;
    hasRecipe: boolean;
    hasProduct: boolean;
    hasSoftwareApp: boolean;
    isOrganizationPage: boolean;
    isArticle: boolean;
    hasReview: boolean;
    hasBreadcrumb: boolean;
    qaRatio: number;         // ratio of Q/A structure vs narrative
    currentTypes: string[];
    title: string;
    url: string;
    entity: string;
    h1: string;
}

// ─── Schema candidate definitions ─────────────────────────────────────────────

const SCHEMA_CANDIDATES: SchemaCandidate[] = [
    {
        type: 'FAQPage',
        score: 0,
        reasons: [],
        aiBenefit: 'HIGH',
        effortMinutes: 5,
        jsonLdTemplate: (s) => ({
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            'mainEntity': Array.from({ length: Math.min(s.faqCount, 5) }, (_, i) => ({
                '@type': 'Question',
                'name': `[Insert question ${i + 1}]`,
                'acceptedAnswer': { '@type': 'Answer', 'text': `[Insert answer ${i + 1}]` },
            })),
        }),
    },
    {
        type: 'HowTo',
        score: 0,
        reasons: [],
        aiBenefit: 'HIGH',
        effortMinutes: 10,
        jsonLdTemplate: (s) => ({
            '@context': 'https://schema.org',
            '@type': 'HowTo',
            'name': s.h1 || s.title || `How to [task]`,
            'step': [
                { '@type': 'HowToStep', 'name': 'Step 1', 'text': '[Step description]' },
                { '@type': 'HowToStep', 'name': 'Step 2', 'text': '[Step description]' },
            ],
        }),
    },
    {
        type: 'Article',
        score: 0,
        reasons: [],
        aiBenefit: 'MEDIUM',
        effortMinutes: 3,
        jsonLdTemplate: (s) => ({
            '@context': 'https://schema.org',
            '@type': 'Article',
            'headline': s.title || s.h1,
            'author': { '@type': 'Organization', 'name': s.entity },
            'datePublished': new Date().toISOString().split('T')[0],
        }),
    },
    {
        type: 'SoftwareApplication',
        score: 0,
        reasons: [],
        aiBenefit: 'HIGH',
        effortMinutes: 8,
        jsonLdTemplate: (s) => ({
            '@context': 'https://schema.org',
            '@type': 'SoftwareApplication',
            'name': s.entity,
            'applicationCategory': 'WebApplication',
            'operatingSystem': 'Web',
            'url': s.url,
            'offers': { '@type': 'Offer', 'price': '0', 'priceCurrency': 'USD' },
        }),
    },
    {
        type: 'Organization',
        score: 0,
        reasons: [],
        aiBenefit: 'HIGH',
        effortMinutes: 10,
        jsonLdTemplate: (s) => ({
            '@context': 'https://schema.org',
            '@type': 'Organization',
            'name': s.entity,
            'url': s.url,
            'sameAs': [],
            'contactPoint': { '@type': 'ContactPoint', 'contactType': 'customer service' },
        }),
    },
    {
        type: 'Product',
        score: 0,
        reasons: [],
        aiBenefit: 'MEDIUM',
        effortMinutes: 12,
        jsonLdTemplate: (s) => ({
            '@context': 'https://schema.org',
            '@type': 'Product',
            'name': s.entity,
            'url': s.url,
        }),
    },
];

// ─── Agent ────────────────────────────────────────────────────────────────────

export class SchemaAdvisorAgent extends StrategyAgent {
    readonly id = 'schema';
    readonly name = 'Schema Strategy Advisor';
    readonly description = 'Recommends optimal schema markup based on content analysis with confidence scoring and ready-to-paste JSON-LD';
    readonly minimumTier = 'observer';

    protected async execute(ctx: AgentContext): Promise<Omit<AgentResult, 'agentId' | 'agentName' | 'url' | 'executedAt' | 'durationMs'>> {
        const { structure, schema, signals, page, extraction } = ctx.content;
        const bodyText = extraction.bodyText;

        // ── Derive page signals ───────────────────────────────────────────────
        const faqCount = structure.faqs.length;
        const hasHowToSteps = structure.hasStepList && /\b(how to|steps to|guide to)\b/i.test(bodyText.slice(0, 500));
        const hasSoftwareApp = /\b(app|software|saas|api|platform|dashboard|tool|integration)\b/i.test(bodyText.slice(0, 800));
        const isOrganizationPage = /\b(about us|company|team|mission|founded|headquarters)\b/i.test(bodyText.slice(0, 600));
        const hasProduct = /\b(buy|add to cart|pricing|purchase|checkout|subscription)\b/i.test(bodyText);
        const hasReview = /\b(stars?|rated|review|testimonial|rating)\b/i.test(bodyText);
        const isArticle = extraction.wordCount > 400 && structure.h2s.length >= 2 && !faqCount;
        const hasBreadcrumb = bodyText.includes('BreadcrumbList') || schema.types.includes('BreadcrumbList');
        const qaRatio = faqCount > 0 ? Math.min(1, faqCount / 5) : 0;

        const ps: PageSignals = {
            faqCount,
            hasHowToSteps,
            hasRecipe: /\b(ingredients?|tablespoon|teaspoon|preheat|bake|simmer)\b/i.test(bodyText),
            hasProduct,
            hasSoftwareApp,
            isOrganizationPage,
            isArticle,
            hasReview,
            hasBreadcrumb,
            qaRatio,
            currentTypes: schema.types,
            title: page.title ?? '',
            url: page.url,
            entity: signals.primaryEntity,
            h1: structure.h1s[0] ?? '',
        };

        // ── Score each candidate ──────────────────────────────────────────────
        const scored = SCHEMA_CANDIDATES.map(c => ({ ...c, reasons: [] as string[], score: 0 }));

        for (const c of scored) {
            switch (c.type) {
                case 'FAQPage': {
                    if (faqCount >= 3) { c.score += 0.50; c.reasons.push(`${faqCount} Q/A pairs detected`); }
                    if (faqCount >= 6) { c.score += 0.20; c.reasons.push('6+ FAQs — strong FAQPage signal'); }
                    if (!schema.types.includes('FAQPage')) { c.score += 0.10; c.reasons.push('FAQPage not yet implemented'); }
                    if (structure.signalRatio > 0.6) { c.score += 0.10; c.reasons.push(`High signal ratio (${Math.round(structure.signalRatio * 100)}%)`); }
                    break;
                }
                case 'HowTo': {
                    if (hasHowToSteps) { c.score += 0.50; c.reasons.push('Step-by-step structure detected'); }
                    if (/\b(how to|steps to|guide to)\b/i.test(ps.title)) { c.score += 0.25; c.reasons.push('Title matches HowTo pattern'); }
                    break;
                }
                case 'SoftwareApplication': {
                    if (hasSoftwareApp) { c.score += 0.40; c.reasons.push('SaaS/app signals in content'); }
                    if (signals.businessCategory && /saas|software|tool|platform/i.test(signals.businessCategory)) {
                        c.score += 0.30; c.reasons.push('Business category: SaaS');
                    }
                    if (!schema.types.includes('SoftwareApplication')) { c.score += 0.15; c.reasons.push('SoftwareApplication not yet implemented'); }
                    break;
                }
                case 'Organization': {
                    if (isOrganizationPage) { c.score += 0.45; c.reasons.push('Organization/About page signals'); }
                    if (!schema.types.includes('Organization')) { c.score += 0.20; c.reasons.push('Organization schema missing (trust signal)'); }
                    if (schema.jsonLd.some(b => b['sameAs'])) { c.score -= 0.10; } // already has it
                    break;
                }
                case 'Article': {
                    if (isArticle) { c.score += 0.35; c.reasons.push('Long-form content structure'); }
                    if (extraction.wordCount > 800) { c.score += 0.15; c.reasons.push(`${extraction.wordCount}+ words`); }
                    break;
                }
                case 'Product': {
                    if (hasProduct) { c.score += 0.50; c.reasons.push('Pricing/purchase signals detected'); }
                    break;
                }
            }

            // Penalty: already implemented at high fidelity
            if (schema.types.includes(c.type)) {
                c.score = Math.max(0, c.score - 0.35);
                c.reasons.push('Already implemented (verify completeness)');
            }
        }

        const ranked = scored.filter(c => c.score > 0.15).sort((a, b) => b.score - a.score);
        const top = ranked[0];
        const alternatives = ranked.slice(1, 3);

        // ── Why-not reasoning for existing schemas ────────────────────────────
        const whyNot: Record<string, string> = {};
        for (const t of schema.types) {
            if (!ranked.find(c => c.type === t)) {
                if (t === 'BlogPosting') whyNot[t] = `${Math.round(structure.signalRatio * 100)}% factual answer content, ${Math.round(structure.marketingRatio * 100)}% promotional — Article or FAQPage is more accurate`;
                else whyNot[t] = 'Content signals point to a more specific schema type';
            }
        }

        // ── Findings ──────────────────────────────────────────────────────────
        const findings: AgentFinding[] = [];

        if (schema.types.length === 0) {
            findings.push(this.makeFinding('gap', 'No JSON-LD schema detected', 'Zero structured data — AI models have no machine-readable context for this page', { confidence: 0.99 }));
        } else {
            findings.push(this.makeFinding('strength', `${schema.types.length} schema type(s) present`, `Found: ${schema.types.join(', ')}`, { confidence: 0.95 }));
        }

        if (faqCount >= 3 && !schema.types.includes('FAQPage')) {
            findings.push(this.makeFinding('opportunity', `${faqCount} FAQ pairs detected — no FAQPage schema`, 'FAQPage is the #1 schema type cited in AI answer engines for Q/A content', { confidence: 0.97 }));
        }

        if (structure.boilerplateRatio > 0.5) {
            findings.push(this.makeFinding('risk', `High boilerplate ratio (${Math.round(structure.boilerplateRatio * 100)}%)`, 'More than half the page is nav/footer/CTA — schema alone will not fix low AI signal extraction', { confidence: 0.88 }));
        }

        if (!hasBreadcrumb) {
            findings.push(this.makeFinding('opportunity', 'BreadcrumbList schema missing', 'Breadcrumbs improve entity disambiguation and page context for AI models', { confidence: 0.82 }));
        }

        // ── Recommendations ───────────────────────────────────────────────────
        const recs: AgentRecommendation[] = [];

        if (top) {
            const alreadyHas = schema.types.includes(top.type);
            recs.push(this.makeRecommendation(
                top.type.toLowerCase(),
                alreadyHas ? `Audit and complete existing ${top.type} schema` : `Add ${top.type} schema`,
                alreadyHas
                    ? `${top.type} is present but may be incomplete. Verify all required properties.`
                    : `${top.reasons.join('. ')}. ${top.aiBenefit === 'HIGH' ? 'AI models strongly prefer this schema type for citation.' : ''}`,
                {
                    impact: alreadyHas ? 6 : top.type === 'FAQPage' ? 14 : top.type === 'SoftwareApplication' ? 11 : 8,
                    effort: top.effortMinutes,
                    confidence: Math.min(0.98, top.score),
                    evidence: `Content analysis: ${top.reasons.join('; ')}`,
                    priority: 1,
                    implementation: JSON.stringify(top.jsonLdTemplate(ps), null, 2),
                },
            ));
        }

        if (!hasBreadcrumb) {
            recs.push(this.makeRecommendation(
                'breadcrumb',
                'Add BreadcrumbList schema',
                'BreadcrumbList helps AI models understand page hierarchy and entity context',
                {
                    impact: 4,
                    effort: 3,
                    confidence: 0.85,
                    evidence: 'BreadcrumbList absence confirmed; entity disambiguation benefit is consistent across AI models',
                    priority: 2,
                    implementation: JSON.stringify({
                        '@context': 'https://schema.org',
                        '@type': 'BreadcrumbList',
                        'itemListElement': [
                            { '@type': 'ListItem', 'position': 1, 'name': 'Home', 'item': `${new URL(page.url).origin}/` },
                            { '@type': 'ListItem', 'position': 2, 'name': page.title ?? '', 'item': page.url },
                        ],
                    }, null, 2),
                },
            ));
        }

        // ── Forecast ──────────────────────────────────────────────────────────
        const currentSchemaScore = schema.types.length > 0 ? 60 : 20;
        const projectedGain = top && !schema.types.includes(top.type) ? (top.type === 'FAQPage' ? 18 : top.type === 'SoftwareApplication' ? 14 : 9) : 5;

        return {
            findings,
            recommendations: recs,
            forecast: this.makeForecast(
                currentSchemaScore,
                Math.min(100, currentSchemaScore + projectedGain),
                top ? Math.min(0.95, top.score + 0.1) : 0.7,
                { citationGain: top?.type === 'FAQPage' ? 0.18 : 0.09, answerabilityGain: 0.11 },
            ),
            data: {
                currentSchemas: schema.types,
                recommendedSchema: top?.type ?? null,
                recommendedConfidence: top ? Math.min(0.98, top.score) : null,
                why: top?.reasons ?? [],
                whyNot,
                alternatives: alternatives.map(a => ({
                    type: a.type,
                    confidence: Math.min(0.98, a.score),
                    aiBenefit: a.aiBenefit,
                })),
                faqCount,
                boilerplateRatio: structure.boilerplateRatio,
                signalRatio: structure.signalRatio,
                expectedAiBenefit: top?.aiBenefit ?? 'LOW',
            },
            confidence: top ? Math.min(0.97, top.score + 0.15) : 0.6,
        };
    }
}
