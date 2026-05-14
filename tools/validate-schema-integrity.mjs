import fs from "node:fs";
import path from "node:path";

const repoRoot = process.cwd();

const sources = [
  {
    key: "db-migration-010",
    file: path.resolve(
      repoRoot,
      "server",
      "db",
      "migrations",
      "010_graph_knowledge_layer.sql",
    ),
    type: "sql",
  },
  {
    key: "src-migration-010",
    file: path.resolve(
      repoRoot,
      "server",
      "src",
      "migrations",
      "010_graph_knowledge_layer.sql",
    ),
    type: "sql",
  },
  {
    key: "runtime-bootstrap",
    file: path.resolve(repoRoot, "server", "src", "services", "postgresql.ts"),
    type: "ts",
  },
];

const blockedLegacySources = [
  path.resolve(repoRoot, "server", "db", "schema.sql"),
];

function assertFileExists(filePath, key) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`[schema-integrity] missing source (${key}): ${filePath}`);
  }
}

function extractSqlScansBlock(content) {
  const re = /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+scans\s*\(([^;]+?)\)\s*;/is;
  const m = content.match(re);
  return m ? String(m[1] || "") : "";
}

function ensureSqlGraphShape(content, key) {
  const scansBlock = extractSqlScansBlock(content);
  if (!scansBlock) {
    throw new Error(
      `[schema-integrity] ${key}: scans table declaration missing`,
    );
  }
  if (!/\bworkspace_id\b/i.test(scansBlock)) {
    throw new Error(`[schema-integrity] ${key}: scans.workspace_id missing`);
  }
  if (
    !/CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+idx_scans_workspace\s+ON\s+scans\s*\(\s*workspace_id\s*\)/i.test(
      content,
    )
  ) {
    throw new Error(`[schema-integrity] ${key}: idx_scans_workspace missing`);
  }
}

function ensureRuntimeBootstrapShape(content, key) {
  const checks = [
    {
      re: /CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+scans\s*\(/i,
      label: "scans table bootstrap",
    },
    {
      re: /ALTER\s+TABLE\s+scans\s+ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+workspace_id\s+UUID/i,
      label: "scans.workspace_id bootstrap ALTER",
    },
    {
      re: /CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+idx_scans_workspace\s+ON\s+scans\s*\(\s*workspace_id\s*\)/i,
      label: "idx_scans_workspace bootstrap index",
    },
    {
      re: /ALTER\s+TABLE\s+claims\s+ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+workspace_id\s+UUID/i,
      label: "claims.workspace_id bootstrap ALTER",
    },
  ];

  for (const check of checks) {
    if (!check.re.test(content)) {
      throw new Error(`[schema-integrity] ${key}: missing ${check.label}`);
    }
  }
}

try {
  for (const blockedPath of blockedLegacySources) {
    if (fs.existsSync(blockedPath)) {
      throw new Error(
        `[schema-integrity] blocked legacy schema source detected: ${blockedPath}. Keep canonical schema in additive migrations only.`,
      );
    }
  }

  for (const source of sources) {
    assertFileExists(source.file, source.key);
    const content = fs.readFileSync(source.file, "utf8");
    if (source.type === "sql") {
      ensureSqlGraphShape(content, source.key);
    } else {
      ensureRuntimeBootstrapShape(content, source.key);
    }
  }

  console.log(
    "[schema-integrity] ok: scans workspace schema is consistent across active paths",
  );
} catch (err) {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(msg);
  process.exit(1);
}
