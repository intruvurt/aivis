import type { NextFunction, Request, Response } from 'express';
import { meetsMinimumTier } from '../../../shared/types.js';
import type { CanonicalTier, LegacyTier } from '../../../shared/types.js';

export function requireTier(minimum: CanonicalTier) {
  return (req: Request, res: Response, next: NextFunction) => {
    const userTier = (req.user?.tier || 'observer') as CanonicalTier | LegacyTier;
    if (!meetsMinimumTier(userTier, minimum)) {
      return res.status(403).json({
        success: false,
        error: `This feature requires an ${minimum} or higher plan.`,
        code: 'TIER_INSUFFICIENT',
        requiredTier: minimum,
      });
    }
    next();
  };
}
