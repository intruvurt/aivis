import type { NextFunction, Request, Response } from 'express';
import { meetsMinimumTier } from '../../../shared/types.js';
import type { CanonicalTier, LegacyTier } from '../../../shared/types.js';
import { resolveEffectiveTier } from '../services/entitlementGuard.js';

export function requireTier(minimum: CanonicalTier) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = req.user;
      if (!user?.id) {
        return res.status(401).json({
          success: false,
          error: 'Authentication required.',
          code: 'AUTH_REQUIRED',
        });
      }

      const effectiveTier = await resolveEffectiveTier(user as any);
      if (!meetsMinimumTier(effectiveTier as CanonicalTier | LegacyTier, minimum)) {
        return res.status(403).json({
          success: false,
          error: `This feature requires an ${minimum} or higher plan.`,
          code: 'TIER_INSUFFICIENT',
          requiredTier: minimum,
          currentTier: effectiveTier,
        });
      }

      user.tier = effectiveTier;
      next();
    } catch (error) {
      next(error);
    }
  };
}
