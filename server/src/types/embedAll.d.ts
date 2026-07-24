declare module '@aivis/shared-types/services/embedAll.js' {
    export type EmbeddingProvider = 'gemini' | 'voyage' | 'nemotron' | 'openai';

    export interface CitationEmbeddingSet {
        gemini?: number[];
        voyage?: number[];
        nemotron?: number[];
        openai?: number[];
        [key: string]: number[] | undefined;
    }

    export const MODEL_REGISTRY: Record<string, string>;

    export function embedAll(text: string): Promise<CitationEmbeddingSet>;

    export default embedAll;
}

declare module '@aivis/shared-types/services/embedAll' {
    export * from '@aivis/shared-types/services/embedAll.js';
}
