import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockClaimNextCitationJob = vi.fn();
const mockCompleteCitationJob = vi.fn();
const mockFailCitationJob = vi.fn();
const mockSupervisorIntercept = vi.fn();
const mockQuery = vi.fn();

vi.mock('../infra/queues/citationQueue.js', () => ({
  claimNextCitationJob: (...args: unknown[]) => mockClaimNextCitationJob(...args),
  completeCitationJob: (...args: unknown[]) => mockCompleteCitationJob(...args),
  failCitationJob: (...args: unknown[]) => mockFailCitationJob(...args),
}));

vi.mock('../services/executionContract.js', () => ({
  supervisorIntercept: (...args: unknown[]) => mockSupervisorIntercept(...args),
}));

vi.mock('../services/postgresql.js', () => ({
  getPool: () => ({
    query: (...args: unknown[]) => mockQuery(...args),
  }),
}));

import { processCitationJobOnce } from '../workers/citationWorker.js';

function buildJob(id: string) {
  return {
    id,
    attempts: 1,
    maxAttempts: 3,
    payload: {
      citationTestId: 'ct_1',
      userId: 'u_1',
      url: 'https://aivis.biz',
      query: 'test query',
      platform: 'chatgpt',
      mentioned: true,
      position: 1,
      excerpt: 'excerpt',
      competitorsMentioned: [],
      mentionQualityScore: 0.75,
      isFalsePositive: false,
      modelUsed: 'model',
      modelRole: 'primary',
      promptLedger: {
        promptText: 'prompt',
        promptHash: 'hash',
        createdAt: new Date().toISOString(),
      },
    },
  };
}

describe('citation worker queue integrity', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('completes claimed jobs using the claimed queue job id', async () => {
    mockClaimNextCitationJob.mockResolvedValue(buildJob('job-123'));
    mockSupervisorIntercept.mockResolvedValue({ approved: true, traceId: 'trace_1' });
    mockQuery.mockResolvedValue({ rows: [] });

    await processCitationJobOnce();

    expect(mockCompleteCitationJob).toHaveBeenCalledTimes(1);
    expect(mockCompleteCitationJob).toHaveBeenCalledWith('job-123');
    expect(mockFailCitationJob).not.toHaveBeenCalled();
  });

  it('fails claimed jobs using the claimed queue job id', async () => {
    mockClaimNextCitationJob.mockResolvedValue(buildJob('job-456'));
    mockSupervisorIntercept.mockResolvedValue({ approved: false, traceId: 'trace_2' });

    await processCitationJobOnce();

    expect(mockFailCitationJob).toHaveBeenCalledTimes(1);
    expect(mockFailCitationJob).toHaveBeenCalledWith('job-456', expect.stringContaining('rejected by supervisor'));
  });
});
