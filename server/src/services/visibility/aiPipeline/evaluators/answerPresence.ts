export interface AnswerPresenceResult {
    entityMention: boolean;
    categoryPresence: boolean;
    semanticMatch: number; // 0..1
    visibilityOpportunity: 'High' | 'Medium' | 'Low';
}

/**
 * Lightweight semantic analyzer to decide whether an answer contains conceptual
 * presence of the entity's category even if the brand is not named.
 */
import { validateKeywordPresence } from '../validators/findingValidator.js';

export function analyzeAnswerPresence(answer: string, categoryKeywords: string[], snapshot?: any): AnswerPresenceResult {
    const text = (answer || '').toLowerCase();

    // presence in the model answer
    const answerMatches = categoryKeywords.filter(k => text.includes(k.toLowerCase())).length;
    const answerSemantic = categoryKeywords.length > 0 ? answerMatches / categoryKeywords.length : 0;

    // presence in the scraped HTML snapshot
    let pageMatches = 0;
    if (snapshot && snapshot.html) {
        const page = (snapshot.html || '').toLowerCase();
        pageMatches = categoryKeywords.filter(k => page.includes(k.toLowerCase())).length;
    }
    const pageSemantic = categoryKeywords.length > 0 ? pageMatches / categoryKeywords.length : 0;

    // combined semantic match: prefer page evidence but include model if page absent
    const semanticMatch = Math.max(pageSemantic, answerSemantic);
    const categoryPresence = semanticMatch > 0.3;
    const visibilityOpportunity: AnswerPresenceResult['visibilityOpportunity'] = semanticMatch > 0.7 ? 'Low' : semanticMatch > 0.3 ? 'Medium' : 'High';

    // entity mention flag uses either the model answer or the page
    const entityMention = categoryKeywords.some(k => text.includes(k.toLowerCase())) || categoryKeywords.some(k => (snapshot?.html || '').toLowerCase().includes(k.toLowerCase()));

    return { entityMention, categoryPresence, semanticMatch, visibilityOpportunity };
}

export default { analyzeAnswerPresence };
