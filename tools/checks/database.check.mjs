import {
  aggregateChecks,
  makeEvidence,
  normalizeStatus,
  npmCommand,
  runCommand,
  testCheck,
} from "./utils.mjs";

export async function runDatabaseCheck({ root }) {
  const npm = npmCommand();
  const checks = [];

  const migration = runCommand(
    npm,
    ["--prefix", "server", "run", "check:migration"],
    { cwd: root },
  );
  checks.push({
    id: "migration-integrity",
    status: normalizeStatus(migration),
    reason:
      migration.status === 0
        ? "Migration integrity passed"
        : "Migration integrity failed",
    remediation: "Fix migration drift and database bootstrap inconsistencies.",
    evidence: makeEvidence(migration),
  });

  checks.push(
    testCheck(
      "db-audit-access",
      ["server/src/tests/auditAccess.db.test.ts"],
      root,
      "Fix DB ownership predicates in server/src/services/auditAccess.ts and related schema wiring.",
    ),
  );

  checks.push(
    testCheck(
      "db-adversarial-tenant-suite",
      ["server/src/tests/tenantIsolationAdversarial.db.test.ts"],
      root,
      "Fix cross-tenant persistence leakage in routes/services and rerun adversarial DB suite.",
    ),
  );

  return aggregateChecks("Database", checks);
}
