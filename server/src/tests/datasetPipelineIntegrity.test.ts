import { beforeEach, describe, expect, it, vi } from 'vitest';

const queryMock = vi.hoisted(() => vi.fn());
const callAIMock = vi.hoisted(() => vi.fn());

vi.mock('../services/postgresql.js', () => ({
    pool: { query: (...args: unknown[]) => queryMock(...args) },
}));

vi.mock('../services/aiProviders.js', () => ({
    callAIProvider: (...args: unknown[]) => callAIMock(...args),
    PROVIDERS: [{ provider: 'openrouter', model: 'test/a' }, { provider: 'openrouter', model: 'test/b' }],
    FREE_PROVIDERS: [{ provider: 'openrouter', model: 'test/free' }],
}));

describe('dataset pipeline integrity', async () => {
    const mod = await import('../services/datasetPipeline.js');

    beforeEach(() => {
        queryMock.mockReset();
        callAIMock.mockReset();
        process.env.OPENROUTER_API_KEY = 'test-key';
    });

    it('audit hash covers labels, not just content', () => {
        const a = mod.computeAuditHash('same text', { severity: 'low' });
        const b = mod.computeAuditHash('same text', { severity: 'critical' });
        expect(a).not.toEqual(b);
    });

    it('audit hash ignores label key order', () => {
        const a = mod.computeAuditHash('t', { x: 1, y: { b: 2, a: 1 } });
        const b = mod.computeAuditHash('t', { y: { a: 1, b: 2 }, x: 1 });
        expect(a).toEqual(b);
    });

    it('refuses to annotate an entry with no text instead of guessing labels', async () => {
        queryMock.mockResolvedValueOnce({ rows: [{ id: 'e1', vertical: 'ai_governance', title: 't', source_url: 'https://x.com', content: '' }] });
        await expect(mod.annotateEntry('e1', 'u1')).rejects.toBeInstanceOf(mod.DatasetInputError);
        expect(callAIMock).not.toHaveBeenCalled();
    });

    it('does not mark an entry annotated when every model fails', async () => {
        queryMock.mockResolvedValueOnce({ rows: [{ id: 'e1', vertical: 'ai_governance', title: 't', source_url: '', content: 'x'.repeat(200) }] });
        callAIMock.mockRejectedValue(new Error('429'));
        await expect(mod.annotateEntry('e1', 'u1')).rejects.toBeInstanceOf(mod.DatasetModelUnavailableError);
        expect(queryMock).toHaveBeenCalledTimes(1); // only the SELECT, no UPDATE
        expect(callAIMock).toHaveBeenCalledTimes(3);
    });

    it('falls back to the next model when the first returns unusable output', async () => {
        queryMock
            .mockResolvedValueOnce({ rows: [{ id: 'e1', vertical: 'ai_governance', title: 't', source_url: '', content: 'x'.repeat(200) }] })
            .mockResolvedValueOnce({ rows: [{ id: 'e1', stage: 'annotated', labels: { category: 'c' } }] });
        callAIMock
            .mockResolvedValueOnce('sorry, I cannot')
            .mockResolvedValueOnce('```json\n{"category":"c","confidence":0.8}\n```');
        await mod.annotateEntry('e1', 'u1');
        const update = queryMock.mock.calls[1];
        expect(String(update[0])).toMatch(/SET stage = 'annotated'/);
        expect(update[1][1]).toBe(0.8);
    });

    it('synthesis reports model failure instead of returning an empty success', async () => {
        callAIMock.mockResolvedValue('no json here');
        await expect(mod.synthesizeEntries('u1', 'ai_governance', 5)).rejects.toBeInstanceOf(mod.DatasetModelUnavailableError);
    });

    it('sealing does not write visibility scores or citation rows', async () => {
        queryMock
            .mockResolvedValueOnce({ rows: [{ id: 'e1', vertical: 'ai_governance', title: 't', source_url: '', content: 'c', labels: {}, origin: 'real' }] })
            .mockResolvedValueOnce({ rows: [{ entry_id: 'e1', audit_hash: 'h', algorithm: 'sha256', provenance_jsonld: {} }] })
            .mockResolvedValueOnce({ rows: [] });
        await mod.auditEntry('e1', 'u1');
        const sql = queryMock.mock.calls.map((c) => String(c[0])).join('\n');
        expect(sql).not.toMatch(/dataset_citations/);
        expect(sql).not.toMatch(/visibility_score/);
    });
});
