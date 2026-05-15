import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import pg from "pg";

const { Client } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function normalizeConnectionString(rawUrl, tlsMode = "compat") {
  const value = String(rawUrl || "").trim();
  if (!value) return null;
  try {
    const parsed = new URL(value);
    // The pg parser may enforce sslmode semantics from URL params. Normalize
    // here so this script controls TLS behavior without global env overrides.
    parsed.searchParams.delete("channel_binding");
    if (tlsMode === "strict") {
      parsed.searchParams.set("sslmode", "verify-full");
    } else {
      parsed.searchParams.set("sslmode", "no-verify");
    }
    return parsed.toString();
  } catch {
    return value;
  }
}

function resolveTlsMode() {
  const raw = String(process.env.BACKFILL_TLS_MODE || "compat").toLowerCase();
  return raw === "strict" ? "strict" : "compat";
}

function buildPgConfig(connectionString, tlsMode) {
  return {
    connectionString: normalizeConnectionString(connectionString, tlsMode),
    ssl: {
      rejectUnauthorized: tlsMode === "strict",
    },
  };
}

function loadEnv() {
  const envPath = path.join(ROOT, "server", ".env");
  if (!fs.existsSync(envPath)) return;
  const env = fs.readFileSync(envPath, "utf-8");
  for (const line of env.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
}

function normalizeUrl(url) {
  const raw = String(url || "").trim();
  if (!raw) return null;
  try {
    const candidate = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    const parsed = new URL(candidate);
    parsed.hash = "";
    parsed.pathname = parsed.pathname.replace(/\/+$/, "") || "/";
    return parsed.toString().replace(/\/$/, "").toLowerCase();
  } catch {
    return null;
  }
}

function canonicalDomain(url) {
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return null;
  }
}

function fingerprint(sourceKind, normalizedUrl, createdAt, visibilityScore) {
  const createdKey = createdAt ? new Date(createdAt).toISOString() : "na";
  const scoreKey = Number.isFinite(Number(visibilityScore))
    ? Number(visibilityScore)
    : "na";
  return `${sourceKind}|${normalizedUrl}|${createdKey}|${scoreKey}`;
}

