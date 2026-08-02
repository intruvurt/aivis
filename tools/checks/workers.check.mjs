import { aggregateChecks, testCheck } from "./utils.mjs";

export async function runWorkersCheck({ root }) {
  const checks = [];

  checks.push(
    testCheck(
      "worker-recovery-semantics",
      ["server/src/tests/paidJobsWorkerRecovery.test.ts"],
      root,
      "Fix worker crash/retry/recovery semantics in paidJobsService and workers.",
    ),
  );

  checks.push(
    testCheck(
      "worker-idempotency-integration",
      ["server/src/tests/paidJobs.integration.test.ts"],
      root,
      "Fix idempotency and stale lock recovery in paid_jobs persistence and claim logic.",
    ),
  );

  checks.push(
    testCheck(
      "queue-observability",
      ["server/src/tests/queueObservability.test.ts"],
      root,
      "Fix queue observability, replay markers, and worker event contracts.",
    ),
  );

  return aggregateChecks("Worker Recovery", checks);
}
