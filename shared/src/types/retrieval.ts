export interface RetrievalSignal {
    provider: string;
    query: string;
    found: boolean;
    rank?: number;
    citedUrl?: string;
    confidence: number; // 0..1
    latencyMs?: number;
    metadata?: Record<string, unknown>;
}

export interface RetrievalGap {
    citationFound: boolean;
    retrievalFound: boolean;
    gapType: 'citation_missing' | 'retrieval_missing' | 'agreement';
}

export default RetrievalSignal;
