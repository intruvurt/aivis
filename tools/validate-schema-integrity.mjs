import fs from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();
const schemaPath = path.resolve(repoRoot, "server", "db", "schema.sql");

if (!fs.existsSync(schemaPath)) {
  console.error(`[schema-integrity] schema file not found: ${schemaPath}`);
  process.exit(1);
}

const content = fs.readFileSync(schemaPath, "utf8");
const tableRegex =
  /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([a-zA-Z0-9_]+)/gi;

const tableCounts = new Map();
let match;
while ((match = tableRegex.exec(content)) !== null) {
  const tableName = String(match[1] || "")
    .trim()
    .toLowerCase();
  if (!tableName) continue;
  tableCounts.set(tableName, (tableCounts.get(tableName) || 0) + 1);
}

const duplicates = Array.from(tableCounts.entries()).filter(
  ([, count]) => count > 1,
);
if (duplicates.length > 0) {
  const dupText = duplicates
    .map(([name, count]) => `${name} (${count})`)
    .join(", ");
  console.error(
    `[schema-integrity] duplicate table declarations detected: ${dupText}`,
  );
  process.exit(1);
}

const eventsCount = tableCounts.get("events") || 0;
if (eventsCount !== 1) {
  console.error(
    `[schema-integrity] expected exactly one events table declaration, found ${eventsCount}`,
  );
  process.exit(1);
}

console.log("[schema-integrity] ok");
