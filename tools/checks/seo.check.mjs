import fs from "node:fs";
import path from "node:path";
import {
  aggregateChecks,
  makeEvidence,
  normalizeStatus,
  npmCommand,
  runCommand,
} from "./utils.mjs";

export async function runSeoCheck({ root }) {
  const checks = [];
  const npm = npmCommand();

  const publicDir = path.join(root, "client", "public");
  const requiredFiles = ["sitemap.xml", "sitemap-index.xml", "robots.txt"];

  const missing = requiredFiles.filter(
    (f) => !fs.existsSync(path.join(publicDir, f)),
  );
  checks.push({
    id: "public-artifacts",
    status: missing.length === 0 ? "PASS" : "FAIL",
    reason:
      missing.length === 0
        ? "Required sitemap/robots files exist"
        : "Missing sitemap/robots artifacts",
    remediation:
      "Generate and commit sitemap.xml, sitemap-index.xml, and robots.txt in client/public.",
    evidence: { missing, requiredFiles },
  });

  const robotsPath = path.join(publicDir, "robots.txt");
  if (!fs.existsSync(robotsPath)) {
    checks.push({
      id: "ai-crawler-policy",
      status: "FAIL",
      reason: "robots.txt missing",
      remediation:
        "Add robots.txt with explicit policy entries for Googlebot, GPTBot, ClaudeBot, and PerplexityBot.",
      evidence: {},
    });
  } else {
    const robots = fs.readFileSync(robotsPath, "utf8");
    const crawlers = ["Googlebot", "GPTBot", "ClaudeBot", "PerplexityBot"];
    const missingCrawlers = crawlers.filter(
      (ua) => !new RegExp(`User-agent:\\s*${ua}`, "i").test(robots),
    );
    checks.push({
      id: "ai-crawler-policy",
      status: missingCrawlers.length === 0 ? "PASS" : "FAIL",
      reason:
        missingCrawlers.length === 0
          ? "AI crawler policies declared"
          : "Missing crawler declarations in robots.txt",
      remediation:
        "Declare User-agent sections for all required AI crawlers and ensure they are not globally blocked.",
      evidence: { missingCrawlers },
    });
  }

  const canonicalCheck = runCommand(
    npm,
    ["--prefix", "client", "run", "validate:canonical"],
    { cwd: root },
  );
  checks.push({
    id: "canonical-contract",
    status: normalizeStatus(canonicalCheck),
    reason:
      canonicalCheck.status === 0
        ? "Canonical URL contract passed"
        : "Canonical URL contract failed",
    remediation:
      "Fix canonical URL violations reported by client/scripts/check-url-canonical-contract.mjs.",
    evidence: makeEvidence(canonicalCheck),
  });

  const jsonLdCheck = runCommand(
    npm,
    ["--prefix", "client", "run", "validate:jsonld"],
    { cwd: root },
  );
  checks.push({
    id: "structured-data",
    status: normalizeStatus(jsonLdCheck),
    reason:
      jsonLdCheck.status === 0
        ? "Structured data validation passed"
        : "Structured data validation failed",
    remediation:
      "Fix JSON-LD/schema.org validation errors in homepage and content routes.",
    evidence: makeEvidence(jsonLdCheck),
  });

  const sitemapCheck = runCommand(
    npm,
    ["--prefix", "client", "run", "validate:sitemap"],
    { cwd: root },
  );
  checks.push({
    id: "sitemap-validity",
    status: normalizeStatus(sitemapCheck),
    reason:
      sitemapCheck.status === 0
        ? "Sitemap validation passed"
        : "Sitemap validation failed",
    remediation:
      "Regenerate sitemap entries and resolve malformed or missing URL entries.",
    evidence: makeEvidence(sitemapCheck),
  });

  return aggregateChecks("SEO/AEO Output", checks);
}
