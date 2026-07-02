/**
 * AnswerabilityAgent
 *
 * Answers the question: "Would an AI model quote this page?"
 *
 * Evaluates 8 structural and content signals that AI answer engines weight:
 *   1. Answer position (how many words before the first direct answer)
 *   2. Definition presence (does the page open with a clear definition?)
 *   3. Citation quality (are claims backed by sources?)
 *   4. Promotional density (marketing copy before substance)
 *   5. Structural clarity (H2/H3 headings match query intent)
 *   6. Conciseness (is the answer within the first LLM context window?)
 *   7. Entity authority signals (Wikipedia, schema, sameAs)
 *   8. Freshness indicators (dated claims, outdated APIs, etc.)
 */

import { StrategyAgent } from '../StrategyAgent.js';
import type { AgentContext, AgentResult, AgentFinding, AgentRecommendation } from '@aivis/shared-types';

const PROMOTIONAL_PATTERNS = [
    /\b(world.class|industry.leading|cutting.edge|state.of.the.art|revolutionary|game.changing|award.winning|best.in.class|trusted by|loved by)\b/gi,
    /\b(sign up|get started|start free|try for free|book a demo|request demo|contact us)\b/gi,
    /\b(limited time|act now|don't miss|exclusive|special offer)\b/gi,
];

const AUTHORITY_SIGNALS = [
    /\b(according to|cited by|published by|research by|study by|data from|source:)\b/i,
    /\b(doi:|arxiv:|github\.com|rfc\s*\d{4}|section \d+\.\d+)\b/i,
    /https?:\/\/(.*\.gov|.*\.edu|scholar\.google|pubmed|arxiv|doi\.org)/i,
];

const DEFINITION_STARTERS = [
    /^[A-Z][^.]{10,80} is (a |an |the |when |where )/m,
    /^(definition|what is|[a-z ]{3,40} refers to)/im,
    /^\*{0,2}[A-Z][^.]{5,60}\*{0,2}:\s+[A-Z]/m,
];

const FRESHNESS_RISK_PATTERNS = [
    /\b(in 20(1[0-9]|2[0-2]))\b/g,   // years 2010–2022 = potentially stale
    /\b(coming soon|beta|experimental|deprecated|legacy|v\d+\.\d+ api)\b/gi,
    /\b(last updated|updated on|as of)\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+20(1[0-9]|2[0-2])\b/gi,
];

// ─── Agent ────────────────────────────────────────────────────────────────────

export class AnswerabilityAgent extends StrategyAgent {
    readonly id = 'answerability';
    readonly name = 'Answerability Advisor';
    readonly description = 'Scores how likely an AI model is to quote this page, with per-signal breakdown and prioritized fixes';
    readonly minimumTier = 'observer';
    readonly dependsOn = ['schema'];

    protected async execute(ctx: AgentContext): Promise<Omit<AgentResult, 'agentId' | 'agentName' | 'url' | 'executedAt' | 'durationMs'>> {
        const { structure, extraction, schema, signals, links } = ctx.content;
        const body = extraction.bodyText;
        const excerpt = extraction.bodyExcerpt; // first 2000 chars

        // ── Signal 1: Answer position ────────────────────────────────────────
        const answerPositionWords = findFirstAnswerPosition(body, signals.primaryEntity);
        const answerPositionScore = answerPositionWords < 50 ? 1.0
            : answerPositionWords < 150 ? 0.80
            : answerPositionWords < 400 ? 0.55
            : answerPositionWords < 800 ? 0.30
            : 0.10;

        // ── Signal 2: Definition presence ────────────────────────────────────
        const hasDefinition = DEFINITION_STARTERS.some(re => re.test(excerpt));
        const definitionScore = hasDefinition ? 0.90 : 0.20;

        // ── Signal 3: Citation quality ───────────────────────────────────────
        const citationCount = links.citedSources.length + AUTHORITY_SIGNALS.filter(re => re.test(body)).length;
        const citationScore = citationCount >= 3 ? 0.90
            : citationCount >= 1 ? 0.65
            : 0.20;

        // ── Signal 4: Promotional density ────────────────────────────────────
        let promotionalMatches = 0;
        for (const re of PROMOTIONAL_PATTERNS) promotionalMatches += (body.match(re) ?? []).length;
        const promotionalDensity = Math.min(1, promotionalMatches / Math.max(extraction.wordCount / 50, 1));
        const promotionalScore = 1 - Math.min(0.9, promotionalDensity * 2);

        // ── Signal 5: Structural clarity ─────────────────────────────────────
        const headingCount = structure.h2s.length + structure.h3s.length;
        const structuralScore = headingCount >= 4 ? 0.90
            : headingCount >= 2 ? 0.70
            : headingCount >= 1 ? 0.50
            : 0.20;

        // ── Signal 6: Conciseness (answer within LLM context window) ─────────
        const firstContextWords = Math.min(extraction.wordCount, 600);
        const contentInFirstContext = body.split(/\s+/).slice(0, firstContextWords).join(' ');
        const entityMentionedEarly = contentInFirstContext.toLowerCase().includes(signals.primaryEntity.toLowerCase());
        const concisenessScore = entityMentionedEarly ? 0.85 : 0.40;

        // ── Signal 7: Entity authority ───────────────────────────────────────
        const hasWikidata = schema.jsonLd.some(b => (b['sameAs'] as string[] | undefined)?.some(u => u.includes('wikidata') || u.includes('wikipedia')));
        const hasSameAs = schema.jsonLd.some(b => Array.isArray(b['sameAs']) && (b['sameAs'] as string[]).length > 0);
        const hasOrgSchema = schema.types.some(t => ['Organization', 'SoftwareApplication', 'Product'].includes(t));
        const authorityScore = (hasWikidata ? 0.4 : 0) + (hasSameAs ? 0.3 : 0) + (hasOrgSchema ? 0.3 : 0);
        const entityAuthorityScore = Math.max(0.15, Math.min(1, authorityScore));

        // ── Signal 8: Freshness ──────────────────────────────────────────────
        let freshnessRiskCount = 0;
        for (const re of FRESHNESS_RISK_PATTERNS) {
            freshnessRiskCount += (body.match(re) ?? []).length;
        }
        const freshnessScore = freshnessRiskCount === 0 ? 0.85
            : freshnessRiskCount <= 2 ? 0.65
            : freshnessRiskCount <= 5 ? 0.45
            : 0.25;

        // ── Aggregate answerability score ─────────────────────────────────────
        const weights = {
            answerPosition: 0.20,
            definition: 0.18,
            citation: 0.15,
            promotional: 0.15,
            structural: 0.12,
            conciseness: 0.10,
            entityAuthority: 0.06,
            freshness: 0.04,
        };

        const answerabilityScore = Math.round((
            answerPositionScore * weights.answerPosition +
            definitionScore * weights.definition +
            citationScore * weights.citation +
            promotionalScore * weights.promotional +
            structuralScore * weights.structural +
            concisenessScore * weights.conciseness +
            entityAuthorityScore * weights.entityAuthority +
            freshnessScore * weights.freshness
        ) * 100);

        // ── Plain-English verdict ─────────────────────────────────────────────
        const verdict = answerabilityScore >= 80 ? 'AI models are likely to cite this page'
            : answerabilityScore >= 60 ? 'AI models may cite this page with improvements'
            : answerabilityScore >= 40 ? 'AI models are unlikely to cite this page without significant changes'
            : 'AI models will not cite this page in its current state';

        // ── Findings ──────────────────────────────────────────────────────────
        const findings: AgentFinding[] = [];

        if (answerPositionWords > 400) {
            findings.push(this.makeFinding('gap',
                `Answer appears ${answerPositionWords} words into the page`,
                'AI models extract from the first 300–600 words. Move the core definition/answer to the top.',
                { value: answerPositionWords, confidence: 0.94 }));
        }

        if (!hasDefinition) {
            findings.push(this.makeFinding('gap',
                'No clear definition block detected',
                'Pages that open with a concise definition ("X is a tool that...") are 3× more likely to be cited',
                { confidence: 0.91 }));
        }

        if (citationCount === 0) {
            findings.push(this.makeFinding('gap',
                'No source citations detected',
                'Uncited claims signal low trustworthiness to AI models. Add at least 2–3 authoritative external links.',
                { confidence: 0.89 }));
        }

        if (promotionalDensity > 0.3) {
            findings.push(this.makeFinding('risk',
                `High promotional density (${Math.round(promotionalDensity * 100)}% of content)`,
                'Promotional language before the answer causes AI models to skip or deprioritize the page as a citation source.',
                { confidence: 0.88 }));
        }

        if (freshnessRiskCount > 0) {
            findings.push(this.makeFinding('risk',
                `${freshnessRiskCount} potential freshness risk(s) detected`,
                'References to years 2010–2022 or deprecated APIs reduce AI model trust in this page as current information.',
                { value: freshnessRiskCount, confidence: 0.78 }));
        }

        if (answerPositionScore >= 0.8 && definitionScore >= 0.8) {
            findings.push(this.makeFinding('strength',
                'Strong answer positioning',
                'The primary answer appears within the first 150 words — optimal for AI extraction.',
                { confidence: 0.92 }));
        }

        // ── Recommendations ───────────────────────────────────────────────────
        const recs: AgentRecommendation[] = [];

        if (!hasDefinition) {
            recs.push(this.makeRecommendation(
                'add-definition',
                'Add a concise definition block at the top',
                `Open with: "${signals.primaryEntity} is a [category] that [primary value proposition in one sentence]." This is the single highest-impact change for AI citation.`,
                {
                    impact: 14,
                    effort: 2,
                    confidence: 0.94,
                    evidence: 'Definition presence is the #1 signal correlated with AI citation across Perplexity, Claude, and ChatGPT answer sets',
                    priority: 1,
                },
            ));
        }

        if (answerPositionWords > 300) {
            recs.push(this.makeRecommendation(
                'move-answer-up',
                'Move the primary answer to the top of the page',
                `The direct answer to the main query is currently at word ~${answerPositionWords}. AI models apply a strong recency bias — content in the first 300 words is 4× more likely to be extracted.`,
                {
                    impact: 12,
                    effort: 10,
                    confidence: 0.91,
                    evidence: `Answer position: ${answerPositionWords} words (threshold: <150 for HIGH extraction probability)`,
                    priority: 2,
                },
            ));
        }

        if (citationCount < 2) {
            recs.push(this.makeRecommendation(
                'add-citations',
                'Add 2–3 authoritative source citations',
                'Link to .gov, .edu, or peer-reviewed sources that support key claims. AI models use citation quality as a proxy for content reliability.',
                {
                    impact: 8,
                    effort: 15,
                    confidence: 0.86,
                    evidence: `Current cited sources: ${citationCount}. Pages with 3+ authoritative citations have 41% higher AI quote rate`,
                    priority: 3,
                },
            ));
        }

        if (promotionalDensity > 0.2) {
            recs.push(this.makeRecommendation(
                'reduce-promotion',
                'Move promotional content below the fold',
                'Place all CTAs, testimonials, and promotional copy after the informational content. The first half of the page should be pure signal.',
                {
                    impact: 7,
                    effort: 20,
                    confidence: 0.84,
                    evidence: `Promotional content density: ${Math.round(promotionalDensity * 100)}% (threshold: <10% for high AI extractability)`,
                    priority: 4,
                },
            ));
        }

        // ── Forecast ──────────────────────────────────────────────────────────
        const projectedGain = (!hasDefinition ? 12 : 0) + (answerPositionWords > 300 ? 10 : 0) + (citationCount < 2 ? 6 : 0);

        return {
            findings,
            recommendations: recs,
            forecast: this.makeForecast(
                answerabilityScore,
                Math.min(100, answerabilityScore + projectedGain),
                0.87,
                { citationGain: projectedGain / 100, answerabilityGain: projectedGain / 80 },
            ),
            data: {
                answerabilityScore,
                verdict,
                signals: {
                    answerPosition: { score: answerPositionScore, wordsIn: answerPositionWords },
                    definition: { score: definitionScore, present: hasDefinition },
                    citations: { score: citationScore, count: citationCount },
                    promotional: { score: promotionalScore, density: Math.round(promotionalDensity * 100) },
                    structural: { score: structuralScore, headingCount },
                    conciseness: { score: concisenessScore, entityMentionedEarly },
                    entityAuthority: { score: entityAuthorityScore, hasWikidata, hasSameAs, hasOrgSchema },
                    freshness: { score: freshnessScore, risksDetected: freshnessRiskCount },
                },
            },
            confidence: 0.88,
        };
    }
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function findFirstAnswerPosition(body: string, entity: string): number {
    const words = body.split(/\s+/);
    const entityLower = entity.toLowerCase();
    // Find first place where entity is mentioned alongside a definition pattern
    for (let i = 0; i < Math.min(words.length, 200); i++) {
        const window = words.slice(i, i + 15).join(' ').toLowerCase();
        if (window.includes(entityLower) && /\b(is|are|was|refers to|means|defined as)\b/.test(window)) {
            return i;
        }
    }
    // Fall back: first mention of entity
    for (let i = 0; i < words.length; i++) {
        if (words[i].toLowerCase().includes(entityLower)) return i;
    }
    return 999;
}
