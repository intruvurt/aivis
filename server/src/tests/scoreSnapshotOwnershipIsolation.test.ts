import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryMock = vi.hoisted(() => vi.fn());
const releaseMock = vi.hoisted(() => vi.fn());
const loadCanonicalScoreCiteRowsMock = vi.hoisted(() => vi.fn());

vi.mock('../services/postgresql.js', () => ({
    getPool: () => ({
        connect: async () => ({
            query: (...args: unknown[]) => queryMock(...args),
            release: (...args: unknown[]) => releaseMock(...args),
        }),
    }),
}));

vi.mock('../workers/scoringWorker.js', () => ({
    loadCanonicalScoreCiteRows: (...args: unknown[]) => loadCanonicalScoreCiteRowsMock(...args),
}));

vi.mock('../services/forensicAlertService.js', () => ({
    evaluateAndCreateForensicAlerts: vi.fn(async () => undefined),
}));

describe('score snapshot ownership enforcement', async () => {
    const { persistScoreSnapshot } = await import('../services/audit/ruleEngine.js');

    const snapshot = {
        familyScores: {
            crawlability: 50,
            indexability: 50,
            renderability: 50,
            metadata: 50,
            schema: 50,
            entity: 50,
            content: 50,
            citation: 50,
            trust: 50,
            ecommerce: 50,
            authority: 50,
        },
        hardBlockerCount: 0,
        scoreCap: null,
        finalScore: 50,
        scoreVersion: 'avs-v3',
        avs: {} as any,
        structural_score: 50,
        authority_score: 50,
    };

    beforeEach(() => {
        queryMock.mockReset();
        releaseMock.mockReset();
        loadCanonicalScoreCiteRowsMock.mockReset();
        loadCanonicalScoreCiteRowsMock.mockResolvedValue([{ id: 'cite_1', evidence_hash: 'h1' }]);
    });

    it('rejects snapshot writes when audit owner does not match caller user', async () => {
        queryMock
            .mockResolvedValueOnce({ rows: [{ user_id: 'user_other', workspace_id: 'ws_1' }] })
            .mockResolvedValueOnce({ rows: [] });

        await expect(
            persistScoreSnapshot('audit_1', 'user_owner', 'https://example.com', snapshot as any, undefined),
        ).rejects.toThrow(/ownership mismatch/i);

        expect(queryMock).toHaveBeenCalled();
        const [sql, params] = queryMock.mock.calls[0] as [string, unknown[]];
        expect(sql).toMatch(/FROM\s+audits/i);
        expect(params).toEqual(['audit_1']);
        expect(releaseMock).toHaveBeenCalledTimes(1);
    });

    it('persists workspace_id from authoritative audit ownership into score snapshot', async () => {
        queryMock.mockImplementation(async (sql: string) => {
            if (/SELECT user_id, workspace_id\s+FROM audits/i.test(sql)) {
                return { rows: [{ user_id: 'user_owner', workspace_id: '00000000-0000-4000-8000-000000000001' }] };
            }
            return { rows: [], rowCount: 1 };
        });

        await persistScoreSnapshot('audit_1', 'user_owner', 'https://example.com', snapshot as any, undefined);

        const insertCall = queryMock.mock.calls.find((call) =>
            String(call[0]).includes('INSERT INTO audit_score_snapshots'),
        ) as [string, unknown[]] | undefined;

        expect(insertCall).toBeDefined();
        const [, insertParams] = insertCall!;
        expect(insertParams[2]).toBe('00000000-0000-4000-8000-000000000001');
        expect(releaseMock).toHaveBeenCalledTimes(1);
    });
});
