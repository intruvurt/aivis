import type { Request, Response, NextFunction } from 'express';
import {
  deriveTraceId,
  supervisorIntercept,
  type ExecutionContext,
} from '../services/executionContract.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function shouldBypass(req: Request): boolean {
  if (!req.path.startsWith('/api')) return true;
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) return true;
  if (req.path.startsWith('/api/auth')) return true;
  if (req.path === '/api/user/refresh') return true;
  if (req.path.includes('/webhook')) return true;
  return false;
}

export async function executionSupervisorGuard(req: Request, res: Response, next: NextFunction): Promise<void> {
  if (shouldBypass(req)) {
    next();
    return;
  }

  const traceId = deriveTraceId(req);
  res.setHeader('X-Trace-Id', traceId);

  const user = (req as any).user;
  const mcpUser = (req as any).mcpUserId;
  const userId = user?.id || mcpUser;

  // Skip supervisor enforcement for unauthenticated requests (no valid user ID)
  if (!userId) {
    next();
    return;
  }

  const ctx: ExecutionContext = {
    traceId,
    userId: String(userId),
    workspaceId: String((req as any).workspaceId || (req as any).mcpWorkspaceId || '' || null),
    action: `${req.method.toUpperCase()} ${req.path}`,
    source: req.path.startsWith('/api/mcp') ? 'mcp' : 'http',
    payload: req.body || {},
    metadata: {
      tier: String(user?.tier || (req as any).mcpTier || 'observer'),
      url: String(req.body?.url || ''),
    },
  };

  const decision = await supervisorIntercept(ctx);
  (req as any).executionDecision = decision;

  if (!decision.approved) {
    res.status(403).json({
      error: 'Execution rejected by supervisor policy',
      code: 'SUPERVISOR_REJECTED',
      traceId,
      trustScore: decision.trustScore,
      costScore: decision.costScore,
      verdict: decision.verdict,
    });
    return;
  }

  if (decision.modifiedPayload && typeof decision.modifiedPayload === 'string') {
    (req as any).supervisorSanitizedOutput = decision.modifiedPayload;
  }

  next();
}
