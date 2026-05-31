import type { Request, Response, NextFunction } from 'express';
import type { BillingFeatureKey } from '../../../shared/billing/plans.js';
import {
  assertAnyFeature,
  assertFeature,
  assertAuditQuota,
  consumeAuditUsage,
  entitlementErrorResponse,
  getWorkspaceEntitlements,
} from '../services/entitlements.js';

function workspaceIdFromRequest(req: Request): string | null {
  return String((req as any).workspace?.id || req.headers['x-workspace-id'] || '').trim() || null;
}

export function requireBillingFeature(featureKey: BillingFeatureKey) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!(req as any).user?.id) {
      return res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });
    }
    const workspaceId = workspaceIdFromRequest(req);
    if (!workspaceId) {
      return res.status(401).json({ error: 'Workspace context required', code: 'AUTH_REQUIRED' });
    }
    try {
      await assertFeature(workspaceId, featureKey);
      return next();
    } catch (err) {
      const mapped = entitlementErrorResponse(err);
      if (mapped) return res.status(mapped.status).json(mapped.body);
      return next(err);
    }
  };
}

export function requireAnyBillingFeature(featureKeys: BillingFeatureKey[]) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!(req as any).user?.id) {
      return res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });
    }
    const workspaceId = workspaceIdFromRequest(req);
    if (!workspaceId) {
      return res.status(401).json({ error: 'Workspace context required', code: 'AUTH_REQUIRED' });
    }
    try {
      await assertAnyFeature(workspaceId, featureKeys);
      return next();
    } catch (err) {
      const mapped = entitlementErrorResponse(err);
      if (mapped) return res.status(mapped.status).json(mapped.body);
      return next(err);
    }
  };
}

export async function billingUsageGate(req: Request, res: Response, next: NextFunction) {
  if (!(req as any).user?.id) {
    return res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });
  }
  const workspaceId = workspaceIdFromRequest(req);
  if (!workspaceId) return next();
  try {
    await assertAuditQuota(workspaceId);
    const entitlements = await getWorkspaceEntitlements(workspaceId);
    (req as any).monthlyLimit = entitlements.auditLimit;
    (req as any).currentUsage = entitlements.usedAudits;
    (req as any).billingEntitlements = entitlements;
    return next();
  } catch (err) {
    const mapped = entitlementErrorResponse(err);
    if (mapped) return res.status(mapped.status).json(mapped.body);
    return next(err);
  }
}

export async function consumeBillingAuditUsage(req: Request, res: Response, next: NextFunction) {
  if ((req as any).usageSkipIncrement || (req as any).usingPackCredits) return next();
  const workspaceId = workspaceIdFromRequest(req);
  if (!workspaceId) return next();
  try {
    (req as any).billingEntitlements = await consumeAuditUsage(workspaceId);
    (req as any).usageSkipIncrement = true;
    return next();
  } catch (err) {
    const mapped = entitlementErrorResponse(err);
    if (mapped) return res.status(mapped.status).json(mapped.body);
    return next(err);
  }
}
