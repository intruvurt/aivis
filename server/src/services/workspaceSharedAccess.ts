/**
 * SQL conditions for records that belong to a workspace and are shared with
 * its members (scheduled rescans, competitors, webhooks, report deliveries,
 * API keys, branding).
 *
 * - Any member of the workspace can see them.
 * - The member who created a record, or a workspace owner/admin, can change
 *   or delete it.
 *
 * Arguments are the $ positions of the caller's user id and the workspace id.
 * Both conditions re-check membership, so a stale or forged workspace id
 * matches nothing even if a route forgot workspaceRequired.
 */
export function workspaceMemberCondition(userParam: number, workspaceParam: number): string {
  return `EXISTS (SELECT 1 FROM workspace_members wm_s WHERE wm_s.workspace_id = $${workspaceParam} AND wm_s.user_id = $${userParam})`;
}

export function workspaceManageCondition(
  userParam: number,
  workspaceParam: number,
  ownerColumn = 'user_id',
): string {
  return `(${ownerColumn} = $${userParam} OR EXISTS (SELECT 1 FROM workspace_members wm_m WHERE wm_m.workspace_id = $${workspaceParam} AND wm_m.user_id = $${userParam} AND wm_m.role IN ('owner', 'admin')))`;
}
