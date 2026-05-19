import { Queue } from 'bullmq';
import { getBullMQConnection, registerQueueReset } from './connection.js';

export interface CompetitorFixJobData {
    userId: string;
    url: string;
    gaps: string[];
    competitorFormat: string;
}

export interface CompetitorFixJobResult {
    source: 'ai' | 'template';
    fixes: unknown;
}

let competitorFixQueueInstance: Queue<CompetitorFixJobData, CompetitorFixJobResult> | null = null;

registerQueueReset(() => {
    competitorFixQueueInstance = null;
});

export function getCompetitorFixQueue(): Queue<CompetitorFixJobData, CompetitorFixJobResult> | null {
    if (competitorFixQueueInstance) return competitorFixQueueInstance;

    const connection = getBullMQConnection();
    if (!connection) return null;

    competitorFixQueueInstance = new Queue<CompetitorFixJobData, CompetitorFixJobResult>('competitor-fix', {
        connection,
        defaultJobOptions: {
            attempts: 3,
            backoff: { type: 'exponential', delay: 5_000 },
            removeOnComplete: { count: 300, age: 86_400 },
            removeOnFail: { count: 200, age: 172_800 },
        },
    });

    return competitorFixQueueInstance;
}

export async function enqueueCompetitorFixJob(data: CompetitorFixJobData): Promise<string> {
    const queue = getCompetitorFixQueue();
    if (!queue) throw new Error('Competitor fix queue unavailable - Redis not configured');

    const job = await queue.add('generate-competitor-fix', data, {
        priority: 2,
    });

    return String(job.id);
}