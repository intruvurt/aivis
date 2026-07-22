import type { RetrievalAdapter } from '../interfaces.js';
import type { RetrievalSignal } from '../../../../../shared/dist/types/retrieval.js';

export class YouAdapter implements RetrievalAdapter {
    provider = 'you';

    constructor() { }

    async probe(query: string, targetUrl: string): Promise<RetrievalSignal[]> {
        // Placeholder for 'You' provider (e.g., proprietary assistant). Return empty by default.
        return [];
    }
}

export default YouAdapter;
