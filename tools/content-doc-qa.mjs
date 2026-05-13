#!/usr/bin/env node
import fs from "fs";
import path from "path";

const ROOT = process.cwd();

const SOURCE_LIBRARY_PATH = path.join(
  ROOT,
  "docs",
  "CONTENT_EXTERNAL_SOURCE_LIBRARY_BY_CLUSTER.md",
);
const LINK_CONTRACT_PATH = path.join(
  ROOT,
  "docs",
  "CONTENT_INTERNAL_LINKING_ARCHITECTURE_BY_CLUSTER.md",
);
const RECONCILIATION_PATH = path.join(
  ROOT,
  "docs",
  "CONTENT_RECONCILIATION_BACKLOG_AT_RISK_PAGES.md",
);

const args = process.argv.slice(2);
if (args.length === 0) {
  console.log("[content-doc-qa] No files provided. Skipping.");
  process.exit(0);
}

const fileExists = (p) => {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
};

for (const requiredPath of [
  SOURCE_LIBRARY_PATH,
  LINK_CONTRACT_PATH,
  RECONCILIATION_PATH,
]) {
  if (!fileExists(requiredPath)) {
    console.error(
      `[content-doc-qa] Missing required contract file: ${requiredPath}`,
    );
    process.exit(1);
  }
}

const sourceLibrary = fs.readFileSync(SOURCE_LIBRARY_PATH, "utf8");
const linkContract = fs.readFileSync(LINK_CONTRACT_PATH, "utf8");
const reconciliation = fs.readFileSync(RECONCILIATION_PATH, "utf8");

const extractHttpUrls = (text) => {
  const matches = text.match(/https?:\/\/[^\s)]+/g) || [];
  return Array.from(new Set(matches.map((u) => u.trim())));
};

const allowedSourceUrls = new Set(extractHttpUrls(sourceLibrary));

const getCoreLinks = (text) => {
  const marker = "Every blog post must include these 8 core links:";
  const markerIndex = text.indexOf(marker);
  if (markerIndex === -1) {
    return [
      "/methodology",
      "/methodology#caps",
      "/guide",
      "/faq",
      "/analyze",
      "/what-is-cite-ledger",
      "/what-is-brag-evidence",
      "/pricing",
    ];
  }

  const after = text.slice(markerIndex + marker.length);
  const untilNextHeader = after.split("\n## ")[0];
  const links = (untilNextHeader.match(/-\s+(\/[^\s]+)/g) || []).map((line) =>
    line.replace(/^-\s+/, "").trim(),
  );

  return links.length > 0
    ? links
    : [
        "/methodology",
        "/methodology#caps",
        "/guide",
        "/faq",
        "/analyze",
        "/what-is-cite-ledger",
        "/what-is-brag-evidence",
        "/pricing",
      ];
};

const coreLinks = getCoreLinks(linkContract);

const queuedRoutes = Array.from(
  new Set(
    (
      reconciliation.match(
        /^\|\s*(\/[\w\-\/]+)\s*\|[^|]*\|\s*queued\s*\|/gim,
      ) || []
    )
      .map((row) => {
        const m = row.match(/^\|\s*(\/[\w\-\/]+)\s*\|/i);
        return m ? m[1] : null;
      })
      .filter(Boolean),
  ),
);

const failures = [];
let checked = 0;
let skipped = 0;

const isNonArticleDraft = (relativePath) => {
  const normalized = String(relativePath || "")
    .replace(/\\/g, "/")
    .toLowerCase();
  const fileName = path.basename(normalized);

  // Known operational tracker docs that are not article drafts.
  if (fileName === "sub-page-queue.md") return true;

  // Generic queue/registry planning files should not be validated as publishable articles.
  if (/(^|[-_])(queue|registry)([-_]|\.mdx?$)/i.test(fileName)) return true;

  return false;
};

for (const relPath of args) {
  const absolutePath = path.isAbsolute(relPath)
    ? relPath
    : path.join(ROOT, relPath);
  if (!fileExists(absolutePath)) {
    continue;
  }

  if (isNonArticleDraft(relPath)) {
    skipped += 1;
    console.log(`[content-doc-qa] Skipping non-article draft: ${relPath}`);
    continue;
  }

  const content = fs.readFileSync(absolutePath, "utf8");
  checked += 1;

  const urlsInDraft = new Set(extractHttpUrls(content));
  const matchingExternalCitations = Array.from(urlsInDraft).filter((url) =>
    allowedSourceUrls.has(url),
  );

  if (matchingExternalCitations.length < 2) {
    failures.push({
      file: relPath,
      message: `Minimum external cluster citations failed: found ${matchingExternalCitations.length}, require at least 2 approved source URLs.`,
    });
  }

  const missingCoreLinks = coreLinks.filter(
    (requiredLink) => !content.includes(requiredLink),
  );
  if (missingCoreLinks.length > 0) {
    failures.push({
      file: relPath,
      message: `Required core links missing: ${missingCoreLinks.join(", ")}`,
    });
  }

  const queuedTargetsUsed = queuedRoutes.filter((route) =>
    content.includes(route),
  );
  if (queuedTargetsUsed.length > 0) {
    failures.push({
      file: relPath,
      message: `Draft links target queued at-risk routes: ${queuedTargetsUsed.join(", ")}. Resolve destination backlog first or remove links.`,
    });
  }
}

if (checked === 0) {
  if (skipped > 0) {
    console.log(
      `[content-doc-qa] Only non-article draft files detected (${skipped} skipped). Skipping.`,
    );
  } else {
    console.log("[content-doc-qa] No readable files to validate. Skipping.");
  }
  process.exit(0);
}

if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`::error file=${failure.file}::${failure.message}`);
  }
  console.error(
    `[content-doc-qa] Failed ${failures.length} checks across ${checked} file(s).`,
  );
  process.exit(1);
}

console.log(
  `[content-doc-qa] Passed all checks for ${checked} file(s).${skipped > 0 ? ` (${skipped} non-article file(s) skipped)` : ""}`,
);
