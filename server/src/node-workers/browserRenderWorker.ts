import { ingestSourceRecord } from './ingestPipeline.js';
import { sanitizeHtmlForAi } from './renderedHtmlSanitizer.js';

export async function ingestRenderedDocument(params: {
    url: string;
    source: string;
    renderedHtml: string;
    timestamp?: number;
    engagement?: {
        likes?: number;
        upvotes?: number;
        comments?: number;
        shares?: number;
    };
}): Promise<string> {
    return ingestSourceRecord({
        url: params.url,
        source: params.source,
        html: sanitizeHtmlForAi(params.renderedHtml),
        timestamp: params.timestamp,
        engagement: params.engagement,
    });
}
