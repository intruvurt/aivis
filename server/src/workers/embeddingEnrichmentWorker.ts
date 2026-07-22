import { Worker, Job } from 'bullmq';
import { getBullMQConnection } from '../infra/queues/connection.js';
import { getEmbeddingEnrichmentQueue, EMBEDDING_ENRICHMENT_QUEUE } from '../infra/queues/embeddingEnrichmentQueue.js';
import { withDatabaseGuard, getPool } from '../services/postgresql.js';
import { markQueueHeartbeat, observeQueueJobStart, observeQueueJobCompleted, observeQueueJobFailed } from '../services/queueObservability.js';

// Queue job data typing is unstable across infra changes; use `any` until the
// queue contract is stabilized to avoid brittle conditional Typescript tuples.
type JobData = any;

export default function startEmbeddingEnrichmentWorker(): Worker | null {
    const connection = getBullMQConnection();
    if (!connection) return null;
    const workerId = `embedding-worker-${process.pid}`;

    const worker = new Worker<unknown>(EMBEDDING_ENRICHMENT_QUEUE, async (job: Job) => {
        const data = job.data as any;
        observeQueueJobStart(EMBEDDING_ENRICHMENT_QUEUE, workerId, job);
        try {
            await withDatabaseGuard(async () => {
                const pool = getPool();
                // Idempotency: if content_hash exists and already present, skip insert
                const contentHash = data.content_hash ?? null;
                if (contentHash) {
                    const { rows } = await pool.query<{ id: string }>(
                        'SELECT id FROM citation_embedding_events WHERE content_hash = $1 LIMIT 1',
                        [contentHash],
                    );
                    if (rows.length > 0) return;
                }

                await pool.query(
                    `INSERT INTO citation_embedding_events
            (audit_id, brand_id, query_hash, query_text, source_url, source_domain, content_hash, model_versions, gemini_embedding, voyage_embedding, openai_embedding, nemotron_embedding, ecs_score, model_scores, disagreement_penalty, semantic_alignment, citation_found, citation_position)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::vector,$10::vector,$11::vector,$12::vector,$13,$14,$15,$16,$17,$18)
           ON CONFLICT (content_hash) DO NOTHING`,
                    [
                        data.audit_id || null,
                        data.brand_id || null,
                        data.query_hash,
                        data.query_text || null,
                        data.source_url,
                        data.source_domain || null,
                        data.content_hash || null,
                        JSON.stringify(data.model_versions || {}),
                        data.vectors?.gemini || null,
                        data.vectors?.voyage || null,
                        data.vectors?.openai || null,
                        data.vectors?.nemotron || null,
                        data.ecs_score ?? null,
                        JSON.stringify(data.model_scores || {}),
                        data.disagreement_penalty ?? null,
                        JSON.stringify(data.semantic_alignment || {}),
                        data.citation_found ?? false,
                        data.citation_position ?? null,
                    ],
                );
            });

            observeQueueJobCompleted(EMBEDDING_ENRICHMENT_QUEUE, workerId, job);
        } catch (err) {
            observeQueueJobFailed(EMBEDDING_ENRICHMENT_QUEUE, workerId, String((err as Error)?.message || err), job);
            throw err;
        }
    }, { connection });
    markQueueHeartbeat(EMBEDDING_ENRICHMENT_QUEUE, workerId);
    return worker;
}
