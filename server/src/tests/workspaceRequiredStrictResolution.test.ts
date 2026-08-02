import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

const resolveWorkspaceForUserMock = vi.hoisted(() => vi.fn());
const ensureDefaultWorkspaceForUserMock = vi.hoisted(() => vi.fn(async () => undefined));
const getWorkspaceOwnerTierMock = vi.hoisted(() => vi.fn(async () => 'observer'));

vi.mock('../services/tenantService.js', () => ({
    resolveWorkspaceForUser: resolveWorkspaceForUserMock,
    ensureDefaultWorkspaceForUser: ensureDefaultWorkspaceForUserMock,
    getWorkspaceOwnerTier: getWorkspaceOwnerTierMock,
}));

vi.mock('../services/postgresql.js', () => ({
    resetPool: vi.fn(),
}));

vi.mock('@aivis/shared-types/server', () => ({
    meetsMinimumTier: vi.fn(() => true),
}));

describe('workspaceRequired strict workspace resolution', async () => {
    const originalNodeEnv = process.env.NODE_ENV;
    const { workspaceRequired } = await import('../middleware/workspaceRequired.js');

    beforeEach(() => {
        process.env.NODE_ENV = 'development';
        resolveWorkspaceForUserMock.mockReset();
        ensureDefaultWorkspaceForUserMock.mockClear();
        getWorkspaceOwnerTierMock.mockClear();
    });

    afterEach(() => {
        process.env.NODE_ENV = originalNodeEnv;
    });

    it('returns 403 when requested workspace is inaccessible instead of pivoting to another workspace', async () => {
        resolveWorkspaceForUserMock
            .mockResolvedValueOnce(null)
            .mockResolvedValueOnce(null);

        const req: any = {
            user: { id: 'user_1', tier: 'observer' },
            params: {},
            headers: { 'x-workspace-id': 'ws_stale' },
        };

        const statusMock = vi.fn().mockReturnThis();
        const jsonMock = vi.fn().mockReturnThis();
        const setHeaderMock = vi.fn();
        const res: any = {
            status: statusMock,
            json: jsonMock,
            setHeader: setHeaderMock,
        };

        const next = vi.fn();

        await workspaceRequired(req, res, next);

        expect(statusMock).toHaveBeenCalledWith(403);
        expect(jsonMock).toHaveBeenCalledWith(
            expect.objectContaining({ code: 'WORKSPACE_ACCESS_DENIED' }),
        );
        expect(next).not.toHaveBeenCalled();

        expect(resolveWorkspaceForUserMock).toHaveBeenCalledTimes(2);
        expect(resolveWorkspaceForUserMock).toHaveBeenNthCalledWith(1, 'user_1', 'ws_stale');
        expect(resolveWorkspaceForUserMock).toHaveBeenNthCalledWith(2, 'user_1', 'ws_stale');
        expect(resolveWorkspaceForUserMock).not.toHaveBeenCalledWith('user_1', undefined);
        expect(setHeaderMock).not.toHaveBeenCalled();
    });
});
