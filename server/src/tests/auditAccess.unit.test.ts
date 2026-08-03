import { describe, expect, it, vi } from 'vitest';
import { loadAccessibleAuditWithColumns } from '../services/auditAccess.js';

describe('auditAccess helper', () => {
    it('uses workspace-aware access checks when loading selected columns', async () => {
        const query = vi.fn().mockResolvedValue({ rows: [{ id: 'audit-1', result: { ok: true } }] });
        const db = { query } as any;

        const row = await loadAccessibleAuditWithColumns('audit-1', 'user-2', 'id, result', db);

        expect(row).toEqual({ id: 'audit-1', result: { ok: true } });
        expect(query).toHaveBeenCalledTimes(1);
        expect(query.mock.calls[0][0]).toContain('SELECT id, result');
        expect(query.mock.calls[0][0]).toContain('workspace_members');
        expect(query.mock.calls[0][1]).toEqual(['audit-1', 'user-2']);
    });
});
