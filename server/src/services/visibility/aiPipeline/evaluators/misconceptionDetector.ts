export interface MisconceptionSignal {
    issue: string;
    confidence: number;
    recommendedSignals: string[];
}

import { validateH1Missing } from '../validators/findingValidator.js';

export function detectMisconceptions(answer: string, expectedCategory?: string, snapshot?: any): MisconceptionSignal[] {
    const signals: MisconceptionSignal[] = [];
    const text = (answer || '').toLowerCase();

    // Example: detect category confusion from keyword mismatch
    if (expectedCategory && text.includes('keyword') && !expectedCategory.toLowerCase().includes('keyword')) {
        signals.push({ issue: 'category_confusion', confidence: 0.9, recommendedSignals: ['stronger product schema', 'clearer entity descriptions'] });
    }

    // Cross-validate a common structural finding: missing H1
    // If model suggests H1 missing, validate against actual HTML
    if (text.includes('h1') || text.includes('heading')) {
        const thinksMissing = /no h1|missing h1|h1 not found/.test(text);
        if (thinksMissing) {
            const actuallyMissing = snapshot ? validateH1Missing(snapshot) : false;
            if (actuallyMissing) {
                signals.push({ issue: 'h1_missing', confidence: 0.95, recommendedSignals: ['add H1 with descriptive title'] });
            }
        }
    }

    return signals;
}

export default { detectMisconceptions };
