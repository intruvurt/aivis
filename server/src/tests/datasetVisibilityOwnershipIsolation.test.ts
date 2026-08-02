import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryMock = vi.hoisted(() => vi.fn());

vi.mock('../services/postgresql.js', () => ({
    pool: {
        query: (...args: unknown[]) => queryMock(...args),
    },
}));

describe('dataset visibility ownership enforcement', async () => {
    const { recordVisibilityObservation, recordCitation } = await import('../services/datasetPipeline.js');

    beforeEach(() => {
        queryMock.mockReset();
    });

    it('rejects visibility observation when entry ownership does not resolve', async () => {
        queryMock.mockResolvedValueOnce({ rows: [] });

        await expect(
            recordVisibilityObservation('entry_foreign', 'user_owner', {
                visibilityScore: 22,
                driftIndex: 0.1,
                bragConfidence: 0.4,
                querySource: 'query',
                url: 'https://example.com',
            }),
        ).rejects.toThrow(/ownership mismatch/i);

        expect(queryMock).toHaveBeenCalledTimes(1);
        const [sql, params] = queryMock.mock.calls[0] as [string, unknown[]];
        expect(sql).toMatch(/FROM\s+dataset_entries/i);
        expect(params).toEqual(['entry_foreign', 'user_owner']);
    });

    it('rejects citation record when entry ownership does not resolve', async () => {
        queryMock.mockResolvedValueOnce({ rows: [] });

        await expect(
            recordCitation('entry_foreign', 'user_owner', {
                retrievalEventId: 'evt_1',
                sourceUrl: 'https://example.com',
                query: 'query',
                authorityWeight: 0.7,
            }),
        ).rejects.toThrow(/ownership mismatch/i);

        expect(queryMock).toHaveBeenCalledTimes(1);
    });
});
