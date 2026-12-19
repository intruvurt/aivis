/**
 * "Full audit" depth for monitors (scheduled rescans and competitor checks).
 *
 * The user picks the depth per monitor (owner decision, 18 Dec 2026):
 *  - quick: fresh crawl + rule-engine score, no AI, no scan used.
 *  - full:  the normal audit pipeline through the audit queue. It counts as one
 *           monthly audit (or one pack credit), exactly like a user-started
 *           audit, and a final failure is refunded by the audit worker.
 */
import { TIER_LIMITS } from '@aivis/shared-types';
import { enqueueAuditJob } from '../infra/queues/auditQueue.js';
import { auditChargeFor } from './auditChargeRefund.js';
import { enforceAuditQuotaOrThrow, QuotaEnforcementError } from './quotaEnforcement.js';

export type FullAuditDeps = {
  charge: typeof enforceAuditQuotaOrThrow;
  enqueue: typeof enqueueAuditJob;
};

const defaultDeps: FullAuditDeps = { charge: enforceAuditQuotaOrThrow, enqueue: enqueueAuditJob };

export type FullAuditResult =
  | { queued: true; jobId: string; via: 'monthly' | 'pack_credit' }
  | { queued: false; reason: string };

export async function queueFullMonitorAudit(
  args: {
    userId: string;
    workspaceId: string;
    url: string;
    tier: string;
    /** Stable id of the monitor run, so a retry never charges twice. */
    runKey: string;
  },
  deps: FullAuditDeps = defaultDeps,
): Promise<FullAuditResult> {
  let viaPackCredits = false;
  try {
    const r = await deps.charge({
      userId: args.userId,
      traceId: `monitor:${args.runKey}`,
      tierHint: args.tier,
      actionLabel: 'monitor_full_audit',
    });
    viaPackCredits = r.viaPackCredits;
  } catch (err: any) {
    if (err instanceof QuotaEnforcementError) {
      return { queued: false, reason: 'No monthly audits or pack credits left for a full audit' };
    }
    throw err;
  }

  const tier = String(args.tier || 'observer').toLowerCase();
  const charge = auditChargeFor(viaPackCredits);
  const jobId = await deps.enqueue({
    url: args.url,
    userId: args.userId,
    workspaceId: args.workspaceId,
    priority: 'normal',
    tier,
    pagesPerScan: (TIER_LIMITS as any)[tier]?.pagesPerScan ?? TIER_LIMITS.observer.pagesPerScan,
    traceId: `monitor:${args.runKey}`,
    idempotencyKey: `monitor:${args.runKey}`,
    quotaSource: 'atomic-check',
    quotaVerifiedAt: new Date().toISOString(),
    charge,
  });
  return { queued: true, jobId, via: charge.via };
}
