/**
 * IntentAlignmentAgent
 *
 * Detects the mismatch between what a user querying this page expects
 * and what the page actually delivers — the #1 reason AI models skip pages.
 *
 * Output example:
 *   Query intent:  Informational (user wants to learn)
 *   Page intent:   Commercial (page wants to sell)
 *   Alignment:     41%
 *   Primary gap:   "Title promises explanation, page becomes sales copy at paragraph 2"
 *   Recommendation: "Split educational and sales content; add dedicated /what-is-X page"
 */

import { StrategyAgent } from '../StrategyAgent.js';
import type { AgentContext, AgentResult, AgentFinding, AgentRecommendation } from '@aivis/shared-types';

type PageIntentType = 'informational' | 'commercial' | 'navigational' | 'transactional' | 'mixed';
type QueryIntentType = 'informational' | 'commercial' | 'transactional' | 'navigational';

interface IntentSignals {
    type: PageIntentType;
    confidence: number;
    signals: string[];
}

// ─── Intent classifiers ───────────────────────────────────────────────────────

const INFORMATIONAL_SIGNALS = [
    /\b(what is|how (to|does)|why (does|is|are)|when (to|should)|guide to|overview of|introduction to|explained|understanding)\b/i,
    /\b(definition|concept|meaning|learn about|tutorial|best practices|tips for|examples of)\b/i,
];
const COMMERCIAL_SIGNALS = [
    /\b(pricing|plan|enterprise|free trial|get started|sign up|compare|vs\.?|alternative|features)\b/gi,
    /\b(per month|per year|seat|license|subscription|upgrade|pro plan|business plan)\b/gi,
];
const TRANSACTIONAL_SIGNALS = [
    /\b(buy|purchase|add to cart|checkout|order now|get quote|book now|shop)\b/gi,
];
const NAVIGATIONAL_SIGNALS = [
    /\b(login|sign in|dashboard|my account|settings|profile|support|contact)\b/gi,
];

function classifyPageIntent(bodyText: string, title: string, h1: string): IntentSignals {
    const text = `${title} ${h1} ${bodyText.slice(0, 1500)}`;
    const scores = {
        informational: INFORMATIONAL_SIGNALS.reduce((n, re) => n + (text.match(re) ?? []).length, 0),
        commercial: COMMERCIAL_SIGNALS.reduce((n, re) => n + (text.match(re) ?? []).length, 0),
        transactional: TRANSACTIONAL_SIGNALS.reduce((n, re) => n + (text.match(re) ?? []).length, 0),
        navigational: NAVIGATIONAL_SIGNALS.reduce((n, re) => n + (text.match(re) ?? []).length, 0),
    };

    const total = Object.values(scores).reduce((a, b) => a + b, 0) || 1;
    const dominant = (Object.entries(scores).sort((a, b) => b[1] - a[1])[0]) as [PageIntentType, number];
    const dominantRatio = dominant[1] / total;

    const signals: string[] = [];
    if (scores.commercial > 2) signals.push(`${scores.commercial} commercial signals (pricing, plans, CTAs)`);
    if (scores.informational > 2) signals.push(`${scores.informational} informational signals (how-to, definitions, guides)`);
    if (scores.transactional > 0) signals.push(`${scores.transactional} transactional signals (buy, checkout)`);

    const isMixed = dominantRatio < 0.55 && total > 5;

    return {
        type: isMixed ? 'mixed' : dominant[0],
        confidence: isMixed ? 0.60 : Math.min(0.95, 0.50 + dominantRatio * 0.45),
        signals,
    };
}

function classifyQueryIntent(title: string, h1: string, metaDesc: string | null): QueryIntentType {
    const text = `${title} ${h1} ${metaDesc ?? ''}`.toLowerCase();

    if (INFORMATIONAL_SIGNALS.some(re => re.test(text))) return 'informational';
    if (TRANSACTIONAL_SIGNALS.some(re => re.test(text))) return 'transactional';
    if (COMMERCIAL_SIGNALS.some(re => re.test(text))) return 'commercial';
    return 'navigational';
}

