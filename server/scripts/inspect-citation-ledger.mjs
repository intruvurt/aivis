/**
 * Read-only inspection of the live citation_ledger table.
 * Compares actual columns against the canonical definition in postgresql.ts.
 * Usage: node server/scripts/inspect-citation-ledger.mjs
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import pg from 'pg';

const __dirname = dirname(fileURLToPath(import.meta.url));

// Parse DATABASE_URL from server/.env without loading the whole app
const envText = readFileSync(join(__dirname, '..', '.env'), 'utf8');
const match = envText.match(/^DATABASE_URL\s*=\s*"?([^"\r\n]+)"?/m);
if (!match) {
  console.error('DATABASE_URL not found in server/.env');
  process.exit(1);
}

const EXPECTED = [
  'id', 'scan_id', 'query_id', 'source_id', 'source_type', 'position',
  'mentioned', 'cited', 'context', 'sentiment', 'confidence', 'model',
  'raw_evidence', 'extracted_signal', 'evidence_hash', 'ledger_hash',
  'created_at', 'author_id', 'publisher_id',
];

// Strip sslmode from the URL so the explicit ssl config below wins
const connectionString = match[1].replace(/([?&])sslmode=[^&]*&?/i, '$1').replace(/[?&]$/, '');

const client = new pg.Client({
  connectionString,
  ssl: { rejectUnauthorized: false },
  statement_timeout: 15_000,
});

try {
  await client.connect();

  const { rows: cols } = await client.query(`
    SELECT column_name, data_type, is_nullable
      FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = 'citation_ledger'
     ORDER BY ordinal_position
  `);

  if (cols.length === 0) {
    console.log('TABLE_MISSING: citation_ledger does not exist in public schema');
    process.exit(0);
  }

  console.log('=== ACTUAL citation_ledger columns ===');
  for (const c of cols) {
    console.log(`  ${c.column_name.padEnd(20)} ${c.data_type.padEnd(28)} nullable=${c.is_nullable}`);
  }

  const actual = new Set(cols.map((c) => c.column_name));
  const missing = EXPECTED.filter((c) => !actual.has(c));
  const extra = cols.map((c) => c.column_name).filter((c) => !EXPECTED.includes(c));

  console.log('\n=== DRIFT REPORT ===');
  console.log(missing.length === 0
    ? 'MISSING COLUMNS: none — table matches canonical definition'
    : `MISSING COLUMNS (drift!): ${missing.join(', ')}`);
  console.log(extra.length === 0
    ? 'EXTRA COLUMNS: none'
    : `EXTRA COLUMNS (informational): ${extra.join(', ')}`);

  // Append-only triggers present?
  const { rows: trigs } = await client.query(`
    SELECT tgname FROM pg_trigger
     WHERE tgrelid = 'public.citation_ledger'::regclass AND NOT tgisinternal
  `);
  console.log(`\nTRIGGERS: ${trigs.length ? trigs.map((t) => t.tgname).join(', ') : 'NONE (append-only guard missing!)'}`);

  const { rows: cnt } = await client.query('SELECT COUNT(*)::int AS n FROM citation_ledger');
  console.log(`ROW COUNT: ${cnt[0].n}`);
} finally {
  await client.end();
}
