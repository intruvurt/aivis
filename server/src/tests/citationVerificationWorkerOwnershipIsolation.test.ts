import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
    processor: null as any,
}));

const queryMock = vi.hoisted(() => vi.fn());
const verifyCitationMock = vi.hoisted(() => vi.fn());

vi.mock('bullmq', () => ({
    Worker: class {
        constructor(_name: string, processor: any) {
            state.processor = processor;
        }
        on() {
            return this;
        }
        async close() {
            return;
        }
    },
}));

vi.mock('../infra/queues/connection.js', () => ({
    getBullMQConnection: () => ({}),
    registerQueueReset: vi.fn(),
}));

vi.mock('../services/citationVerifier.js', () => ({
    verifyCitation: (...args: unknown[]) => verifyCitationMock(...args),
}));

vi.mock('../services/postgresql.js', () => ({
    getPool: () => ({
        query: (...args: unknown[]) => queryMock(...args),
    }),
}));

vi.mock('../services/queueObservability.js', () => ({
    markQueueHeartbeat: vi.fn(),
}));

describe('citation verification worker ownership enforcement', async () => {
    const { startCitationVerificationWorker } = await import('../workers/citationVerificationWorker.js');

    beforeEach(() => {
        state.processor = null;
        queryMock.mockReset();
        verifyCitationMock.mockReset();
    });

    it('scopes citation_results stamp updates through citation_tests user lineage', async () => {
        verifyCitationMock.mockResolvedValueOnce({
            verification_id: 'v_1',
            claim: 'claim',
            cited_url: 'https://example.com',
            exists: true,
            http_status: 200,
            page_content_length: 100,
            relevance_score: 0.9,
            relevance_method: 'embedding',
            best_matching_chunk: 'chunk',
            support_level: 'full',
            judge_explanation: 'ok',
            key_evidence: 'evidence',
            support_confidence: 0.91,
            faithfulness_score: 0.9,
            faithfulness_issues: [],
            problem_type: 'none',
            overall_verdict: 'verified',
            model_used: 'model',
            provider_used: 'provider',
            levels_run: [1, 2, 3],
            verified_at: new Date().toISOString(),
        });
        queryMock.mockResolvedValueOnce({ rowCount: 1 });

        startCitationVerificationWorker();
        expect(typeof state.processor).toBe('function');

        await state.processor({
            id: 'job_1',
            data: {
                claim: 'claim',
                cited_url: 'https://example.com',
                ledger_id: 'ledger_1',
                user_id: '00000000-0000-4000-8000-000000000001',
                levels: [1, 2, 3],
            },
        });

        expect(queryMock).toHaveBeenCalledTimes(1);
        const [sql, params] = queryMock.mock.calls[0] as [string, unknown[]];
        expect(sql).toMatch(/FROM\s+citation_tests\s+ct/i);
        expect(sql).toMatch(/ct\.user_id\s*=\s*\$4::uuid/i);
        expect(params).toEqual([
            'ledger_1',
            'verified',
            0.91,
            '00000000-0000-4000-8000-000000000001',
        ]);
    });
});
