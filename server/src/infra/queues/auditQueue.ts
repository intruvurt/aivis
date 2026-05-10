import { randomUUID } from 'crypto';
import { getRedis } from '../redis.js';

function redis() {
  const r = getRedis();
  if (!r) throw new Error('Redis is not configured - audit queue requires REDIS_URL or REDIS_HOST');
  return r;
}

export type AuditQueueJobData = {
  url: string;
  userId: string;
  workspaceId?: string;
  priority?: 'high' | 'normal';
  tier?: string;
  pagesPerScan?: number;
  traceId?: string;
  idempotencyKey?: string;
  quotaVerifiedAt?: string;
  quotaSource?: 'atomic-check' | 'internal-system';
};

export type AuditArtifactSnapshot = {
  stage?: string;
  sourceUrl?: string;
  title?: string;
  metaDescription?: string | null;
  canonical?: string | null;
  lang?: string | null;
  robots?: {
    fetched: boolean;
    present: boolean;
    userAgents: string[];
    disallow: string[];
    allow: string[];
    sitemapUrls: string[];
    aiBotsAllowed: string[];
  };
  sitemap?: {
    fetched: boolean;
    present: boolean;
    candidateCount: number;
    selectedCount: number;
    selectedPaths: string[];
  };
  llmsTxt?: {
    fetched: boolean;
    present: boolean;
    title?: string;
    description?: string;
    sectionCount: number;
    hasEntityInfo: boolean;
    hasCanonicalPages: boolean;
    hasQA: boolean;
    sections: string[];
  };
  structuredData?: {
    itemCount: number;
    schemaTypes: string[];
    hasOrganization: boolean;
    hasWebSite: boolean;
    hasWebPage: boolean;
    hasFAQPage: boolean;
  };
  evidence?: {
    count: number;
    contradictions: number;
    topItems: Array<{
      key: string;
      label: string;
      status: string;
      confidence: number;
    }>;
  };
  pageChecks?: Array<{
    path: string;
    status: string;
    score?: number;
    reason?: string;
  }>;
  selectedTargets?: Array<{
    path: string;
    source: string;
    priority: number;
  }>;
  security?: {
    ok: boolean;
    checks: Record<string, unknown>;
  };
  score?: number;
  artifactEvents?: Array<{
    artifact: string;
    value: string;
    source: string;
    confidence: number;
    assessment: string;
  }>;
  retrievalState?: {
    discovery: number;
    extraction: number;
    trust: number;
    entity: number;
    citation: number;
    conflict: number;
    crawlerAccessibility: number;
    llmInterpretability: number;
    citationProbability: number;
  };
  summary?: string[];
};

type StoredJob = {
  id: string;
  state: 'queued' | 'running' | 'completed' | 'failed';
  progress: number;
  stage: string;
  payload: AuditQueueJobData;
  artifacts?: AuditArtifactSnapshot;
  result?: unknown;
  error?: string;
  hints?: string[];
  createdAt: string;
  updatedAt: string;
};

const HIGH_PRIORITY_QUEUE_KEY = 'queue:audit:pending:high';
const NORMAL_PRIORITY_QUEUE_KEY = 'queue:audit:pending:normal';
const JOB_KEY = (id: string) => `queue:audit:job:${id}`;

export async function enqueueAuditJob(data: AuditQueueJobData): Promise<string> {
  const id = randomUUID();
  const now = new Date().toISOString();
  const payload: AuditQueueJobData = {
    ...data,
    traceId: data.traceId || id,
    idempotencyKey: data.idempotencyKey || `${data.userId}:${data.url}`,
    quotaSource: data.quotaSource || 'internal-system',
    quotaVerifiedAt: data.quotaVerifiedAt || now,
  };
  const job: StoredJob = {
    id,
    state: 'queued',
    progress: 0,
    stage: 'queued',
    payload,
    createdAt: now,
    updatedAt: now,
  };
  await redis().set(JOB_KEY(id), JSON.stringify(job), 'EX', 60 * 60 * 24);
  const queueKey = data.priority === 'normal' ? NORMAL_PRIORITY_QUEUE_KEY : HIGH_PRIORITY_QUEUE_KEY;
  await redis().rpush(queueKey, id);
  return id;
}

export async function claimNextAuditJob(): Promise<StoredJob | null> {
  const id = (await redis().lpop(HIGH_PRIORITY_QUEUE_KEY)) ?? (await redis().lpop(NORMAL_PRIORITY_QUEUE_KEY));
  if (!id) return null;
  const raw = await redis().get(JOB_KEY(id));
  if (!raw) return null;
  const job = JSON.parse(raw) as StoredJob;
  job.state = 'running';
  job.stage = 'starting';
  job.updatedAt = new Date().toISOString();
  await redis().set(JOB_KEY(id), JSON.stringify(job), 'EX', 60 * 60 * 24);
  return job;
}

export async function requeueAuditJob(id: string): Promise<void> {
  const raw = await redis().get(JOB_KEY(id));
  if (!raw) return;
  const job = JSON.parse(raw) as StoredJob;
  job.state = 'queued';
  job.stage = 'queued';
  job.updatedAt = new Date().toISOString();
  await redis().set(JOB_KEY(id), JSON.stringify(job), 'EX', 60 * 60 * 24);
  const queueKey = job.payload.priority === 'normal' ? NORMAL_PRIORITY_QUEUE_KEY : HIGH_PRIORITY_QUEUE_KEY;
  await redis().rpush(queueKey, id);
}

export async function updateAuditJobProgress(
  id: string,
  stage: string,
  progress: number,
  hints?: string[],
  artifacts?: Partial<AuditArtifactSnapshot>,
) {
  const raw = await redis().get(JOB_KEY(id));
  if (!raw) return;
  const job = JSON.parse(raw) as StoredJob;
  job.stage = stage;
  job.progress = Math.max(0, Math.min(100, progress));
  if (Array.isArray(hints) && hints.length > 0) {
    job.hints = hints.slice(0, 4);
  }
  if (artifacts && Object.keys(artifacts).length > 0) {
    job.artifacts = {
      ...(job.artifacts || {}),
      ...artifacts,
    };
  }
  job.updatedAt = new Date().toISOString();
  await redis().set(JOB_KEY(id), JSON.stringify(job), 'EX', 60 * 60 * 24);
}

export async function completeAuditJob(id: string, result: unknown) {
  const raw = await redis().get(JOB_KEY(id));
  if (!raw) return;
  const job = JSON.parse(raw) as StoredJob;
  job.state = 'completed';
  job.stage = 'completed';
  job.progress = 100;
  job.result = result;
  job.updatedAt = new Date().toISOString();
  await redis().set(JOB_KEY(id), JSON.stringify(job), 'EX', 60 * 60 * 24);
}

export async function failAuditJob(id: string, error: string) {
  const raw = await redis().get(JOB_KEY(id));
  if (!raw) return;
  const job = JSON.parse(raw) as StoredJob;
  job.state = 'failed';
  job.stage = 'failed';
  job.error = error;
  job.updatedAt = new Date().toISOString();
  await redis().set(JOB_KEY(id), JSON.stringify(job), 'EX', 60 * 60 * 24);
}

export async function getAuditJob(id: string): Promise<StoredJob | null> {
  const raw = await redis().get(JOB_KEY(id));
  return raw ? (JSON.parse(raw) as StoredJob) : null;
}
