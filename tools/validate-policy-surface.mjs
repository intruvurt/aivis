import fs from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

const rootLlms = path.resolve(repoRoot, "llms.txt");
const publicLlms = path.resolve(repoRoot, "client", "public", "llms.txt");
const robotsPath = path.resolve(repoRoot, "client", "public", "robots.txt");
const sitemapPath = path.resolve(repoRoot, "client", "public", "sitemap.xml");
const sitemapCorePath = path.resolve(
  repoRoot,
  "client",
  "public",
  "sitemap-core.xml",
);

function readUtf8(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Required file missing: ${filePath}`);
  }
  return fs.readFileSync(filePath, "utf8");
}

function normalize(text) {
  return text.replace(/\r\n/g, "\n").trim();
}

function assertNoMatch(haystack, needle, label) {
  if (haystack.includes(needle)) {
    throw new Error(`${label} contains forbidden token: ${needle}`);
  }
}

function main() {
  const rootLlmsText = normalize(readUtf8(rootLlms));
  const publicLlmsText = normalize(readUtf8(publicLlms));

  if (rootLlmsText !== publicLlmsText) {
    throw new Error(
      "llms.txt drift detected between root and client/public copies",
    );
  }

  const robotsText = readUtf8(robotsPath);
  const sitemapText = readUtf8(sitemapPath);
  const sitemapCoreText = readUtf8(sitemapCorePath);

  assertNoMatch(robotsText, "Allow: /partnership-terms", "robots.txt");
  assertNoMatch(
    sitemapText,
    "https://aivis.biz/partnership-terms",
    "sitemap.xml",
  );
  assertNoMatch(
    sitemapCoreText,
    "https://aivis.biz/partnership-terms",
    "sitemap-core.xml",
  );

  console.log(
    "[policy-surface] ok: llms parity + private route exposure checks passed",
  );
}

try {
  main();
} catch (error) {
  console.error(`[policy-surface] failed: ${error.message}`);
  process.exit(1);
}
