import {
  aggregateChecks,
  makeEvidence,
  normalizeStatus,
  npmCommand,
  runCommand,
} from "./utils.mjs";

export async function runBuildCheck({ root }) {
  const npm = npmCommand();
  const checks = [];

  const shared = runCommand(npm, ["run", "build:shared"], { cwd: root });
  checks.push({
    id: "build-shared",
    status: normalizeStatus(shared),
    reason: shared.status === 0 ? "Shared build passed" : "Shared build failed",
    remediation:
      "Fix shared package compile/runtime contract errors and rerun build:shared.",
    evidence: makeEvidence(shared),
  });

  const workers = runCommand(npm, ["run", "build:workers"], { cwd: root });
  checks.push({
    id: "build-workers",
    status: normalizeStatus(workers),
    reason:
      workers.status === 0 ? "Workers build passed" : "Workers build failed",
    remediation:
      "Fix worker build errors in workers/* and tools/build-workers.cjs.",
    evidence: makeEvidence(workers),
  });

  const client = runCommand(npm, ["--prefix", "client", "run", "build"], {
    cwd: root,
  });
  checks.push({
    id: "build-client",
    status: normalizeStatus(client),
    reason: client.status === 0 ? "Client build passed" : "Client build failed",
    remediation:
      "Fix client compile errors and route intelligence validation failures.",
    evidence: makeEvidence(client),
  });

  const server = runCommand(npm, ["--prefix", "server", "run", "build"], {
    cwd: root,
  });
  checks.push({
    id: "build-server",
    status: normalizeStatus(server),
    reason: server.status === 0 ? "Server build passed" : "Server build failed",
    remediation:
      "Fix server TypeScript build failures and rebuild server artifacts.",
    evidence: makeEvidence(server),
  });

  const typecheck = runCommand(npm, ["run", "typecheck"], { cwd: root });
  checks.push({
    id: "typecheck-monorepo",
    status: normalizeStatus(typecheck),
    reason:
      typecheck.status === 0
        ? "Monorepo typecheck passed"
        : "Monorepo typecheck failed",
    remediation:
      "Resolve TypeScript diagnostics in client/server before release.",
    evidence: makeEvidence(typecheck),
  });

  return aggregateChecks("Build", checks);
}