function computeAlignment(queryIntent: QueryIntentType, pageIntent: IntentSignals): number {
    if (pageIntent.type === 'mixed') return 0.50;
    if (queryIntent === pageIntent.type) return Math.min(0.95, 0.75 + pageIntent.confidence * 0.20);

    const matrix: Record<QueryIntentType, Partial<Record<PageIntentType, number>>> = {
        informational: { commercial: 0.30, transactional: 0.15, navigational: 0.40 },
        commercial:    { informational: 0.55, transactional: 0.65, navigational: 0.35 },
        transactional: { commercial: 0.70, informational: 0.25, navigational: 0.20 },
        navigational:  { informational: 0.60, commercial: 0.50, transactional: 0.45 },
    };

    return matrix[queryIntent][pageIntent.type] ?? 0.40;
}

// ─── Agent ────────────────────────────────────────────────────────────────────

export class IntentAlignmentAgent extends StrategyAgent {
    readonly id = 'intent';
    readonly name = 'Intent Alignment Advisor';
    readonly description = 'Detects mismatch between query intent and page delivery — the most common cause of AI model skipping';
    readonly minimumTier = 'observer';

    protected async execute(ctx: AgentContext): Promise<Omit<AgentResult, 'agentId' | 'agentName' | 'url' | 'executedAt' | 'durationMs'>> {
        const { structure, extraction, page, signals } = ctx.content;

        const title = page.title ?? '';
        const h1 = structure.h1s[0] ?? '';
        const body = extraction.bodyText;

        const pageIntent = classifyPageIntent(body, title, h1);
        const queryIntent = classifyQueryIntent(title, h1, page.metaDescription);
        const alignment = computeAlignment(queryIntent, pageIntent);
        const alignmentPct = Math.round(alignment * 100);

        // ── Gap detection ─────────────────────────────────────────────────────
        const gaps: string[] = [];
        let primaryGap = '';

        if (queryIntent === 'informational' && (pageIntent.type === 'commercial' || pageIntent.type === 'transactional')) {
            primaryGap = 'Title/headline promises information; page delivers sales content';
            gaps.push('Educational content is buried behind promotional sections');
            gaps.push('No clear definition or explanation in the first visible section');
            gaps.push('Missing dedicated informational content section');
        }

        if (queryIntent === 'commercial' && pageIntent.type === 'informational') {
            primaryGap = 'User expects product/pricing clarity; page only provides education without conversion path';
            gaps.push('Missing pricing or comparison section');
            gaps.push('No clear CTA for users ready to evaluate or purchase');
        }

        if (pageIntent.type === 'mixed') {
            primaryGap = 'Page intent is unclear — informational and commercial content are interleaved';
            gaps.push('Interleaved promotion and education reduces extractability');
            gaps.push('AI models cannot determine the authoritative section of the page');
        }

        // Content-position mismatch: promotional content appears before the answer
        const firstSectionText = body.slice(0, 400);
        const promotionalInFirstSection = COMMERCIAL_SIGNALS.reduce((n, re) => n + (firstSectionText.match(re) ?? []).length, 0);
        if (promotionalInFirstSection > 2) {
            gaps.push(`${promotionalInFirstSection} promotional signals in the first 400 characters — answer is not first`);
        }

        // Heading/body mismatch
        const headingIntentWords = structure.h2s.filter(h => INFORMATIONAL_SIGNALS.some(re => re.test(h))).length;
        const bodyIsCommercial = pageIntent.type === 'commercial' || pageIntent.type === 'transactional';
        if (headingIntentWords > 2 && bodyIsCommercial) {
            gaps.push('Section headings promise explanations but body text is promotional');
        }

        // ── Findings ──────────────────────────────────────────────────────────
        const findings: AgentFinding[] = [];

        if (alignmentPct < 50) {
            findings.push(this.makeFinding('gap',
                `Intent mismatch: ${queryIntent} query → ${pageIntent.type} page (${alignmentPct}% alignment)`,
                primaryGap || `AI models expect ${queryIntent} content; this page delivers ${pageIntent.type} content`,
                { value: alignmentPct, confidence: Math.min(0.95, pageIntent.confidence) }));
        } else if (alignmentPct >= 80) {
            findings.push(this.makeFinding('strength',
                `Strong intent alignment (${alignmentPct}%)`,
                `Query intent (${queryIntent}) matches page delivery (${pageIntent.type})`,
                { confidence: pageIntent.confidence }));
        } else {
            findings.push(this.makeFinding('opportunity',
                `Moderate intent alignment (${alignmentPct}%) — improvable`,
                primaryGap || 'Minor gaps between what users expect and what the page delivers',
                { value: alignmentPct, confidence: 0.78 }));
        }

        for (const gap of gaps.slice(0, 4)) {
            findings.push(this.makeFinding('gap', gap, '', { confidence: 0.75 }));
        }

        // ── Recommendations ───────────────────────────────────────────────────
        const recs: AgentRecommendation[] = [];

        if (queryIntent === 'informational' && pageIntent.type !== 'informational') {
            recs.push(this.makeRecommendation(
                'split-content',
                `Create a dedicated "What is ${signals.primaryEntity}?" informational page`,
                'Separate the educational content from the commercial/conversion content. AI models cite standalone informational pages at 3× the rate of mixed-intent pages.',
                {
                    impact: 16,
                    effort: 60,
                    confidence: 0.89,
                    evidence: `Query intent: informational. Page intent: ${pageIntent.type} (${Math.round(pageIntent.confidence * 100)}% confidence). Alignment: ${alignmentPct}%`,
                    priority: 1,
                },
            ));
        }

        if (promotionalInFirstSection > 2) {
            recs.push(this.makeRecommendation(
                'reorder-content',
                'Move answer/definition before any promotional content',
                'Place the direct answer to the primary query within the first 150 words. All CTAs and promotional sections should follow the informational content.',
                {
                    impact: 11,
                    effort: 20,
                    confidence: 0.85,
                    evidence: `${promotionalInFirstSection} promotional signals detected in the first 400 characters — answer is not leading`,
                    priority: 2,
                },
            ));
        }

        if (pageIntent.type === 'mixed') {
            recs.push(this.makeRecommendation(
                'clarify-intent',
                'Restructure page into clear sections: Learn → Evaluate → Act',
                'Use H2s to segment the page: "What is X" (informational) → "Why X" (evaluative) → "Get started" (transactional). This creates extractable zones AI models can target independently.',
                {
                    impact: 9,
                    effort: 45,
                    confidence: 0.80,
                    evidence: 'Mixed page intent detected — informational and commercial content interleaved without clear delineation',
                    priority: 3,
                },
            ));
        }

        // ── Forecast ──────────────────────────────────────────────────────────
        const projectedGain = alignmentPct < 50 ? 18 : alignmentPct < 70 ? 10 : 4;

        return {
            findings,
            recommendations: recs,
            forecast: this.makeForecast(
                alignmentPct,
                Math.min(100, alignmentPct + projectedGain),
                0.83,
                { answerabilityGain: projectedGain / 90 },
            ),
            data: {
                queryIntent,
                pageIntent: pageIntent.type,
                pageIntentConfidence: Math.round(pageIntent.confidence * 100),
                alignment: alignmentPct,
                primaryGap,
                gaps,
                pageIntentSignals: pageIntent.signals,
                promotionalInFirstSection,
                headingIntentWords,
            },
            confidence: Math.min(0.93, pageIntent.confidence + 0.05),
        };
    }
}
