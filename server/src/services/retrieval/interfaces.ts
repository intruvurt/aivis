import type { RetrievalSignal } from '../../../../shared/dist/types/retrieval.js';

export interface RetrievalAdapter {
    provider: string;
    probe(query: string, targetUrl: string, opts?: { timeoutMs?: number }): Promise<RetrievalSignal[]>;
}

export type { RetrievalSignal };
