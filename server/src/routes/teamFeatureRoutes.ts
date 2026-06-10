/**
 * teamFeatureRoutes.ts — team workflow endpoints layered on workspace RBAC.
 *
 *   /api/team/:workspaceId/assignments        Citation Watch assignments
 *   /api/team/:workspaceId/share-links        read-only viewer share links
 *   /api/team/:workspaceId/digest             weekly digest settings + send-now
 *
 * RBAC: membership via workspaceRequired; mutations gated per action below.
 * Public share resolution lives in publicScanRoutes (no auth by design).
 */
import { Router, type Request, type Response } from 'express';
import { body, validationResult } from 'express-validator';
import { authRequired } from '../middleware/authRequired.js';
import { workspaceRequired } from '../middleware/workspaceRequired.js';
import { hasWorkspacePermission, requireWorkspacePermission } from '../middleware/workspacePermission.js';
import {
  createWatchAssignment,
  listWatchAssignments,
  updateWatchAssignmentStatus,
  deleteWatchAssignment,
  createShareLink,
  listShareLinks,
  revokeShareLink,
  getDigestSettings,
  setDigestEnabled,
  computeTeamDigest,
  sendDigestForWorkspace,
  type WatchStatus,
  type WatchTargetType,
} from '../services/teamFeaturesService.js';

const router = Router();

router.use(authRequired);
router.use('/:workspaceId', workspaceRequired);

function fail(res: Response, status: number, error: string, code: string) {
  return res.status(status).json({ success: false, error, code });
}

// ── Citation Watch assignments ───────────────────────────────────────────────

router.get('/:workspaceId/assignments', async (req: Request, res: Response) => {
  try {
    const status = req.query.status ? (String(req.query.status) as WatchStatus) : undefined;
    const mine = String(req.query.mine || '') === 'true';
    const items = await listWatchAssignments(String(req.params.workspaceId), {
      status: status && ['open', 'done', 'dismissed'].includes(status) ? status : undefined,
      assigneeUserId: mine ? String(req.user?.id || '') : undefined,
    });
    res.json({ success: true, data: items });
  } catch {
    fail(res, 500, 'Failed to list assignments', 'INTERNAL_ERROR');
  }
});

router.post(
  '/:workspaceId/assignments',
  // Any member who can run audits can assign watch items (member+, not viewer).
  requireWorkspacePermission('audit:run'),
  [
    body('assigneeUserId').isUUID(),
    body('targetType').isIn(['query', 'competitor', 'url']),
    body('targetValue').isString().isLength({ min: 2, max: 500 }),
    body('note').optional().isString().isLength({ max: 1000 }),
    body('dueAt').optional({ nullable: true }).isISO8601(),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return fail(res, 400, 'Invalid assignment payload', 'VALIDATION_ERROR');
    try {
      const created = await createWatchAssignment({
        workspaceId: String(req.params.workspaceId),
        assigneeUserId: String(req.body.assigneeUserId),
        assignedByUserId: String(req.user?.id || ''),
        targetType: req.body.targetType as WatchTargetType,
        targetValue: String(req.body.targetValue),
        note: req.body.note || null,
        dueAt: req.body.dueAt || null,
      });
      res.status(201).json({ success: true, data: created });
    } catch (err: any) {
      if (String(err?.message).includes('ASSIGNEE_NOT_MEMBER')) {
        return fail(res, 400, 'Assignee is not a member of this workspace', 'ASSIGNEE_NOT_MEMBER');
      }
      fail(res, 500, 'Failed to create assignment', 'INTERNAL_ERROR');
    }
  },
);

router.patch(
  '/:workspaceId/assignments/:assignmentId',
  [body('status').isIn(['open', 'done', 'dismissed'])],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return fail(res, 400, 'Invalid status', 'VALIDATION_ERROR');
    try {
      const updated = await updateWatchAssignmentStatus({
        workspaceId: String(req.params.workspaceId),
        assignmentId: String(req.params.assignmentId),
        actorUserId: String(req.user?.id || ''),
        actorCanManageTeam: hasWorkspacePermission(req, 'team:manage'),
        status: req.body.status as WatchStatus,
      });
      if (!updated) return fail(res, 404, 'Assignment not found', 'NOT_FOUND');
      res.json({ success: true, data: updated });
    } catch (err: any) {
      if (String(err?.message).includes('ASSIGNMENT_FORBIDDEN')) {
        return fail(res, 403, 'Only the assignee or a team manager can update this assignment', 'ASSIGNMENT_FORBIDDEN');
      }
      fail(res, 500, 'Failed to update assignment', 'INTERNAL_ERROR');
    }
  },
);

