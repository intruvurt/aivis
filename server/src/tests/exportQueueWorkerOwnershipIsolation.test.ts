import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryMock = vi.hoisted(() => vi.fn());

vi.mock('../services/postgresql.js', () => ({
    getPool: () => ({
        query: (...args: unknown[]) => queryMock(...args),
    }),
    isDatabaseAvailable: () => true,
}));

describe('export queue worker ownership enforcement', async () => {
    const { requeueDeadLetterJob } = await import('../workers/exportQueueWorker.js');

    beforeEach(() => {
        queryMock.mockReset();
    });

    it('scopes dead-letter requeue to user and workspace', async () => {
        queryMock.mockResolvedValueOnce({ rowCount: 1 });

        const ok = await requeueDeadLetterJob('job_1', 'user_1', 'ws_1');

        expect(ok).toBe(true);
        expect(queryMock).toHaveBeenCalledTimes(1);

        const [sql, params] = queryMock.mock.calls[0] as [string, unknown[]];
        expect(sql).toMatch(/workspace_id\s+IS\s+NOT\s+DISTINCT\s+FROM\s+\$4/i);
        expect(params).toEqual([
            expect.any(String),
            'job_1',
            'user_1',
            'ws_1',
        ]);
    });

    it('returns false when no matching workspace-scoped dead-letter row exists', async () => {
        queryMock.mockResolvedValueOnce({ rowCount: 0 });

        const ok = await requeueDeadLetterJob('job_1', 'user_1', 'ws_other');

        expect(ok).toBe(false);
    });
});
