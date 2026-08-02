import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    processor: null as any,
}));

const queryMock = vi.hoisted(() => vi.fn());
const enqueuePRJobMock = vi.hoisted(() => vi.fn());
const failWorkerExecutionMock = vi.hoisted(() => vi.fn(async () => undefined));

vi.mock('bullmq', () => ({
    Worker: class {
        constructor(_name: string, processor: any) {
            state.processor = processor;
        }
        on() {
            return this;
        }
    },
}));

vi.mock('../infra/queues/connection.js', () => ({
    getBullMQConnection: () => ({}),
    registerQueueReset: vi.fn(),
}));

vi.mock('../services/postgresql.js', () => ({
    getPool: () => ({
        query: (...args: unknown[]) => queryMock(...args),
    }),
}));

vi.mock('../services/auditResultNormalization.js', () => ({
    normalizeAuditResult: vi.fn(() => ({
        visibilityScore: null,
        evidenceCount: 0,
        evidencePresentCount: 0,
        contradictionCount: 0,
        reliabilityDrift: null,
        normalizedFromLegacy: false,
    })),
}));

vi.mock('../infra/queues/prQueue.js', () => ({
    enqueuePRJob: (...args: unknown[]) => enqueuePRJobMock(...args),
}));

vi.mock('../services/fixpackGenerator.js', () => ({
    getTemplateByRuleId: vi.fn(() => null),
    matchRuleIdFromTitle: vi.fn(() => null),
}));

vi.mock('../services/controlPlane.js', () => ({
    claimWorkerExecution: vi.fn(async () => ({ status: 'claimed' })),
    completeWorkerExecution: vi.fn(async () => undefined),
    failWorkerExecution: (...args: unknown[]) => failWorkerExecutionMock(...args),
    computeDeterministicHash: vi.fn(() => 'hash'),
}));

vi.mock('../services/executionContract.js', () => ({
    supervisorIntercept: vi.fn(async () => ({ approved: true, traceId: 'trace_1' })),
}));

describe('fix worker ownership enforcement', async () => {
    const { startFixWorker } = await import('../workers/fixWorker.js');

    beforeEach(() => {
        queryMock.mockReset();
        enqueuePRJobMock.mockReset();
        failWorkerExecutionMock.mockReset();
        state.processor = null;
    });

    it('rejects a legacy fix job when issue/org/project binding does not resolve', async () => {
        queryMock.mockResolvedValueOnce({ rows: [] });

        startFixWorker();

        expect(typeof state.processor).toBe('function');

        await expect(
            state.processor({
                id: 'job_1',
                name: 'generate-fix',
                data: {
                    issueId: 'issue_foreign',
                    projectId: 'project_owned',
                    orgId: 'org_owned',
                    userId: 'user_owned',
                    expectedDelta: 5,
                },
            }),
        ).rejects.toThrow(/Issue .* not found/i);

        expect(enqueuePRJobMock).not.toHaveBeenCalled();
        expect(failWorkerExecutionMock).toHaveBeenCalled();
    });
});
