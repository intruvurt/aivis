export type AIFilesJobStatusValue =
  | 'pending'
  | 'crawling_sitemap'
  | 'crawling_pages'
  | 'generating'
  | 'completed'
  | 'error';

export type AIFilesJobStatus = {
  status: AIFilesJobStatusValue;
  progress: number;
  message: string;
  crawledPages?: Array<{ url: string; success: boolean; priority: number }>;
  errors?: string[];
  files?: Record<string, string>;
  siteName?: string;
  crawl?: {
    urls_discovered: number;
    pages_sampled: number;
    pages_fully_audited: number;
    sampling_strategy: string;
    warnings: string[];
  };
};

const jobs = new Map<string, AIFilesJobStatus>();

export function createAIFilesJob(jobId: string): void {
  jobs.set(jobId, {
    status: 'pending',
    progress: 0,
    message: 'Starting...',
  });
}

export function updateAIFilesJob(jobId: string, update: Partial<AIFilesJobStatus>): void {
  const current = jobs.get(jobId);
  if (!current) return;
  jobs.set(jobId, { ...current, ...update });
}

export function getAIFilesJob(jobId: string): AIFilesJobStatus | undefined {
  return jobs.get(jobId);
}

export function cleanupAIFilesJob(jobId: string): void {
  setTimeout(() => jobs.delete(jobId), 1000 * 60 * 5);
}
