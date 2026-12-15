/**
 * x402 paid tools require a linked AiVIS account (decided 15 Dec 2026).
 * requireX402Account runs before the payment gate, so an unattributable call is
 * refused before any wallet is charged, and the account it resolves is what the
 * payment and paid job rows are written under.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const validateApiKey = vi.fn();
const verifyUserToken = vi.fn();
const getUserById = vi.fn();
const ensureDefaultWorkspaceForUser = vi.fn();

vi.mock('../services/apiKeyService.js', () => ({ validateApiKey }));
vi.mock('../lib/utils/jwt.js', () => ({ verifyUserToken }));
vi.mock('../models/User.js', () => ({ getUserById }));
vi.mock('../services/tenantService.js', () => ({ ensureDefaultWorkspaceForUser }));
vi.mock('../middleware/x402Middleware.js', () => ({
    buildX402Middleware: () => (_req: unknown, _res: unknown, next: () => void) => next(),
}));
vi.mock('../services/paidJobsService.js', () => ({
    recordPayment: vi.fn(),
    createPaidJob: vi.fn(),
    getPaidJob: vi.fn(),
    isDailyLimitExceeded: vi.fn(),
}));

const { requireX402Account } = await import('../routes/mcpTools.routes.js');

function makeReq(authorization?: string) {
    return { headers: authorization ? { authorization } : {}, cookies: {} } as any;
}

function makeRes() {
    const res: any = {};
    res.status = vi.fn(() => res);
    res.json = vi.fn(() => res);
    return res;
}

describe('requireX402Account', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    it('refuses a call with no credentials before the payment gate', async () => {
        const req = makeReq();
        const res = makeRes();
        const next = vi.fn();
        await requireX402Account(req, res, next);
        expect(next).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(401);
        expect(res.json.mock.calls[0][0].error).toBe('account_required');
    });

    it('refuses an invalid API key', async () => {
        validateApiKey.mockResolvedValue({ ok: false, reason: 'invalid' });
        const req = makeReq('Bearer avis_bad');
        const res = makeRes();
        const next = vi.fn();
        await requireX402Account(req, res, next);
        expect(next).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(401);
    });

    it('refuses an invalid session token', async () => {
        verifyUserToken.mockImplementation(() => {
            throw new Error('jwt malformed');
        });
        const req = makeReq('Bearer not-a-jwt');
        const res = makeRes();
        const next = vi.fn();
        await requireX402Account(req, res, next);
        expect(next).not.toHaveBeenCalled();
        expect(res.status).toHaveBeenCalledWith(401);
    });

    it('attaches the API key owner and its workspace', async () => {
        validateApiKey.mockResolvedValue({ ok: true, userId: 'user-1', workspaceId: 'ws-1' });
        const req = makeReq('Bearer avis_good');
        const res = makeRes();
        const next = vi.fn();
        await requireX402Account(req, res, next);
        expect(validateApiKey).toHaveBeenCalledWith('avis_good', { skipTierGate: true });
        expect(next).toHaveBeenCalledOnce();
        expect(req.x402Account).toEqual({ userId: 'user-1', workspaceId: 'ws-1' });
    });

    it('attaches a signed-in user and their default workspace', async () => {
        verifyUserToken.mockReturnValue({ userId: 'user-2' });
        getUserById.mockResolvedValue({ id: 'user-2', name: 'Test' });
        ensureDefaultWorkspaceForUser.mockResolvedValue({ workspaceId: 'ws-2' });
        const req = makeReq('Bearer session.jwt.token');
        const res = makeRes();
        const next = vi.fn();
        await requireX402Account(req, res, next);
        expect(next).toHaveBeenCalledOnce();
        expect(req.x402Account).toEqual({ userId: 'user-2', workspaceId: 'ws-2' });
    });
});
