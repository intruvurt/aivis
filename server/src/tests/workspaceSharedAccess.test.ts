import { describe, expect, it } from 'vitest';
import { workspaceManageCondition, workspaceMemberCondition } from '../services/workspaceSharedAccess.js';

describe('workspaceSharedAccess', () => {
  it('lets any member of the workspace see shared records', () => {
    expect(workspaceMemberCondition(1, 2)).toBe(
      'EXISTS (SELECT 1 FROM workspace_members wm_s WHERE wm_s.workspace_id = $2 AND wm_s.user_id = $1)',
    );
  });

  it('lets only the creator or a workspace owner/admin change them', () => {
    const sql = workspaceManageCondition(2, 3);
    expect(sql).toContain('user_id = $2 OR EXISTS');
    expect(sql).toContain("wm_m.role IN ('owner', 'admin')");
    expect(sql).toContain('wm_m.workspace_id = $3 AND wm_m.user_id = $2');
  });
});
