/**
 * Smoke Tests, Export Worker
 * Covers: initiate export, poll completion, validate output integrity
 * Worker: ExportWorker, polls every 15s, max 3 concurrent
 */

import { strict as assert } from 'assert';
import {
  CONFIG,
  req,
  getSessionToken,
  assertStatus,
  assertField,
  assertRange,
  pollUntil,
  log,
  runSuite,
} from './harness.js';

// ─── Types ────────────────────────────────────────────────────────────────────

interface ExportInitResponse {
  exportId: string;
  status: 'queued' | 'processing' | 'complete' | 'failed';
  format: string;
  scanId: string;
  estimatedMs: number;
}

interface ExportResult {
  exportId: string;
  status: 'complete' | 'failed';
  format: string;
  downloadUrl: string;
  expiresAt: string;
  sizeBytes: number;
  scanId: string;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

async function getScanIdForExport(token: string): Promise<string> {
  // Get most recent completed scan for the test account
  const res = await req<{ scans: Array<{ scanId: string; status: string }> }>(
    '/api/scans?limit=5&status=complete',
    { token }
  );
  assertStatus(res, 200, 'Get recent scans');
  assert.ok(res.body.scans.length > 0, 'No completed scans found, run scan smoke tests first');
  return res.body.scans[0].scanId;
}

async function initiateExport(
  scanId: string,
  format: 'pdf' | 'json' | 'csv',
  token: string
): Promise<ExportInitResponse> {
  const res = await req<ExportInitResponse>('/api/export', {
    method: 'POST',
    body: { scanId, format },
    token,
    timeoutMs: CONFIG.timeouts.export,
  });
  assertStatus(res, 202, `Export init (${format})`);
  assertField(res.body, 'exportId', 'Export init response');
  return res.body;
}

async function pollExport(exportId: string, token: string): Promise<ExportResult> {
  return pollUntil(
    async () => {
      const res = await req<ExportResult>(`/api/export/${exportId}`, {
        token,
        timeoutMs: CONFIG.timeouts.api,
      });
      assertStatus(res, 200, `Poll export ${exportId}`);
      return res.body;
    },
    (r) => r.status === 'complete' || r.status === 'failed',
    { timeoutMs: CONFIG.timeouts.export, intervalMs: 4000, label: `export:${exportId}` }
  );
}

// ─── Test Cases ───────────────────────────────────────────────────────────────

export async function runExportSmoke(): Promise<void> {
  const token = await getSessionToken();
  const scanId = await getScanIdForExport(token);
  log('EXPORT', `Using scanId: ${scanId}`);

  await runSuite('Export Worker', {
    // ── JSON export, fastest, validates data integrity
    'export:json completes with valid structure': async () => {
      const init = await initiateExport(scanId, 'json', token);
      const result = await pollExport(init.exportId, token);

      assert.equal(result.status, 'complete', `Export failed: ${JSON.stringify(result)}`);
      assert.ok(result.downloadUrl, 'Missing downloadUrl');
      assert.ok(result.sizeBytes > 0, 'Export file is empty (0 bytes)');

      // Fetch the actual exported JSON
      const download = await req<Record<string, unknown>>(result.downloadUrl, {
        timeoutMs: CONFIG.timeouts.export,
      });
      assert.equal(download.status, 200, 'Download URL returned non-200');

      // Validate exported JSON structure
      const exported = download.body;
      assertField(exported, 'scanId' as keyof typeof exported, 'Exported JSON');
      assertField(exported, 'url' as keyof typeof exported, 'Exported JSON');
      assertField(exported, 'compositeScore' as keyof typeof exported, 'Exported JSON');
      assertField(exported, 'findings' as keyof typeof exported, 'Exported JSON');
      assertField(exported, 'citeLedger' as keyof typeof exported, 'Exported JSON');

      log('EXPORT', `JSON export: ${result.sizeBytes} bytes, downloadUrl valid`);
    },

    // ── PDF export, validates file header (real PDF, not corrupted)
    'export:pdf produces valid PDF binary': async () => {
      const init = await initiateExport(scanId, 'pdf', token);
      const result = await pollExport(init.exportId, token);

      assert.equal(result.status, 'complete', `PDF export failed`);
      assert.ok(result.downloadUrl, 'Missing downloadUrl');
      assert.ok(
        result.sizeBytes > 5000,
        `PDF too small (${result.sizeBytes} bytes), likely corrupted`
      );

      // Fetch raw bytes and check PDF magic bytes
      const download = await fetch(result.downloadUrl);
      const buffer = await download.arrayBuffer();
      const bytes = new Uint8Array(buffer);

      // PDF magic: %PDF
      assert.equal(bytes[0], 0x25, 'Not a PDF: missing % byte');
      assert.equal(bytes[1], 0x50, 'Not a PDF: missing P byte');
      assert.equal(bytes[2], 0x44, 'Not a PDF: missing D byte');
      assert.equal(bytes[3], 0x46, 'Not a PDF: missing F byte');

      log('EXPORT', `PDF export: ${result.sizeBytes} bytes, magic bytes valid`);
    },

    // ── CSV export, validates row structure
    'export:csv has header row and at least one data row': async () => {
      const init = await initiateExport(scanId, 'csv', token);
      const result = await pollExport(init.exportId, token);

      assert.equal(result.status, 'complete', 'CSV export failed');

      const download = await req<string>(result.downloadUrl);
      const csv = download.body as string;
      const lines = csv.trim().split('\n');

      assert.ok(lines.length >= 2, `CSV has only ${lines.length} lines, expected header + data`);

      const header = lines[0];
      const expectedColumns = ['category', 'severity', 'score', 'finding'];
      for (const col of expectedColumns) {
        assert.ok(
          header.toLowerCase().includes(col),
          `CSV header missing column: ${col}, got: ${header}`
        );
      }
      log('EXPORT', `CSV: ${lines.length - 1} data rows`);
    },

    // ── Export download URL expires (security)
    'export:downloadUrl has expiry (not permanent)': async () => {
      const init = await initiateExport(scanId, 'json', token);
      const result = await pollExport(init.exportId, token);

      assert.ok(result.expiresAt, 'Missing expiresAt, download URLs must expire');
      const expiresAt = new Date(result.expiresAt);
      const now = new Date();
      assert.ok(expiresAt > now, 'expiresAt is in the past, already expired');

      // Should expire within 24 hours
      const maxExpiry = new Date(now.getTime() + 24 * 60 * 60 * 1000);
      assert.ok(
        expiresAt <= maxExpiry,
        `expiresAt is ${expiresAt.toISOString()}, more than 24h, tighten expiry`
      );
      log('EXPORT', `URL expires: ${result.expiresAt}`);
    },

    // ── ExportWorker concurrency: max 3 concurrent
    'export:concurrent limit, 4th queued not immediately processing': async () => {
      // Fire 4 exports simultaneously
      const exports = await Promise.all([
        initiateExport(scanId, 'json', token),
        initiateExport(scanId, 'json', token),
        initiateExport(scanId, 'json', token),
        initiateExport(scanId, 'json', token),
      ]);

      // At least one should be queued (not immediately processing)
      // ExportWorker allows max 3 concurrent per logs
      const statuses = exports.map((e) => e.status);
      log('EXPORT', `4 concurrent exports: statuses=${statuses.join(', ')}`);

      const queuedCount = statuses.filter((s) => s === 'queued').length;
      assert.ok(
        queuedCount >= 1,
        'All 4 exports immediately processing, concurrency limit not enforced'
      );
    },

    // ── Export without auth returns 401
    'export:unauthenticated request returns 401': async () => {
      const res = await req('/api/export', {
        method: 'POST',
        body: { scanId, format: 'json' },
        // no token
      });
      assertStatus(res, 401, 'Unauthenticated export');
    },

    // ── Export for scan belonging to different user returns 403
    'export:cross-user scan access returns 403': async () => {
      // Use a known scan ID that belongs to a different user (seed this in test data)
      const foreignScanId = process.env.FOREIGN_SCAN_ID;
      if (!foreignScanId) {
        log('EXPORT', 'Skipping cross-user test, FOREIGN_SCAN_ID not set');
        return;
      }

      const res = await req('/api/export', {
        method: 'POST',
        body: { scanId: foreignScanId, format: 'json' },
        token,
      });
      assertStatus(res, 403, 'Cross-user export access');
    },
  });
}
