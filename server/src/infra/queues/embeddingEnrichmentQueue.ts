import { Queue } from 'bullmq';
import { getBullMQConnection, registerQueueReset } from './connection.js';
import { buildSafeBullJobId } from './jobId.js';

export const EMBEDDING_ENRICHMENT_QUEUE = 'embedding-enrichment';

export interface EmbeddingEnrichmentJob {
    audit_id?: string;
    brand_id?: string;
    query_hash: string;
    query_text?: string;
    source_url: string;
    source_domain?: string;
    content_hash?: string;
    payload?: any; // original enrichment payload (models, excerpts, trace)
}

let instance: Queue<EmbeddingEnrichmentJob> | null = null;
registerQueueReset(() => { instance = null; });

export function getEmbeddingEnrichmentQueue(): Queue<EmbeddingEnrichmentJob> | null {
    if (instance) return instance;
    const connection = getBullMQConnection();
    if (!connection) return null;

    instance = new Queue<EmbeddingEnrichmentJob>(EMBEDDING_ENRICHMENT_QUEUE, {
        connection,
        defaultJobOptions: {
            attempts: 3,
            backoff: { type: 'exponential', delay: 2000 },
            removeOnComplete: { count: 5000, age: 7 * 24 * 3600 },
            removeOnFail: { count: 2000, age: 30 * 24 * 3600 },
        },
    });

    return instance;
}

export async function enqueueEmbeddingEnrichment(job: EmbeddingEnrichmentJob): Promise<boolean> {
    const queue = getEmbeddingEnrichmentQueue();
    if (!queue) return false;
    const jobId = buildSafeBullJobId(['embed-enrich', job.audit_id ?? 'no-audit', job.query_hash, job.source_url]);
    try {
        await queue.add('enrich', job, { jobId });
        return true;
    } catch (err) {
        console.warn('[EmbeddingEnrichmentQueue] enqueue failed (non-fatal):', (err as Error)?.message);
        return false;
    }
}
