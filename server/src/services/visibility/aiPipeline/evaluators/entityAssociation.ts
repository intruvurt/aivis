export interface AssociationResult {
    categoryExpected?: string;
    categoryDetected?: string;
    mismatch: boolean;
    severity: 'low' | 'medium' | 'high';
}

/**
 * Simple heuristic: compare expected category to detected keywords in answer.
 */
import { validateKeywordPresence } from '../validators/findingValidator.js';

export function analyzeEntityAssociation(answer: string, expectedCategory?: string, categoryKeywords: string[] = [], snapshot?: any): AssociationResult {
    const text = (answer || '').toLowerCase();
    let detected = categoryKeywords.find(k => text.includes(k.toLowerCase()));

    // if not detected in answer, check the page HTML
    if (!detected && snapshot?.html) {
        detected = categoryKeywords.find(k => (snapshot.html || '').toLowerCase().includes(k.toLowerCase()));
    }

    const mismatch = Boolean(expectedCategory && detected && !expectedCategory.toLowerCase().includes(detected.toLowerCase()));
    const severity: AssociationResult['severity'] = mismatch ? 'high' : (detected ? 'medium' : 'low');
    return { categoryExpected: expectedCategory, categoryDetected: detected, mismatch, severity };
}

export default { analyzeEntityAssociation };
