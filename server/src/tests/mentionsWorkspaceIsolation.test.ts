import { describe, expect, it, vi } from 'vitest';

const getMentionHistoryMock = vi.hoisted(() => vi.fn(async () => ({ mentions: [], total: 0 })));
const getMentionSourceBreakdownMock = vi.hoisted(() => vi.fn(async () => []));

vi.mock('../services/mentionTracker.js', () => ({
    trackBrandMentions: vi.fn(),
    persistMentionScan: vi.fn(),
    getMentionHistory: getMentionHistoryMock,
    getMentionSourceBreakdown: getMentionSourceBreakdownMock,
    getMentionTimeline: vi.fn(),
    computeMentionKPIs: vi.fn(),
    saveMentionKPISnapshot: vi.fn(),
    getMentionKPIHistory: vi.fn(),
}));

vi.mock('../services/entityInfluenceGraph.js', () => ({
    buildEntityInfluenceGraph: vi.fn(async () => ({ nodes: [], links: [] })),
}));

vi.mock('../node-workers/rssWorker.js', () => ({
    ingestRssDocument: vi.fn(),
}));

vi.mock('../node-workers/urlIngestWorker.js', () => ({
    ingestUrlForReplay: vi.fn(),
}));

vi.mock('../services/citationGraphQueryService.js', () => ({
    getInfluenceSummary: vi.fn(),
    getEntityInfluenceTopology: vi.fn(),
}));

vi.mock('../services/mentionJuiceService.js', () => ({
    computeMentionJuice: vi.fn(),
    saveMentionJuiceSnapshot: vi.fn(),
    getLatestMentionJuiceSnapshot: vi.fn(),
    getMentionJuiceHistory: vi.fn(),
}));

vi.mock('../services/toolCreditGate.js', () => ({
    gateToolAction: vi.fn(),
}));

vi.mock('../services/searchOperatorIntelligence.js', () => ({
    buildBrandMentionQueryBlocks: vi.fn(() => []),
}));

describe('mentions workspace scope isolation', async () => {
    const { getMentionHistoryHandler } = await import('../controllers/mentions.controllers.js');

    it('ignores forged x-workspace-id and uses resolved workspace context', async () => {
        getMentionHistoryMock.mockClear();
        getMentionSourceBreakdownMock.mockClear();

        const req: any = {
            user: { id: 'user_1', tier: 'alignment' },
            workspace: { id: 'ws_real' },
            headers: { 'x-workspace-id': 'ws_forged' },
            query: { brand: 'aivis', limit: '50', offset: '0' },
        };

        const res: any = {
            statusCode: 200,
            body: null,
            status(code: number) {
                this.statusCode = code;
                return this;
            },
            json(payload: any) {
                this.body = payload;
                return this;
            },
        };

        await getMentionHistoryHandler(req, res);

        expect(res.statusCode).toBe(200);
        expect(getMentionHistoryMock).toHaveBeenCalledWith('user_1', 'aivis', 50, 0, 'ws_real');
        expect(getMentionSourceBreakdownMock).toHaveBeenCalledWith('user_1', 'aivis', 'ws_real');
    });
});
