import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryMock = vi.hoisted(() => vi.fn());
const loadAccessibleAuditWithColumnsMock = vi.hoisted(() => vi.fn());

vi.mock('../services/postgresql.js', () => ({
    getPool: () => ({
        query: (...args: unknown[]) => queryMock(...args),
    }),
    isDatabaseAvailable: () => true,
}));

vi.mock('../services/auditAccess.js', () => ({
    loadAccessibleAuditWithColumns: (...args: unknown[]) => loadAccessibleAuditWithColumnsMock(...args),
}));

describe('export queue worker ownership enforcement', async () => {
    const { requeueDeadLetterJob } = await import('../workers/exportQueueWorker.js');

    beforeEach(() => {
        queryMock.mockReset();
        loadAccessibleAuditWithColumnsMock.mockReset();
    });

    it('scopes dead-letter requeue to user and workspace', async () => {
        queryMock.mockResolvedValueOnce({ rows: [{ audit_id: 'audit_1', workspace_id: 'ws_1' }] });
        loadAccessibleAuditWithColumnsMock.mockResolvedValue({ id: 'audit_1' });
        queryMock.mockResolvedValueOnce({ rowCount: 1 });

        const ok = await requeueDeadLetterJob('job_1', 'user_1', 'ws_1');

        expect(ok).toBe(true);
        expect(queryMock).toHaveBeenCalledTimes(2);

        const [, updateParams] = queryMock.mock.calls[1] as [string, unknown[]];
        expect(updateParams).toEqual([
            expect.any(String),
            'job_1',
            'user_1',
            'ws_1',
        ]);
    });

    it('returns false when no matching workspace-scoped dead-letter row exists', async () => {
        queryMock.mockResolvedValueOnce({ rows: [{ audit_id: 'audit_1', workspace_id: 'ws_other' }] });
        loadAccessibleAuditWithColumnsMock.mockResolvedValue({ id: 'audit_1' });
        queryMock.mockResolvedValueOnce({ rowCount: 0 });

        const ok = await requeueDeadLetterJob('job_1', 'user_1', 'ws_other');

        expect(ok).toBe(false);
    });

    it('allows workspace members to requeue their workspace export jobs', async () => {
        loadAccessibleAuditWithColumnsMock.mockResolvedValue({ id: 'audit_1', user_id: 'user_1', workspace_id: 'ws_1' });
        queryMock.mockResolvedValueOnce({ rows: [{ audit_id: 'audit_1', workspace_id: 'ws_1' }] });
        queryMock.mockResolvedValueOnce({ rowCount: 1 });

        const ok = await requeueDeadLetterJob('job_1', 'user_member', 'ws_1');

        expect(ok).toBe(true);
        expect(loadAccessibleAuditWithColumnsMock).toHaveBeenCalledWith(
            'audit_1',
            'user_member',
            'a.id',
            expect.anything(),
        );
    });
});
