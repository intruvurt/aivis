import fs from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();
const keywordIndexPath = path.resolve(
  repoRoot,
  "client",
  "src",
  "data",
  "keywordPages",
  "index.ts",
);
const evidenceIndexPath = path.resolve(
  repoRoot,
  "client",
  "src",
  "data",
  "evidenceClusters",
  "index.ts",
);
const manifestPath = path.resolve(
  repoRoot,
  "client",
  "generated",
  "route-manifest.json",
);

function readCountFromComment(filePath, label) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`${label} file not found: ${filePath}`);
  }
  const content = fs.readFileSync(filePath, "utf8");
  const match = content.match(/\((\d+)\s+total\)/i);
  if (!match) {
    throw new Error(`${label} total count annotation missing in ${filePath}`);
  }
  return Number(match[1]);
}

const keywordCount = readCountFromComment(keywordIndexPath, "keyword route");
const evidenceCount = readCountFromComment(evidenceIndexPath, "evidence route");
const totalGenerated = keywordCount + evidenceCount;
const requiredFloor = 100;

if (totalGenerated < requiredFloor) {
  console.error(
    `[route-manifest] generated route floor check failed: ${totalGenerated} < ${requiredFloor}`,
  );
  process.exit(1);
}

const payload = {
  generated_at: new Date().toISOString(),
  required_floor: requiredFloor,
  totals: {
    keyword_pages: keywordCount,
    evidence_pages: evidenceCount,
    generated_routes: totalGenerated,
  },
};

fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
fs.writeFileSync(manifestPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

console.log(
  `[route-manifest] ok (keyword=${keywordCount}, evidence=${evidenceCount}, total=${totalGenerated})`,
);
