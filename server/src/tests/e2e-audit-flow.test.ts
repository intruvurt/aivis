/**
 * E2E Test Suite: Complete Audit Flow
 * Tests: URL input → scraping → metadata extraction → SSE streaming → response
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import fetch from 'node-fetch';

const API_URL = 'http://localhost:3001';

async function isServerReachable(): Promise<boolean> {
  try {
    await fetch(`${API_URL}/health`, { method: 'GET' });
    return true;
  } catch {
    return false;
  }
}

const HAS_SERVER = await isServerReachable();
const TEST_URLS = [
  'https://example.com',
  'https://google.com',
  'https://github.com',
];

interface AuditJob {
  jobId: string;
  status: string;
  stage?: string;
  progress?: number;
  artifacts?: {
    robots?: { present?: boolean; fetched?: boolean };
    structuredData?: { itemCount?: number };
    evidence?: { count?: number };
    title?: string;
  };
}

describe.skipIf(!HAS_SERVER)('E2E: Complete Audit Flow', () => {
  let authToken: string;

  beforeAll(async () => {
    // Get auth token
    const loginRes = await fetch(`${API_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'test@example.com',
        password: 'test123',
      }),
    });
    const loginData = await loginRes.json() as { token?: string };
    authToken = loginData.token || '';
  });

  describe('Test Suite 1: URL Input & Audit Initiation', () => {
    it('should accept valid URLs', async () => {
      for (const url of TEST_URLS) {
        const res = await fetch(`${API_URL}/api/analyze`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`,
          },
          body: JSON.stringify({ url }),
        });

        expect(res.status).toBe(202); // Queued
        const data = await res.json() as AuditJob;
        expect(data.jobId).toBeTruthy();
        expect(data.status).toBe('queued');
      }
    });

    it('should reject invalid URLs', async () => {
      const invalidUrls = ['not-a-url', 'ftp://invalid', 'javascript:alert(1)'];

      for (const url of invalidUrls) {
        const res = await fetch(`${API_URL}/api/analyze`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${authToken}`,
          },
          body: JSON.stringify({ url }),
        });

        expect([400, 422]).toContain(res.status);
      }
    });
  });

  describe('Test Suite 2: SSE Metadata Streaming', () => {
    it('should stream robots.txt detection', async () => {
      const initRes = await fetch(`${API_URL}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify({ url: 'https://example.com' }),
      });

      const { jobId } = await initRes.json() as { jobId: string };

      // Poll status endpoint for robots data
      let robotsDetected = false;
      for (let i = 0; i < 30; i++) {
        const statusRes = await fetch(
          `${API_URL}/api/queue/audit/status/${jobId}`,
          {
            headers: { 'Authorization': `Bearer ${authToken}` },
          }
        );

        const status = await statusRes.json() as AuditJob;

        if (status.artifacts?.robots?.fetched !== undefined) {
          robotsDetected = true;
          console.log(`✓ robots.txt detection: ${status.artifacts.robots.present ? 'PRESENT' : 'MISSING'}`);
          break;
        }

        await new Promise(r => setTimeout(r, 1000));
      }

      expect(robotsDetected).toBe(true);
    });

    it('should stream schema/structured data detection', async () => {
      const initRes = await fetch(`${API_URL}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify({ url: 'https://example.com' }),
      });

      const { jobId } = await initRes.json() as { jobId: string };

      // Poll status endpoint for schema data
      let schemaDetected = false;
      for (let i = 0; i < 30; i++) {
        const statusRes = await fetch(
          `${API_URL}/api/queue/audit/status/${jobId}`,
          {
            headers: { 'Authorization': `Bearer ${authToken}` },
          }
        );

        const status = await statusRes.json() as AuditJob;

        if (status.artifacts?.structuredData?.itemCount !== undefined) {
          schemaDetected = true;
          console.log(`✓ schema detection: ${status.artifacts.structuredData.itemCount} items found`);
          break;
        }

        await new Promise(r => setTimeout(r, 1000));
      }

      expect(schemaDetected).toBe(true);
    });

    it('should stream evidence/citations detection', async () => {
      const initRes = await fetch(`${API_URL}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify({ url: 'https://example.com' }),
      });

      const { jobId } = await initRes.json() as { jobId: string };

      // Poll status endpoint for evidence data
      let evidenceDetected = false;
      for (let i = 0; i < 40; i++) {
        const statusRes = await fetch(
          `${API_URL}/api/queue/audit/status/${jobId}`,
          {
            headers: { 'Authorization': `Bearer ${authToken}` },
          }
        );

        const status = await statusRes.json() as AuditJob;

        if (status.artifacts?.evidence?.count !== undefined) {
          evidenceDetected = true;
          console.log(`✓ evidence/citations: ${status.artifacts.evidence.count} items found`);
          break;
        }

        await new Promise(r => setTimeout(r, 1000));
      }

      expect(evidenceDetected).toBe(true);
    });
  });

  describe('Test Suite 3: Metric Card Display Logic', () => {
    it('should show TITLE when present', async () => {
      const initRes = await fetch(`${API_URL}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify({ url: 'https://example.com' }),
      });

      const { jobId } = await initRes.json() as { jobId: string };

      for (let i = 0; i < 20; i++) {
        const statusRes = await fetch(
          `${API_URL}/api/queue/audit/status/${jobId}`,
          {
            headers: { 'Authorization': `Bearer ${authToken}` },
          }
        );

        const status = await statusRes.json() as AuditJob;

        if (status.artifacts?.title) {
          console.log(`✓ TITLE Card: "${status.artifacts.title}"`);
          expect(status.artifacts.title.length).toBeGreaterThan(0);
          return;
        }

        await new Promise(r => setTimeout(r, 1000));
      }

      throw new Error('Title not detected within timeout');
    });

    it('should show ROBOTS status (Present/Missing)', async () => {
      const initRes = await fetch(`${API_URL}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify({ url: 'https://example.com' }),
      });

      const { jobId } = await initRes.json() as { jobId: string };

      for (let i = 0; i < 20; i++) {
        const statusRes = await fetch(
          `${API_URL}/api/queue/audit/status/${jobId}`,
          {
            headers: { 'Authorization': `Bearer ${authToken}` },
          }
        );

        const status = await statusRes.json() as AuditJob;

        if (status.artifacts?.robots?.present !== undefined) {
          const robotsStatus = status.artifacts.robots.present ? 'Present' : 'Missing';
          console.log(`✓ ROBOTS Card: ${robotsStatus}`);
          expect([true, false]).toContain(status.artifacts.robots.present);
          return;
        }

        await new Promise(r => setTimeout(r, 1000));
      }

      throw new Error('Robots data not detected within timeout');
    });

    it('should show SCHEMAS count', async () => {
      const initRes = await fetch(`${API_URL}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify({ url: 'https://example.com' }),
      });

      const { jobId } = await initRes.json() as { jobId: string };

      for (let i = 0; i < 30; i++) {
        const statusRes = await fetch(
          `${API_URL}/api/queue/audit/status/${jobId}`,
          {
            headers: { 'Authorization': `Bearer ${authToken}` },
          }
        );

        const status = await statusRes.json() as AuditJob;

        if (status.artifacts?.structuredData?.itemCount !== undefined) {
          console.log(`✓ SCHEMAS Card: ${status.artifacts.structuredData.itemCount} schemas`);
          expect(typeof status.artifacts.structuredData.itemCount).toBe('number');
          return;
        }

        await new Promise(r => setTimeout(r, 1000));
      }

      throw new Error('Schema count not detected within timeout');
    });

    it('should show CITES count', async () => {
      const initRes = await fetch(`${API_URL}/api/analyze`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${authToken}`,
        },
        body: JSON.stringify({ url: 'https://example.com' }),
      });

      const { jobId } = await initRes.json() as { jobId: string };

      for (let i = 0; i < 40; i++) {
        const statusRes = await fetch(
          `${API_URL}/api/queue/audit/status/${jobId}`,
          {
            headers: { 'Authorization': `Bearer ${authToken}` },
          }
        );

        const status = await statusRes.json() as AuditJob;

        if (status.artifacts?.evidence?.count !== undefined) {
          console.log(`✓ CITES Card: ${status.artifacts.evidence.count} citations`);
          expect(typeof status.artifacts.evidence.count).toBe('number');
          return;
        }

        await new Promise(r => setTimeout(r, 1000));
      }

      throw new Error('Evidence count not detected within timeout');
    });
  });
});
