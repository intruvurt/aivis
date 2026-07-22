import type { RetrievalAdapter } from '../interfaces.js';
import type { RetrievalSignal } from '../../../../../shared/dist/types/retrieval.js';

export class ExaAdapter implements RetrievalAdapter {
    provider = 'exa';

    constructor() { }

    async probe(query: string, targetUrl: string): Promise<RetrievalSignal[]> {
        // Placeholder adapter for EXA; no-op by default (fail-silent)
        return [];
    }
}

export default ExaAdapter;
