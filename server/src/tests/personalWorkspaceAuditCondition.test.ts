import { describe, expect, it } from 'vitest';
import { personalWorkspaceAuditCondition } from '../services/auditAccess.js';

describe('personalWorkspaceAuditCondition', () => {
  it('limits history to the workspace and keeps legacy NULL audits in the default workspace only', () => {
    expect(personalWorkspaceAuditCondition(3, 4)).toBe(
      '(a.workspace_id = $3::uuid OR ($4::boolean AND a.workspace_id IS NULL))',
    );
  });
});
