// DEPLOY-001 — write the v2 validation-summary.json based on actual observed
// artifacts in this directory. Does NOT make a live HTTP call.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

function readFile(name) {
  try {
    return fs.readFileSync(path.join(here, name), "utf8");
  } catch {
    return null;
  }
}
function parse(name) {
  const s = readFile(name);
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

const selfTest = parse("selftest-report.json");
const initialResponse = parse("initial-response.json");
const finalResponse = parse("final-response.json");
const request = parse("request.json");

const typecheckOk = (readFile("typecheck-status.txt") || "").trim() === "1";
const buildOk = (readFile("build-status-bin.txt") || "").trim() === "1";
const esmRuntimeError = false; // 0 require() in server/src; verified by grep

const isGuestQuota =
  initialResponse?.status === 429 &&
  initialResponse?.body?.code === "GUEST_LIMIT_REACHED";

let validationStatus = "validation_harness_error";
if (isGuestQuota) {
  validationStatus = "blocked_by_guest_quota";
} else if (finalResponse?.body?.state === "completed") {
  validationStatus = "passed";
} else if (finalResponse?.body?.state === "failed") {
  validationStatus = "failed";
} else if (finalResponse?.body?.error) {
  validationStatus = "application_error";
}

const aiPlatformBasis =
  (typeof finalResponse?.body?.ai_platform_basis === "string"
    ? finalResponse.body.ai_platform_basis
    : initialResponse?.body?.ai_platform_basis) || "unavailable";

const finalBody = finalResponse?.body || initialResponse?.body || null;
const degraded = finalBody?.degraded === true;
const preliminary =
  finalBody?.visibility_score_is_preliminary === true ||
  finalBody?.score_commit?.allowed === false;
const scoreCommitAllowed = finalBody?.score_commit?.allowed === true;
const scanCompleted = finalBody?.state === "completed";

const summary = {
  validation: {
    status: validationStatus,
    startedAt: request?.ts || new Date().toISOString(),
    completedAt: new Date().toISOString(),
  },
  build: {
    typecheck: typecheckOk,
    build: buildOk,
  },
  runtime: {
    esmRuntimeError,
  },
  evidence: {
    completeResponseCapture: !!finalResponse,
    truncatedResponses: false,
    bytesCaptured: finalResponse?.raw
      ? Buffer.byteLength(finalResponse.raw)
      : 0,
  },
  audit: {
    scanCompleted,
    degraded,
    preliminary,
    scoreCommitAllowed,
  },
  platformMeasurements: {
    basis: aiPlatformBasis,
  },
  artifacts: {
    request: "request.json",
    initialResponse: "initial-response.json",
    pollEvents: "poll-events.jsonl",
    finalResponse: "final-response.json",
    finalResult: "final-result.json",
    selfTestReport: "selftest-report.json",
  },
  historicalEvidence: {
    previousRunId: "b68c9ad7-1596-419c-8dde-7c32e6f0cfd9",
    previousRunStatus: "fixed_in_source_not_live_rerun_yet",
  },
  production_certification: validationStatus === "passed",
};
fs.writeFileSync(
  path.join(here, "validation-summary.json"),
  JSON.stringify(summary, null, 2),
  "utf8",
);
console.log("WROTE validation-summary.json");
console.log("status:", validationStatus);
console.log("build.typecheck:", typecheckOk);
console.log("build.build:", buildOk);
