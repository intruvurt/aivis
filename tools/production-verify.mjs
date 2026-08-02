#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runInfrastructureCheck } from "./checks/infrastructure.check.mjs";
import { runBuildCheck } from "./checks/build.check.mjs";
import { runDatabaseCheck } from "./checks/database.check.mjs";
import { runTenancyCheck } from "./checks/tenancy.check.mjs";
import { runAuthorizationCheck } from "./checks/authorization.check.mjs";
import { runBillingCheck } from "./checks/billing.check.mjs";
import { runWorkersCheck } from "./checks/workers.check.mjs";
import { runProvenanceCheck } from "./checks/provenance.check.mjs";
import { runSecurityCheck } from "./checks/security.check.mjs";
import { runSeoCheck } from "./checks/seo.check.mjs";
import { runFunnelCheck } from "./checks/funnel.check.mjs";
import { runEvidenceMeteringCheck } from "./checks/evidence-metering.check.mjs";
import { runCreditLedgerCheck } from "./checks/credit-ledger.check.mjs";
import { runBillingAlignmentCheck } from "./checks/billing-alignment.check.mjs";
import { runExtractionIdempotencyCheck } from "./checks/extraction-idempotency.check.mjs";
import { runEvidenceBillingCheck } from "./checks/evidence-billing.check.mjs";
import { runCreditPurchaseFlowCheck } from "./checks/credit-purchase-flow.check.mjs";
import { runRefundHandlingCheck } from "./checks/refund-handling.check.mjs";
import { runUsageAnalyticsCheck } from "./checks/usage-analytics.check.mjs";
import { runExtractionAbuseControlsCheck } from "./checks/extraction-abuse-controls.check.mjs";
import { runTierContractParityCheck } from "./checks/tier-contract-parity.check.mjs";
import { runCitationReproducibilityCheck } from "./checks/citation-reproducibility.check.mjs";
import { runEmbeddingIntegrityCheck } from "./checks/embedding-integrity.check.mjs";
import { runUiLanguageLeakageCheck } from "./checks/ui-language-leakage.check.mjs";
import { runAnalyzeRuntimeChainCheck } from "./checks/analyze-runtime-chain.check.mjs";
import { runTenantBoundaryCheck } from "./checks/tenant-boundary.check.mjs";
import { runCitationIntegrityCheck } from "./checks/citation-integrity.check.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function toResultText(report) {
  const lines = [];
  lines.push("AIVis Production Readiness");
  lines.push("");

  for (const domain of report.domains) {
    lines.push(`${domain.name.padEnd(20, " ")} ${domain.status}`);
  }

  lines.push("");
  lines.push("Launch Decision:");
  lines.push("");
  lines.push(report.launchDecision);

  if (report.launchDecision !== "READY") {
    lines.push("");
    lines.push("Blockers:");
    lines.push("");
    for (const blocker of report.blockers) {
      lines.push(`- ${blocker.domain} :: ${blocker.check}`);
      lines.push(`  remediation: ${blocker.remediation}`);
    }
  }

  return lines.join("\n");
}

async function main() {
  const report = {
    generatedAt: new Date().toISOString(),
    launchDecision: "NOT READY",
    domains: [],
    blockers: [],
  };

  const ctx = { root };

  const domainChecks = [
    runInfrastructureCheck,
    runBuildCheck,
    runDatabaseCheck,
    runTenancyCheck,
    runTenantBoundaryCheck,
    runAnalyzeRuntimeChainCheck,
    runAuthorizationCheck,
    runBillingCheck,
    runWorkersCheck,
    runProvenanceCheck,
    runEvidenceMeteringCheck,
    runCreditLedgerCheck,
    runBillingAlignmentCheck,
    runExtractionIdempotencyCheck,
    runEvidenceBillingCheck,
    runCreditPurchaseFlowCheck,
    runRefundHandlingCheck,
    runUsageAnalyticsCheck,
    runExtractionAbuseControlsCheck,
    runTierContractParityCheck,
    runCitationReproducibilityCheck,
    runCitationIntegrityCheck,
    runEmbeddingIntegrityCheck,
    runUiLanguageLeakageCheck,
    runSecurityCheck,
    runSeoCheck,
    runFunnelCheck,
  ];

  for (const runDomainCheck of domainChecks) {
    const domain = await runDomainCheck(ctx);
    report.domains.push(domain);
    if (domain.status !== "PASS") {
      for (const blocker of domain.blockers || []) {
        report.blockers.push({
          domain: domain.name,
          check: blocker.check,
          remediation: blocker.remediation,
          details: blocker.details,
        });
      }
    }
  }

  report.launchDecision = report.blockers.length === 0 ? "READY" : "NOT READY";

  const docsDir = path.join(root, "docs");
  if (!fs.existsSync(docsDir)) fs.mkdirSync(docsDir, { recursive: true });

  const statusPath = path.join(docsDir, "production-status.json");
  fs.writeFileSync(statusPath, JSON.stringify(report, null, 2), "utf8");

  const textPath = path.join(docsDir, "production-status.txt");
  fs.writeFileSync(textPath, toResultText(report), "utf8");

  console.log(toResultText(report));
  console.log("");
  console.log(`Artifact written: ${path.relative(root, statusPath)}`);

  if (report.launchDecision !== "READY") {
    process.exit(2);
  }

  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
