/**
 * BullMQ PR Queue - creates GitHub pull requests from generated fixes.
 * Runs after the fix worker produces a patch.
 */
import { Queue } from 'bullmq';
import { getBullMQConnection, registerQueueReset } from './connection.js';

export interface PRJobData {
  fixId: string;
  projectId: string;
  orgId: string;
  userId: string;
  repoOwner: string;
  repoName: string;
  installationId: number;
  baseBranch: string;
  files: Array<{ path: string; content: string; justification: string }>;
  title: string;
  body: string;
  evidenceContext?: {
    auditId?: string | null;
    sourceUrl?: string | null;
    visibilityScore?: number | null;
    evidenceCount?: number;
    bragFindingsCount?: number;
    bragRejectedCount?: number;
    bragCoverageRatio?: number;
    citeLedgerCount?: number;
    rootHash?: string | null;
    gateVersion?: string | null;
    topFindingIds?: string[];
    topFindingTitles?: string[];
    recommendationCount?: number;
    topRecommendationTitles?: string[];
    reliabilityDrift?: number;
    normalizedFromLegacy?: boolean;
    evidencePresentCount?: number;
    contradictionCount?: number;
    handoffTraceId?: string;
    createdAt?: string;
  };
}

let prQueueInstance: Queue<PRJobData> | null = null;
// Reset singleton if Redis drops so the next call recreates the connection
registerQueueReset(() => { prQueueInstance = null; });

export function getPRQueue(): Queue<PRJobData> | null {
  if (prQueueInstance) return prQueueInstance;
  const connection = getBullMQConnection();
  if (!connection) return null;
  prQueueInstance = new Queue<PRJobData>('pr', {
    connection,
    defaultJobOptions: {
      attempts: 2,
      backoff: { type: 'exponential', delay: 10_000 },
      removeOnComplete: { count: 300, age: 86_400 },
      removeOnFail: { count: 100, age: 172_800 },
    },
  });
  return prQueueInstance;
}

export async function enqueuePRJob(data: PRJobData): Promise<string> {
  const queue = getPRQueue();
  if (!queue) throw new Error('PR queue unavailable - Redis not configured');
  const job = await queue.add('create-pr', data, { priority: 1 });
  return job.id!;
}
