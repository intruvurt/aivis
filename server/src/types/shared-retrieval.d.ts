declare module '@aivis/shared-types/types/retrieval.js' {
    export interface RetrievalSignal {
        provider: string;
        query: string;
        found: boolean;
        rank?: number;
        citedUrl?: string;
        confidence: number;
        latencyMs?: number;
        metadata?: Record<string, unknown>;
    }

    export interface RetrievalGap {
        citationFound: boolean;
        retrievalFound: boolean;
        gapType: 'citation_missing' | 'retrieval_missing' | 'agreement';
    }

    const _default: RetrievalSignal;
    export default _default;
}

declare module '@aivis/shared-types/dist/types/retrieval.js' {
    export interface RetrievalSignal {
        provider: string;
        query: string;
        found: boolean;
        rank?: number;
        citedUrl?: string;
        confidence: number;
        latencyMs?: number;
        metadata?: Record<string, unknown>;
    }

    export interface RetrievalGap {
        citationFound: boolean;
        retrievalFound: boolean;
        gapType: 'citation_missing' | 'retrieval_missing' | 'agreement';
    }

    const _default: RetrievalSignal;
    export default _default;
}
