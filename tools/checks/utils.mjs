import { spawnSync } from "node:child_process";

export function npmCommand() {
  return process.platform === "win32" ? "npm.cmd" : "npm";
}

export function runCommand(command, args, options = {}) {
  const proc = spawnSync(command, args, {
    cwd: options.cwd,
    shell: process.platform === "win32",
    env: options.env ? { ...process.env, ...options.env } : process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  return {
    status: typeof proc.status === "number" ? proc.status : 1,
    stdout: String(proc.stdout || ""),
    stderr: String(proc.stderr || ""),
    error: proc.error ? String(proc.error.message || proc.error) : null,
  };
}

export function truncate(output, max = 10 * 1024) {
  return String(output || "").slice(0, max);
}

export function normalizeStatus(runResult) {
  return runResult.status === 0 ? "PASS" : "FAIL";
}

export function makeEvidence(runResult, extra = {}) {
  return {
    ...extra,
    stdout: truncate(runResult.stdout),
    stderr: truncate(runResult.stderr),
    exitCode: runResult.status,
    error: runResult.error,
  };
}

export function requiredEnvReport(requiredKeys) {
  const missing = [];
  for (const key of requiredKeys) {
    if (!String(process.env[key] || "").trim()) {
      missing.push(key);
    }
  }
  return {
    missing,
    present: requiredKeys.filter((k) => !missing.includes(k)),
  };
}

export function aggregateChecks(domainName, checks) {
  const failing = checks.filter((c) => c.status !== "PASS");
  return {
    name: domainName,
    status: failing.length === 0 ? "PASS" : "FAIL",
    checks,
    evidence: checks.map((c) => `${c.id}: ${c.status}`),
    blockers: failing.map((c) => ({
      check: c.id,
      remediation:
        c.remediation || "Fix the failing check and re-run production:verify.",
      details: c.reason,
    })),
  };
}

export function testCheck(id, files, root, remediation, npmPrefix = "server") {
  const npm = npmCommand();
  // vitest runs with cwd = <npmPrefix> (via --prefix), so its `include`
  // (`src/tests/**/*.test.ts`) and any explicit file args are resolved
  // relative to that directory. Strip the `<npmPrefix>/` prefix from the
  // root-relative file paths so vitest can actually locate them.
  const prefix = `${npmPrefix}/`;
  const relFiles = files.map((f) =>
    f.startsWith(prefix) ? f.slice(prefix.length) : f,
  );
  const result = runCommand(
    npm,
    ["--prefix", npmPrefix, "run", "test", "--", ...relFiles],
    { cwd: root },
  );
  return {
    id,
    status: normalizeStatus(result),
    reason: result.status === 0 ? `${id} passed` : `${id} failed`,
    remediation,
    evidence: makeEvidence(result, { files }),
  };
}
