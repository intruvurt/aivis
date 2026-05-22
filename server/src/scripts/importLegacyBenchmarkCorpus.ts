import fs from 'node:fs/promises';
import path from 'node:path';
import { importLegacyBenchmarkRow } from '../services/legacyBenchmarkService.js';

interface LegacyAuditFileRow {
  legacyId: string;
  sourceKey?: string;
  url: string;
  normalizedUrl?: string;
  canonicalDomain?: string;
  visibilityScore?: number;
  originalAuditDate?: string;
  category?: string;
  vertical?: string;
  commonIssues?: string[];
  result: Record<string, unknown>;
}

function normalizeUrl(url: string): string {
  const value = url.trim().toLowerCase();
  return value.endsWith('/') ? value.slice(0, -1) : value;
}

async function main(): Promise<void> {
  const inputPath = process.argv[2];
  if (!inputPath) {
    throw new Error('Usage: tsx src/scripts/importLegacyBenchmarkCorpus.ts <path-to-json-array>');
  }

  const absolutePath = path.resolve(process.cwd(), inputPath);
  const raw = await fs.readFile(absolutePath, 'utf-8');
  const rows = JSON.parse(raw) as LegacyAuditFileRow[];

  let imported = 0;
  for (const row of rows) {
    await importLegacyBenchmarkRow({
      sourceType: 'legacy_system_import',
      sourceKey: row.sourceKey || `legacy-${row.legacyId}`,
      url: row.url,
      normalizedUrl: row.normalizedUrl || normalizeUrl(row.url),
      canonicalDomain: row.canonicalDomain || null,
      visibilityScore: typeof row.visibilityScore === 'number' ? row.visibilityScore : null,
      originalAuditDate: row.originalAuditDate || null,
      result: row.result,
      legacyMetadata: {
        legacyId: row.legacyId,
        evidenceFidelity: 'historical',
        validationState: 'imported',
        benchmarkEligible: true,
        category: row.category,
        vertical: row.vertical,
        commonIssues: row.commonIssues || [],
      },
    });
    imported += 1;
  }

  // eslint-disable-next-line no-console
  console.log(`[legacy-benchmark-import] Upserted ${imported} rows from ${absolutePath}`);
}

main().catch((error) => {
  // eslint-disable-next-line no-console
  console.error('[legacy-benchmark-import] failed:', error instanceof Error ? error.message : error);
  process.exit(1);
});
