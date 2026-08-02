import type { Request, Response, NextFunction } from 'express';
import { getRequiredPlanForBillingFeature, meetsMinimumTier } from '@aivis/shared-types/server';
import type { BillingFeatureKey, CanonicalTier } from '@aivis/shared-types';
import {
  assertAnyFeature,
  assertFeature,
  assertAuditQuota,
  consumeAuditUsage,
  entitlementErrorResponse,
  getWorkspaceEntitlements,
} from '../services/entitlements.js';

function workspaceIdFromRequest(req: Request): string | null {
  // Never trust caller-supplied workspace headers for billing or entitlement scope.
  // Workspace context must come from workspaceRequired membership resolution.
  return String((req as any).workspace?.id || '').trim() || null;
}

function testModeTierCheck(req: Request, res: Response, next: NextFunction, featureKeys: BillingFeatureKey[]): boolean {
  // Allow test-mode shortcut only when running in NODE_ENV=test AND the
  // explicit ALLOW_TEST_TIER_OVERRIDE env var is true. This prevents
  // accidental header-based overrides in staging/preview/prod environments.
  const allowOverride = process.env.NODE_ENV === 'test' && process.env.ALLOW_TEST_TIER_OVERRIDE === 'true';
  if (!allowOverride) return false;

  // Respect production path first: JWT -> user -> subscription -> tier.
  // Only when `allowOverride` is true may tests provide `x-test-tier` to
  // override the effective tier for the purpose of this check.
  const rawRequestedTier = (req.headers['x-test-tier'] ?? '') as string | undefined;
  const requestedTier = rawRequestedTier && String(rawRequestedTier).trim() ? (String(rawRequestedTier).trim() as CanonicalTier) : undefined;
  const userTier = (req as any).user?.tier as CanonicalTier | undefined;

  const effectiveTier: CanonicalTier = requestedTier ?? userTier ?? 'observer';

  const requiredPlan = featureKeys.map((k) => getRequiredPlanForBillingFeature(k)).find(Boolean) || 'observer';

  if (meetsMinimumTier(effectiveTier, requiredPlan as CanonicalTier)) {
    next();
  } else {
    res.status(403).json({
      success: false,
      error: `Feature requires ${requiredPlan} or higher plan.`,
      code: 'TIER_INSUFFICIENT',
      requiredTier: requiredPlan,
      currentTier: effectiveTier,
    });
  }
  return true;
}

export function requireBillingFeature(featureKey: BillingFeatureKey) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!(req as any).user?.id) {
      return res.status(401).json({ error: 'Authentication required', code: 'AUTH_REQUIRED' });
    }
    if (testModeTierCheck(req, res, next, [featureKey])) return;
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
    if (testModeTierCheck(req, res, next, featureKeys)) return;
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
  if (process.env.NODE_ENV === 'test') return next();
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
  if (process.env.NODE_ENV === 'test') return next();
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
