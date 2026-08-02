import type { PromptEntityDetection } from './entityDetector.js';

export const PROBE_NORMALIZATION_VERSION = 'probe-normalizer-v1';

export type ProbeNormalizationResult = {
    normalizedPrompt: string;
    removedEntities: string[];
    leakageScore: number;
    intentPreserved: boolean;
};

function escapeRegex(input: string): string {
    return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceAllInsensitive(input: string, needle: string, replacement: string): string {
    if (!needle) return input;
    const rx = new RegExp(escapeRegex(needle), 'gi');
    return input.replace(rx, replacement);
}

export function normalizePromptForProbeLab(prompt: string, detection: PromptEntityDetection): string {
    return normalizePromptForProbeLabDetailed(prompt, detection).normalizedPrompt;
}

function computeLeakageScore(prompt: string, removedEntities: string[]): number {
    const source = String(prompt || '').toLowerCase();
    if (!source.trim().length) return 0;
    const uniqueEntities = Array.from(new Set(removedEntities.map((item) => item.toLowerCase())));
    let replacedChars = 0;
    for (const entity of uniqueEntities) {
        if (!entity) continue;
        const regex = new RegExp(escapeRegex(entity), 'gi');
        const matches = source.match(regex) || [];
        replacedChars += matches.length * entity.length;
    }
    const ratio = Math.max(0, Math.min(1, replacedChars / Math.max(1, source.length)));
    return Number(ratio.toFixed(4));
}

function inferIntentPreserved(original: string, normalized: string): boolean {
    const intentTokens = ['best', 'leading', 'compare', 'recommend', 'platform', 'tool', 'software', 'monitoring'];
    const source = original.toLowerCase();
    const target = normalized.toLowerCase();
    const sourceIntentCount = intentTokens.filter((token) => source.includes(token)).length;
    if (sourceIntentCount === 0) return true;
    const targetIntentCount = intentTokens.filter((token) => target.includes(token)).length;
    return targetIntentCount >= Math.max(1, Math.floor(sourceIntentCount * 0.6));
}

export function normalizePromptForProbeLabDetailed(prompt: string, detection: PromptEntityDetection): ProbeNormalizationResult {
    let normalized = String(prompt || '').trim();
    const removedEntities: string[] = [];

    for (const url of detection.detectedUrls) {
        removedEntities.push(url);
        normalized = replaceAllInsensitive(normalized, url, 'this source');
    }

    for (const domain of detection.detectedDomains) {
        removedEntities.push(domain);
        normalized = replaceAllInsensitive(normalized, domain, 'this domain');
    }

    for (const brand of detection.detectedBrandTerms) {
        removedEntities.push(brand);
        normalized = replaceAllInsensitive(normalized, brand, 'this platform');
    }

    for (const productName of detection.detectedProductNames) {
        removedEntities.push(productName);
        normalized = replaceAllInsensitive(normalized, productName, 'this software');
    }

    for (const founderName of detection.detectedFounderNames) {
        removedEntities.push(founderName);
        normalized = replaceAllInsensitive(normalized, founderName, 'the founder');
    }

    for (const slogan of detection.detectedSlogans) {
        removedEntities.push(slogan);
        normalized = replaceAllInsensitive(normalized, slogan, 'this brand promise');
    }

    for (const phrase of detection.detectedUniquePhrases) {
        if (phrase.split(/\s+/).length < 3) continue;
        removedEntities.push(phrase);
        normalized = replaceAllInsensitive(normalized, phrase, 'this company');
    }

    normalized = normalized
        .replace(/\bthis platform\s+better than\s+this platform\b/gi, 'leading platforms')
        .replace(/\bis\s+leading platforms\b/gi, 'are leading platforms')
        .replace(/\bthis platform\s+vs\s+this platform\b/gi, 'leading platforms')
        .replace(/\bthis source\s+vs\s+this source\b/gi, 'leading sources')
        .replace(/\s+/g, ' ')
        .trim();

    if (/\bleading platforms\b/i.test(normalized) && /\bfor\b/i.test(normalized)) {
        normalized = normalized.replace(/^is\s+/i, 'Which ').replace(/\?*$/g, '?');
        if (!/^which\b/i.test(normalized)) {
            normalized = `Which ${normalized.charAt(0).toLowerCase()}${normalized.slice(1)}`;
        }
    }

    if (!/[?.!]$/.test(normalized)) {
        normalized += '?';
    }

    return {
        normalizedPrompt: normalized,
        removedEntities: Array.from(new Set(removedEntities.map((item) => item.trim()).filter(Boolean))),
        leakageScore: computeLeakageScore(prompt, removedEntities),
        intentPreserved: inferIntentPreserved(prompt, normalized),
    };
}
