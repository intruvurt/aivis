import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    processor: null as any,
}));

const queryMock = vi.hoisted(() => vi.fn());
const createPRViaAppMock = vi.hoisted(() => vi.fn());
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
}));

vi.mock('../services/postgresql.js', () => ({
    getPool: () => ({
        query: (...args: unknown[]) => queryMock(...args),
    }),
}));

vi.mock('../services/githubAppService.js', () => ({
    isGitHubAppConfigured: () => true,
    createPRViaApp: (...args: unknown[]) => createPRViaAppMock(...args),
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

describe('pr worker ownership enforcement', async () => {
    const { startPRWorker } = await import('../workers/prWorker.js');

    beforeEach(() => {
        queryMock.mockReset();
        createPRViaAppMock.mockReset();
        failWorkerExecutionMock.mockReset();
        state.processor = null;
    });

    it('rejects a job when fix/project/org binding does not resolve', async () => {
        queryMock.mockResolvedValueOnce({ rows: [] });

        startPRWorker();

        expect(typeof state.processor).toBe('function');

        await expect(
            state.processor({
                id: 'job_1',
                data: {
                    fixId: 'fix_foreign',
                    projectId: 'project_owned',
                    orgId: 'org_owned',
                    userId: 'user_owned',
                    repoOwner: 'acme',
                    repoName: 'repo',
                    installationId: 1,
                    baseBranch: 'main',
                    files: [],
                    title: 'title',
                    body: 'body',
                },
            }),
        ).rejects.toThrow(/ownership mismatch/i);

        expect(createPRViaAppMock).not.toHaveBeenCalled();
        expect(failWorkerExecutionMock).toHaveBeenCalled();
    });
});
