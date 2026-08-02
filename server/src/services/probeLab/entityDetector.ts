export interface PromptEntityDetection {
    detectedBrandTerms: string[];
    detectedDomains: string[];
    detectedUrls: string[];
    detectedProductNames: string[];
    detectedFounderNames: string[];
    detectedSlogans: string[];
    detectedUniquePhrases: string[];
    detectedSelfReferences: string[];
}

const URL_REGEX = /https?:\/\/[^\s)]+/gi;
const DOMAIN_REGEX = /\b(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}\b/gi;
const SELF_REF_REGEX = /\b(i|me|my|mine|we|us|our|ours)\b/gi;

function unique(values: string[]): string[] {
    return Array.from(new Set(values.map((value) => value.trim()).filter(Boolean)));
}

function extractCapitalizedTerms(input: string): string[] {
    const matches = input.match(/\b[A-Z][a-zA-Z0-9_-]{2,}\b/g) || [];
    return unique(matches.filter((term) => !['Which', 'What', 'How', 'Why', 'When'].includes(term)));
}

function extractProductLikeTerms(input: string): string[] {
    const matches = input.match(/\b[a-zA-Z0-9]+(?:\s+[a-zA-Z0-9]+){0,2}\s+(platform|tool|suite|engine|software)\b/gi) || [];
    return unique(matches);
}

function extractFounderNames(input: string): string[] {
    const matches = input.match(/\b(?:founded by|by)\s+([A-Z][a-z]+\s+[A-Z][a-z]+)\b/g) || [];
    return unique(matches.map((value) => value.replace(/^(founded by|by)\s+/i, '').trim()));
}

function extractSlogans(input: string): string[] {
    const quoted = input.match(/["'“”]([^"'“”]{12,120})["'“”]/g) || [];
    const cleaned = quoted
        .map((value) => value.replace(/^["'“”]|["'“”]$/g, '').trim())
        .filter((value) => value.split(/\s+/).length >= 4);
    return unique(cleaned);
}

function extractUniquePhrases(input: string): string[] {
    const candidates = input.match(/\b(?:[A-Z][a-z0-9]+(?:\s+[A-Z][a-z0-9]+){1,4})\b/g) || [];
    return unique(candidates).slice(0, 20);
}

export function detectPromptEntities(prompt: string, brandHints: string[] = []): PromptEntityDetection {
    const normalizedPrompt = String(prompt || '');
    const urls = unique(normalizedPrompt.match(URL_REGEX) || []);
    const domains = unique((normalizedPrompt.match(DOMAIN_REGEX) || []).filter((value) => !value.startsWith('http')));
    const selfReferences = unique(normalizedPrompt.match(SELF_REF_REGEX) || []);

    const hintedBrands = unique(brandHints);
    const detectedBrandsFromPrompt = extractCapitalizedTerms(normalizedPrompt);
    const detectedBrandTerms = unique([...hintedBrands, ...detectedBrandsFromPrompt]);

    return {
        detectedBrandTerms,
        detectedDomains: domains,
        detectedUrls: urls,
        detectedProductNames: extractProductLikeTerms(normalizedPrompt),
        detectedFounderNames: extractFounderNames(normalizedPrompt),
        detectedSlogans: extractSlogans(normalizedPrompt),
        detectedUniquePhrases: extractUniquePhrases(normalizedPrompt),
        detectedSelfReferences: selfReferences,
    };
}
