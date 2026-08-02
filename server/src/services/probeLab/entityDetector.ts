export interface PromptEntityDetection {
    detectedBrandTerms: string[];
    detectedDomains: string[];
    detectedUrls: string[];
    detectedProductNames: string[];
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
        detectedSelfReferences: selfReferences,
    };
}