router.delete(
  '/:workspaceId/assignments/:assignmentId',
  requireWorkspacePermission('team:manage'),
  async (req: Request, res: Response) => {
    try {
      const ok = await deleteWatchAssignment(String(req.params.workspaceId), String(req.params.assignmentId));
      if (!ok) return fail(res, 404, 'Assignment not found', 'NOT_FOUND');
      res.json({ success: true });
    } catch {
      fail(res, 500, 'Failed to delete assignment', 'INTERNAL_ERROR');
    }
  },
);

// ── Share links ──────────────────────────────────────────────────────────────

router.get(
  '/:workspaceId/share-links',
  requireWorkspacePermission('team:manage'),
  async (req: Request, res: Response) => {
    try {
      const links = await listShareLinks(String(req.params.workspaceId));
      res.json({ success: true, data: links });
    } catch {
      fail(res, 500, 'Failed to list share links', 'INTERNAL_ERROR');
    }
  },
);

router.post(
  '/:workspaceId/share-links',
  requireWorkspacePermission('team:manage'),
  [
    body('domain').isString().isLength({ min: 4, max: 255 }),
    body('label').optional().isString().isLength({ max: 120 }),
    body('expiresInDays').optional({ nullable: true }).isInt({ min: 1, max: 365 }),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return fail(res, 400, 'Invalid share link payload', 'VALIDATION_ERROR');
    try {
      const link = await createShareLink({
        workspaceId: String(req.params.workspaceId),
        createdByUserId: String(req.user?.id || ''),
        domain: String(req.body.domain),
        label: req.body.label || null,
        expiresInDays: req.body.expiresInDays ? Number(req.body.expiresInDays) : null,
      });
      // The raw token appears in this response ONCE and is never retrievable again.
      res.status(201).json({ success: true, data: { ...link, shareUrl: `/share/${link.token}` } });
    } catch (err: any) {
      if (String(err?.message).includes('INVALID_DOMAIN')) {
        return fail(res, 400, 'Enter a valid domain (e.g. client-site.com)', 'INVALID_DOMAIN');
      }
      fail(res, 500, 'Failed to create share link', 'INTERNAL_ERROR');
    }
  },
);

router.delete(
  '/:workspaceId/share-links/:shareLinkId',
  requireWorkspacePermission('team:manage'),
  async (req: Request, res: Response) => {
    try {
      const ok = await revokeShareLink(
        String(req.params.workspaceId),
        String(req.params.shareLinkId),
        String(req.user?.id || ''),
      );
      if (!ok) return fail(res, 404, 'Share link not found or already revoked', 'NOT_FOUND');
      res.json({ success: true });
    } catch {
      fail(res, 500, 'Failed to revoke share link', 'INTERNAL_ERROR');
    }
  },
);

// ── Weekly digest ────────────────────────────────────────────────────────────

router.get('/:workspaceId/digest', async (req: Request, res: Response) => {
  try {
    const settings = await getDigestSettings(String(req.params.workspaceId));
    res.json({ success: true, data: settings });
  } catch {
    fail(res, 500, 'Failed to load digest settings', 'INTERNAL_ERROR');
  }
});

router.put(
  '/:workspaceId/digest',
  requireWorkspacePermission('team:manage'),
  [body('enabled').isBoolean()],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) return fail(res, 400, 'Invalid digest payload', 'VALIDATION_ERROR');
    try {
      const settings = await setDigestEnabled(
        String(req.params.workspaceId),
        Boolean(req.body.enabled),
        String(req.user?.id || ''),
      );
      res.json({ success: true, data: settings });
    } catch {
      fail(res, 500, 'Failed to update digest settings', 'INTERNAL_ERROR');
    }
  },
);

// Preview the digest payload in-app (no email) — any member.
router.get('/:workspaceId/digest/preview', async (req: Request, res: Response) => {
  try {
    const digest = await computeTeamDigest(String(req.params.workspaceId));
    res.json({ success: true, data: digest });
  } catch {
    fail(res, 500, 'Failed to compute digest', 'INTERNAL_ERROR');
  }
});

// Send the digest immediately — team managers only.
router.post(
  '/:workspaceId/digest/send',
  requireWorkspacePermission('team:manage'),
  async (req: Request, res: Response) => {
    try {
      const result = await sendDigestForWorkspace(String(req.params.workspaceId));
      res.json({ success: true, data: result });
    } catch {
      fail(res, 500, 'Failed to send digest', 'INTERNAL_ERROR');
    }
  },
);

export default router;
