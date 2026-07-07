import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// Mock the authRequired middleware so tests can run quickly.
vi.mock('../src/middleware/authRequired.js', () => ({
    authRequired: (req: any, _res: any, next: any) => {
        req.user = { id: '00000000-0000-0000-0000-000000000001', tier: 'observer', email: 'test@example.com' };
        return next();
    },
}));

// Mock the AI provider to return a deterministic AVS-style output
vi.mock('../src/services/aiProviders.js', () => ({
    callAIProvider: async () => {
        return `## AiVIS Cite Ledger Audit, http://example.com\n\n**Composite score: 85/100, A (Elite)**\n\n### Family scores (avs-v3)\n| Family | Weight | Raw score | Weighted |\n|---|---|---|---|\n### BRAG findings (high-confidence)\n- **What**: Missing JSON-LD\n- **Evidence**: No <script type=\"application/ld+json\"> block found\n- **Fix**: Add JSON-LD following schema.org patterns\n- **Score impact**: +25\n\n### Priority fix order\n1. Add JSON-LD\n`;
    },
}));

// Mock external services used by agentRoutes to avoid DB/Redis/stripe calls
vi.mock('../src/services/creditLedger.js', () => ({
    reserveCredits: async () => ({ reserved: true, reservationId: 'res-1', availableBalance: 100 }),
    commitReservedUsage: async () => ({}),
    releaseReservation: async () => ({}),
    getCreditLedgerBalance: async () => ({ balance: 100 }),
}));

vi.mock('../src/services/agentRunner.js', () => ({
    runAgent: async (_id: string, _input: any) => ({ agent: { key: 'aeo-page-auditor', name: 'AEO Page Auditor' }, raw: 'raw-output', parsed: { score: 85 } }),
}));

vi.mock('../src/infra/redis.js', () => ({ getRedis: () => undefined }));

vi.mock('../src/services/agentTelemetry.js', () => ({ recordAgentRun: async () => ({}) }));

vi.mock('../src/services/agentRegistry.js', () => ({
    loadAgentDefinitions: async () => ([]),
    getAgentDefinitionById: async (id: string) => ({ key: id, name: id, description: 'Test agent' }),
}));

import express from 'express';
import agentRoutes from '../src/routes/agentRoutes.js';

// Mount the agent routes on a minimal app for isolated testing
const app = express();
app.use(express.json());
app.use('/api/agents', agentRoutes);

describe('Agent run endpoint (integration smoke)', () => {
    it('runs a SKILL agent and returns structured result', async () => {
        const res = await request(app)
            .post('/api/agents/aeo-page-auditor/run')
            .send({ url: 'https://example.com' })
            .set('Accept', 'application/json');

        expect(res.status).toBe(200);
        expect(res.body).toHaveProperty('ok', true);
        expect(res.body).toHaveProperty('result');
        expect(res.body.result).toHaveProperty('agent');
        expect(res.body.result).toHaveProperty('raw');
    });
});
