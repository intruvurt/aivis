import {
  auditChargeFor,
  currentChargeMonth,
  refundFailedAuditCharge,
  type AuditCharge,
} from "../auditChargeRefund.js";
import {
  finishAuditList,
  getAuditListById,
  getAuditScore,
  listRunningAuditListIds,
  markRemainingNotRun,
  nextAuditListItem,
  touchAuditList,
  updateAuditListItem,
  type AuditListRow,
} from "./auditListDb.js";

/**
 * Runs a URL list one audit at a time: check the address, take 1 audit from
 * the plan (monthly allowance, then a pack credit), queue the full audit and
 * wait for it before the next URL. Each step is saved, so a restart resumes
 * without charging the same URL twice.
 */

export const OUT_OF_AUDITS_REASON =
  "No audits left this month and no pack credits.";
export const CANCELLED_REASON = "Stopped before this page was audited.";
const ITEM_TIMEOUT_MS = 20 * 60_000;
const POLL_MS = 5_000;

export interface AuditListDeps {
  validate(
    url: string,
  ): Promise<{ valid: boolean; url?: string; error?: string }>;
  /** Throws QuotaEnforcementError (or any error with code USAGE_LIMIT_REACHED) when nothing is left. */
  charge(args: {
    userId: string;
    traceId: string;
    tier: string;
  }): Promise<{ viaPackCredits: boolean }>;
  enqueue(args: {
    url: string;
    list: AuditListRow;
    itemId: string;
    charge: AuditCharge | undefined;
  }): Promise<string>;
  /** Gives back a failed audit's charge; once per audit id. */
  refund?(args: {
    auditId: string;
    userId: string;
    charge: AuditCharge;
    reason: string;
  }): Promise<boolean>;
  getJob(jobId: string): Promise<{ state: string; error?: string } | null>;
  getScore?(auditId: string): Promise<number | null>;
  sleep?(ms: number): Promise<void>;
  now?(): number;
  pollMs?: number;
}

const active = new Set<string>();

function chargeOf(item: {
  charged_at: string | null;
  charged_via: string | null;
}): AuditCharge | undefined {
  if (!item.charged_at) return undefined;
  if (item.charged_via !== "monthly" && item.charged_via !== "pack_credit")
    return undefined;
  return {
    via: item.charged_via,
    month: currentChargeMonth(new Date(item.charged_at)),
  };
}

export function isAuditListActive(listId: string): boolean {
  return active.has(listId);
}

function isOutOfAudits(err: any): boolean {
  return (
    err?.code === "USAGE_LIMIT_REACHED" || err?.name === "QuotaEnforcementError"
  );
}

export async function runAuditList(
  listId: string,
  deps: AuditListDeps,
): Promise<void> {
  if (active.has(listId)) return;
  active.add(listId);
  const sleep =
    deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = deps.now ?? (() => Date.now());
  const getScore = deps.getScore ?? getAuditScore;
  const pollMs = deps.pollMs ?? POLL_MS;
  const refund = deps.refund ?? refundFailedAuditCharge;

  try {
    for (;;) {
      const list = await getAuditListById(listId);
      if (!list) return;
      const item = await nextAuditListItem(listId);
      if (!item) {
        await finishAuditList(listId, "completed");
        return;
      }

      if (item.status === "waiting") {
        if (list.status !== "running") return;

        const checked = await deps.validate(item.url);
        if (!checked.valid || !checked.url) {
          await updateAuditListItem(item.id, {
            status: "failed",
            error: checked.error || "This address can't be audited.",
            finished_at: new Date().toISOString(),
          });
          continue;
        }

        let charge = chargeOf(item);
        if (!item.charged_at) {
          try {
            const charged = await deps.charge({
              userId: list.user_id,
              traceId: `auditlist:${item.id}`,
              tier: list.tier,
            });
            charge = auditChargeFor(charged.viaPackCredits);
            await updateAuditListItem(item.id, {
              charged_via: charge.via,
              charged_at: new Date().toISOString(),
            });
          } catch (err: any) {
            if (!isOutOfAudits(err)) throw err;
            await markRemainingNotRun(listId, OUT_OF_AUDITS_REASON);
            await finishAuditList(listId, "stopped", OUT_OF_AUDITS_REASON);
            return;
          }
        }

        const jobId = await deps.enqueue({
          url: checked.url,
          list,
          itemId: item.id,
          charge,
        });
        await updateAuditListItem(item.id, {
          status: "auditing",
          audit_id: jobId,
          started_at: new Date().toISOString(),
        });
        await touchAuditList(listId);
        continue;
      }

      // status === "auditing": wait for the queued audit to finish.
      const job = item.audit_id ? await deps.getJob(item.audit_id) : null;
      const startedMs = item.started_at ? Date.parse(item.started_at) : now();
      if (job?.state === "completed") {
        await updateAuditListItem(item.id, {
          status: "completed",
          score: await getScore(item.audit_id!),
          finished_at: new Date().toISOString(),
        });
      } else if (!job || job.state === "failed" || job.state === "dead") {
        const reason = job?.error
          ? String(job.error).slice(0, 240)
          : "The audit didn't finish.";
        const charge = chargeOf(item);
        // The queue refunds a failed job too; the refund runs once per audit
        // id, so this also covers a job record that expired before it was seen.
        let returned = false;
        if (charge && item.audit_id) {
          returned = await refund({
            auditId: item.audit_id,
            userId: list.user_id,
            charge,
            reason,
          })
            .then(() => true)
            .catch(() => false);
        }
        await updateAuditListItem(item.id, {
          status: "failed",
          error: returned
            ? `${reason.replace(/\.?\s*$/, ".")} The audit it used has been returned.`
            : reason,
          finished_at: new Date().toISOString(),
        });
      } else if (now() - startedMs > ITEM_TIMEOUT_MS) {
        await updateAuditListItem(item.id, {
          status: "failed",
          error:
            "The audit took longer than 20 minutes. It may still finish in your audit history.",
          finished_at: new Date().toISOString(),
        });
      } else {
        await sleep(pollMs);
      }
    }
  } catch (err: any) {
    console.error(
      `[AuditList] ${listId} stopped on error: ${err?.message || err}`,
    );
    await markRemainingNotRun(
      listId,
      "Stopped by an error. Start the list again to retry.",
    ).catch(() => undefined);
    await finishAuditList(listId, "stopped", "Stopped by an error.").catch(
      () => undefined,
    );
  } finally {
    active.delete(listId);
  }
}

export async function cancelAuditList(listId: string): Promise<void> {
  await markRemainingNotRun(listId, CANCELLED_REASON);
  await finishAuditList(listId, "cancelled", "Stopped by you.");
}

export async function resumeAuditLists(deps: AuditListDeps): Promise<number> {
  const ids = await listRunningAuditListIds();
  for (const id of ids) void runAuditList(id, deps);
  return ids.length;
}
