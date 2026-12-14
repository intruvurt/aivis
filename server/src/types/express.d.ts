import "express";
import type { AuditQueryContext } from '../services/auditPersistenceService.js';
import type { RuntimeContext } from '../services/tenantContext.js';
import type { BixAuditContext } from '../middleware/bixAuditContext.js';

declare global {
  namespace Express {
    interface User {
      id: string;
      email?: string;
      name?: string;
      role?: string;
      tier?: string;
      is_verified?: boolean;
      password_hash?: string | null;
      isActive?: boolean;
      stripe_subscription_id?: string | null;
    }

    interface Request {
      traceId?: string;
      spanId?: string;
      parentSpanId?: string;
      log?: {
        info: (message: string, meta?: Record<string, unknown>) => void;
        warn: (message: string, meta?: Record<string, unknown>) => void;
        error: (message: string, meta?: Record<string, unknown>) => void;
      };
      user?: User;
      userId?: string;
      tier?: string;
      monthlyLimit?: number;
      currentUsage?: number;
      usingPackCredits?: boolean;
      entitlements?: Record<string, any>;
      workspace?: {
        id: string;
        name: string;
        role: 'owner' | 'admin' | 'member' | 'viewer';
        isDefault: boolean;
      };
      organization?: {
        id: string;
        name: string;
      };
      usageSkipIncrement?: boolean;
      usageGateCacheHit?: boolean;
      usageReservationId?: string;
      /** usage_daily increments made by this request (for refunds on non-billable outcomes). */
      usageDailyIncrements?: number;
      queryContext?: AuditQueryContext;
      preloadedAnalysisCache?: Record<string, any> | null;
      tenantId?: string;
      runtimeCtx?: RuntimeContext;
      bixAuditContext?: BixAuditContext;
    }
  }
}

export { };
