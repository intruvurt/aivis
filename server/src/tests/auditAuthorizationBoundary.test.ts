import { beforeEach, describe, expect, it, vi } from 'vitest';

const loadAccessibleAuditWithColumnsMock = vi.hoisted(() => vi.fn());
const poolQueryMock = vi.hoisted(() => vi.fn());
const analyzeWithFailoverMock = vi.hoisted(() => vi.fn());
const validateAuditResponseStrictMock = vi.hoisted(() => vi.fn());
const normalizeEvidenceArrayMock = vi.hoisted(() => vi.fn());
const sendAiErrorMock = vi.hoisted(() => vi.fn());

vi.mock('../services/auditAccess.js', () => ({
    loadAccessibleAuditWithColumns: (...args: unknown[]) => loadAccessibleAuditWithColumnsMock(...args),
    // aiController calls loadAccessibleAudit, which wraps the columns variant.
    loadAccessibleAudit: (auditId: unknown, userId: unknown, db: unknown) =>
        loadAccessibleAuditWithColumnsMock(auditId, userId, 'a.*', db),
}));

vi.mock('../services/postgresql.js', () => ({
    getPool: () => ({
        query: (...args: unknown[]) => poolQueryMock(...args),
    }),
}));

vi.mock('../config/aiProviders.js', () => ({
    analyzeWithFailover: (...args: unknown[]) => analyzeWithFailoverMock(...args),
}));

vi.mock('../services/auditResponseValidator.js', () => ({
    validateAuditResponseStrict: (...args: unknown[]) => validateAuditResponseStrictMock(...args),
}));

vi.mock('../utils/evidence.js', () => ({
    normalizeEvidenceArray: (...args: unknown[]) => normalizeEvidenceArrayMock(...args),
}));

vi.mock('../utils/aiErrorResponse.js', () => ({
    sendAiError: (...args: unknown[]) => sendAiErrorMock(...args),
}));

describe('audit authorization boundary for AI analysis', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        loadAccessibleAuditWithColumnsMock.mockReset();
        poolQueryMock.mockReset();
        analyzeWithFailoverMock.mockReset();
        validateAuditResponseStrictMock.mockReset();
        normalizeEvidenceArrayMock.mockReset();
        sendAiErrorMock.mockReset();

        analyzeWithFailoverMock.mockResolvedValue({ data: '{"visibility_score":50}' });
        validateAuditResponseStrictMock.mockReturnValue({
            visibility_score: 50,
            summary: 'ok',
            cite_ledger: { dimensions: [] },
        });
        normalizeEvidenceArrayMock.mockImplementation((value: unknown) => value);
        poolQueryMock.mockResolvedValue({ rows: [{ id: 'audit-1' }] });
        sendAiErrorMock.mockImplementation((_res: any, _err: unknown, message: string) => {
            return _res.status(500).json({ success: false, error: message });
        });
    });

    it('allows the audit owner to analyze the audit', async () => {
        const { analyzeWebsite } = await import('../controllers/aiController.js');
        const req: any = {
            body: { auditId: 'audit-1' },
            user: { id: 'owner-1' },
            workspace: { id: 'workspace-1' },
        };
        const res: any = {
            status: vi.fn().mockReturnThis(),
            json: vi.fn().mockReturnThis(),
        };

        loadAccessibleAuditWithColumnsMock.mockResolvedValue({ id: 'audit-1', url: 'https://example.com' });

        await analyzeWebsite(req, res);

        expect(res.status).not.toHaveBeenCalledWith(404);
        expect(res.json).toHaveBeenCalled();
    });

    it('allows a workspace member to analyze the audit', async () => {
        const { analyzeWebsite } = await import('../controllers/aiController.js');
        const req: any = {
            body: { auditId: 'audit-1' },
            user: { id: 'member-1' },
            workspace: { id: 'workspace-1' },
        };
        const res: any = {
            status: vi.fn().mockReturnThis(),
            json: vi.fn().mockReturnThis(),
        };

        loadAccessibleAuditWithColumnsMock.mockResolvedValue({ id: 'audit-1', url: 'https://example.com' });

        await analyzeWebsite(req, res);

        expect(res.status).not.toHaveBeenCalledWith(404);
        expect(res.json).toHaveBeenCalled();
    });

    it('rejects unrelated workspace users for audit analysis', async () => {
        const { analyzeWebsite } = await import('../controllers/aiController.js');
        const req: any = {
            body: { auditId: 'audit-1' },
            user: { id: 'outsider-1' },
            workspace: { id: 'workspace-2' },
        };
        const res: any = {
            status: vi.fn().mockReturnThis(),
            json: vi.fn().mockReturnThis(),
        };

        loadAccessibleAuditWithColumnsMock.mockResolvedValue(null);

        await analyzeWebsite(req, res);

        expect(res.status).toHaveBeenCalledWith(404);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false, error: 'Audit not found' }));
    });

    it('returns a non-leaking response when the audit is missing', async () => {
        const { analyzeWebsite } = await import('../controllers/aiController.js');
        const req: any = {
            body: { auditId: 'missing-audit' },
            user: { id: 'owner-1' },
            workspace: { id: 'workspace-1' },
        };
        const res: any = {
            status: vi.fn().mockReturnThis(),
            json: vi.fn().mockReturnThis(),
        };

        loadAccessibleAuditWithColumnsMock.mockResolvedValue(null);

        await analyzeWebsite(req, res);

        expect(res.status).toHaveBeenCalledWith(404);
        expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ success: false, error: 'Audit not found' }));
    });
});