async function ensureTargetSchema(client) {
  await client.query(`
    CREATE TABLE IF NOT EXISTS benchmark_corpus_imports (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      source_type TEXT NOT NULL,
      source_key TEXT NOT NULL UNIQUE,
      url TEXT NOT NULL,
      normalized_url TEXT NOT NULL,
      canonical_domain TEXT,
      visibility_score INTEGER,
      result JSONB,
      source_created_at TIMESTAMPTZ,
      imported_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);
  await client.query(
    `CREATE INDEX IF NOT EXISTS idx_benchmark_corpus_imports_normalized_url ON benchmark_corpus_imports(normalized_url)`,
  );
}

async function loadExistingFingerprints(client) {
  const liveFingerprints = new Set();
  const importedSourceKeys = new Set();

  const audits = await client.query(`
    SELECT url, created_at, visibility_score
    FROM audits
    WHERE url IS NOT NULL
  `);
  for (const row of audits.rows) {
    const normalizedUrl = normalizeUrl(row.url);
    if (!normalizedUrl) continue;
    liveFingerprints.add(
      fingerprint("audit", normalizedUrl, row.created_at, row.visibility_score),
    );
  }

  const cacheRows = await client.query(`
    SELECT url, created_at, (result->>'visibility_score')::int AS visibility_score
    FROM analysis_cache
    WHERE url IS NOT NULL
      AND result->>'visibility_score' IS NOT NULL
  `);
  for (const row of cacheRows.rows) {
    const normalizedUrl = normalizeUrl(row.url);
    if (!normalizedUrl) continue;
    liveFingerprints.add(
      fingerprint(
        "analysis_cache",
        normalizedUrl,
        row.created_at,
        row.visibility_score,
      ),
    );
  }

  const imported = await client.query(
    `SELECT source_key FROM benchmark_corpus_imports`,
  );
  for (const row of imported.rows) {
    importedSourceKeys.add(String(row.source_key));
  }

  return { liveFingerprints, importedSourceKeys };
}

async function tableExists(client, tableName) {
  const result = await client.query(
    `SELECT EXISTS (
      SELECT 1
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_name = $1
    ) AS exists`,
    [tableName],
  );
  return Boolean(result.rows[0]?.exists);
}

async function main() {
  loadEnv();

  // Avoid inherited global TLS disable; this script manages TLS per-client.
  if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0") {
    process.env.NODE_TLS_REJECT_UNAUTHORIZED = "1";
  }

  const sourceUrl =
    process.env.LEGACY_DATABASE_URL || process.env.OLD_DATABASE_URL;
  const targetUrl = process.env.DATABASE_URL || process.env.NEW_DATABASE_URL;
  const tlsMode = resolveTlsMode();
  const dryRun = process.argv.includes("--dry-run");

  if (!sourceUrl || !targetUrl) {
    console.error("Missing benchmark backfill database URLs.");
    console.error(
      "Set LEGACY_DATABASE_URL (or OLD_DATABASE_URL) and DATABASE_URL (or NEW_DATABASE_URL).",
    );
    process.exit(1);
  }

  const source = new Client(buildPgConfig(sourceUrl, tlsMode));
  const target = new Client(buildPgConfig(targetUrl, tlsMode));

  await source.connect();
  await target.connect();

  try {
    await ensureTargetSchema(target);

    const { liveFingerprints, importedSourceKeys } =
      await loadExistingFingerprints(target);
    const sourceHasAudits = await tableExists(source, "audits");
    const sourceHasCache = await tableExists(source, "analysis_cache");

    let insertedAudits = 0;
    let insertedCache = 0;

    if (sourceHasAudits) {
      const legacyAudits = await source.query(`
        SELECT id, url, created_at, visibility_score, result
        FROM audits
        WHERE url IS NOT NULL
          AND visibility_score IS NOT NULL
      `);

      for (const row of legacyAudits.rows) {
        const normalizedUrl = normalizeUrl(row.url);
        if (!normalizedUrl) continue;
        const sourceKey = `legacy_audit:${row.id}`;
        if (importedSourceKeys.has(sourceKey)) continue;
        if (
          liveFingerprints.has(
            fingerprint(
              "audit",
              normalizedUrl,
              row.created_at,
              row.visibility_score,
            ),
          )
        )
          continue;

        insertedAudits += 1;
        if (dryRun) continue;

        await target.query(
          `INSERT INTO benchmark_corpus_imports
             (source_type, source_key, url, normalized_url, canonical_domain, visibility_score, result, source_created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (source_key) DO NOTHING`,
          [
            "legacy_audit",
            sourceKey,
            row.url,
            normalizedUrl,
            canonicalDomain(normalizedUrl),
            row.visibility_score,
            row.result || null,
            row.created_at || null,
          ],
        );
      }
    }

    if (sourceHasCache) {
      const legacyCache = await source.query(`
        SELECT url, created_at, result
        FROM analysis_cache
        WHERE url IS NOT NULL
          AND result->>'visibility_score' IS NOT NULL
      `);

      for (const row of legacyCache.rows) {
        const normalizedUrl = normalizeUrl(row.url);
        const visibilityScore = Number(
          row.result?.visibility_score ?? row.result?.["visibility_score"],
        );
        if (!normalizedUrl || !Number.isFinite(visibilityScore)) continue;

        const sourceKey = `legacy_analysis_cache:${normalizedUrl}`;
        if (importedSourceKeys.has(sourceKey)) continue;
        if (
          liveFingerprints.has(
            fingerprint(
              "analysis_cache",
              normalizedUrl,
              row.created_at,
              visibilityScore,
            ),
          )
        )
          continue;

        insertedCache += 1;
        if (dryRun) continue;

        await target.query(
          `INSERT INTO benchmark_corpus_imports
             (source_type, source_key, url, normalized_url, canonical_domain, visibility_score, result, source_created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (source_key) DO NOTHING`,
          [
            "legacy_analysis_cache",
            sourceKey,
            row.url,
            normalizedUrl,
            canonicalDomain(normalizedUrl),
            visibilityScore,
            row.result || null,
            row.created_at || null,
          ],
        );
      }
    }

    console.log(
      `Benchmark corpus backfill ${dryRun ? "dry run " : ""}complete (tls mode: ${tlsMode}).`,
    );
    console.log(`  Legacy audit rows queued: ${insertedAudits}`);
    console.log(`  Legacy cache rows queued: ${insertedCache}`);
    console.log(
      `  Total benchmark corpus additions: ${insertedAudits + insertedCache}`,
    );
  } finally {
    await source.end();
    await target.end();
  }
}

main().catch((err) => {
  console.error("Benchmark corpus backfill failed:", err.message);
  process.exit(1);
});
