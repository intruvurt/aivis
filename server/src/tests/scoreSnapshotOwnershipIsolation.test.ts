import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryMock = vi.hoisted(() => vi.fn());
const releaseMock = vi.hoisted(() => vi.fn());
const loadCanonicalScoreCiteRowsMock = vi.hoisted(() => vi.fn());
const loadAccessibleAuditWithColumnsMock = vi.hoisted(() => vi.fn());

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

vi.mock('../services/auditAccess.js', () => ({
    loadAccessibleAuditWithColumns: (...args: unknown[]) => loadAccessibleAuditWithColumnsMock(...args),
}));

vi.mock('../services/forensicAlertService.js', () => ({
    evaluateAndCreateForensicAlerts: vi.fn(async () => undefined),
}));

describe('score snapshot ownership enforcement', async () => {
    const { persistRuleResults, persistScoreSnapshot } = await import('../services/audit/ruleEngine.js');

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
        loadAccessibleAuditWithColumnsMock.mockReset();
        loadCanonicalScoreCiteRowsMock.mockResolvedValue([{ id: 'cite_1', evidence_hash: 'h1' }]);
    });

    it('rejects snapshot writes when audit owner does not match caller user', async () => {
        loadAccessibleAuditWithColumnsMock.mockResolvedValue(null);

        await expect(
            persistScoreSnapshot('audit_1', 'user_owner', 'https://example.com', snapshot as any, undefined),
        ).rejects.toThrow(/ownership mismatch/i);

        expect(loadAccessibleAuditWithColumnsMock).toHaveBeenCalledWith(
            'audit_1',
            'user_owner',
            'a.user_id, a.workspace_id',
            expect.anything(),
        );
        expect(releaseMock).toHaveBeenCalledTimes(1);
    });

    it('persists workspace_id from authoritative audit ownership into score snapshot', async () => {
        loadAccessibleAuditWithColumnsMock.mockResolvedValue({ user_id: 'user_owner', workspace_id: '00000000-0000-4000-8000-000000000001' });
        queryMock.mockResolvedValue({ rows: [], rowCount: 1 });

        await persistScoreSnapshot('audit_1', 'user_owner', 'https://example.com', snapshot as any, undefined);

        const insertCall = queryMock.mock.calls.find((call) =>
            String(call[0]).includes('INSERT INTO audit_score_snapshots'),
        ) as [string, unknown[]] | undefined;

        expect(insertCall).toBeDefined();
        const [, insertParams] = insertCall!;
        expect(insertParams[2]).toBe('00000000-0000-4000-8000-000000000001');
        expect(releaseMock).toHaveBeenCalledTimes(1);
    });

    it('allows workspace members to persist snapshots for accessible audits', async () => {
        loadAccessibleAuditWithColumnsMock.mockResolvedValue({ user_id: 'user_owner', workspace_id: 'workspace_1' });
        queryMock.mockResolvedValue({ rows: [], rowCount: 1 });

        await persistScoreSnapshot('audit_1', 'user_member', 'https://example.com', snapshot as any, undefined);

        expect(loadAccessibleAuditWithColumnsMock).toHaveBeenCalledWith(
            'audit_1',
            'user_member',
            'a.user_id, a.workspace_id',
            expect.anything(),
        );
        expect(releaseMock).toHaveBeenCalledTimes(1);
    });

    it('rejects rule result writes when the caller cannot access the audit', async () => {
        loadAccessibleAuditWithColumnsMock.mockResolvedValue(null);

        await expect(
            persistRuleResults('audit_1', [{
                family: 'citation',
                ruleId: 'rule-1',
                title: 'Test rule',
                description: 'desc',
                passed: true,
                severity: 'low',
                scoreImpact: 0,
                hardBlocker: false,
                evidenceIds: [],
                remediationKey: null,
            } as any], 'user_1'),
        ).rejects.toThrow(/access/i);

        expect(loadAccessibleAuditWithColumnsMock).toHaveBeenCalledWith(
            'audit_1',
            expect.any(String),
            'a.id',
            expect.anything(),
        );
    });
});
