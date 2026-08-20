import { Queue } from 'bullmq';
import { getBullMQConnection, registerQueueReset } from './connection.js';
import { buildSafeBullJobId } from './jobId.js';
import type { AnalyzeStageCommand } from '../../services/pageCompiler/types.js';

export interface AnalyzeCompilerJobData {
    jobId: string;
    stage: AnalyzeStageCommand;
    /** Usage reservation ID — worker commits on success, releases on failure. */
    usageReservationId?: string;
}

let analyzeCompilerQueueInstance: Queue<AnalyzeCompilerJobData> | null = null;
// Reset singleton if Redis drops so the next call recreates the connection
registerQueueReset(() => { analyzeCompilerQueueInstance = null; });

export function getAnalyzeCompilerQueue(): Queue<AnalyzeCompilerJobData> | null {
    if (analyzeCompilerQueueInstance) return analyzeCompilerQueueInstance;
    const connection = getBullMQConnection();
    if (!connection) return null;

    analyzeCompilerQueueInstance = new Queue<AnalyzeCompilerJobData>('analyze-compiler', {
        connection,
        defaultJobOptions: {
            attempts: 3,
            backoff: { type: 'exponential', delay: 3_000 },
            removeOnComplete: { count: 200, age: 86_400 },
            removeOnFail: { count: 200, age: 172_800 },
        },
    });

    return analyzeCompilerQueueInstance;
}

export async function enqueueAnalyzeCompilerJob(data: AnalyzeCompilerJobData): Promise<string> {
    const queue = getAnalyzeCompilerQueue();
    if (!queue) throw new Error('Analyze compiler queue unavailable - Redis not configured');

    const job = await queue.add(`stage:${data.stage}`, data, {
        jobId: buildSafeBullJobId(['analyze-compiler', data.jobId, data.stage]),
        priority: 2,
    });

    return String(job.id || data.jobId);
}
