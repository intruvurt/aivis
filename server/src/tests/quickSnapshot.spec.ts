import { beforeEach, describe, expect, it, vi } from 'vitest';

const mockState = vi.hoisted(() => ({
  scrapeWebsite: vi.fn(),
  extractEvidenceFromScrapedData: vi.fn(),
  generateQueries: vi.fn(),
  testMultipleQueries: vi.fn(),
  calculateCitationSummary: vi.fn(),
  reserveUsage: vi.fn(),
  commitUsage: vi.fn(),
  releaseUsage: vi.fn(),
  recordEvidenceLedger: vi.fn(),
  cacheGet: vi.fn(),
  cacheSet: vi.fn(),
  isSafeExternalUrl: vi.fn(),
}));

vi.mock('../services/scraper.js', () => ({
  scrapeWebsite: (...args: unknown[]) => mockState.scrapeWebsite(...args),
}));

vi.mock('../services/audit/evidenceLedger.js', () => ({
  extractEvidenceFromScrapedData: (...args: unknown[]) => mockState.extractEvidenceFromScrapedData(...args),
}));

vi.mock('../services/queryGenerator.js', () => ({
  generateQueries: (...args: unknown[]) => mockState.generateQueries(...args),
}));

vi.mock('../services/citationTester.js', () => ({
  testMultipleQueries: (...args: unknown[]) => mockState.testMultipleQueries(...args),
  calculateCitationSummary: (...args: unknown[]) => mockState.calculateCitationSummary(...args),
}));

vi.mock('../services/usageLedger.js', () => ({
  reserveUsage: (...args: unknown[]) => mockState.reserveUsage(...args),
  commitUsage: (...args: unknown[]) => mockState.commitUsage(...args),
  releaseUsage: (...args: unknown[]) => mockState.releaseUsage(...args),
}));

vi.mock('../services/deepAnalysisClient.js', () => ({
  recordEvidenceLedger: (...args: unknown[]) => mockState.recordEvidenceLedger(...args),
}));

vi.mock('../services/cacheService.js', () => ({
  AnalysisCacheService: {
    get: (...args: unknown[]) => mockState.cacheGet(...args),
    set: (...args: unknown[]) => mockState.cacheSet(...args),
  },
}));

vi.mock('../middleware/securityMiddleware.js', () => ({
  isSafeExternalUrl: (...args: unknown[]) => mockState.isSafeExternalUrl(...args),
}));

async function loadWithEnv(env: Record<string, string | undefined>) {
  vi.resetModules();
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  return import('../services/quickSnapshot/quickSnapshot.service.js');
}

describe('QuickSnapshot service smoke', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockState.scrapeWebsite.mockResolvedValue({
      url: 'https://example.com',
      data: { title: 'Example', meta: { ogSiteName: 'Example' }, questionH2Count: 0 },
    });
    mockState.extractEvidenceFromScrapedData.mockImplementation((scanId: string, sd: any) => ({
      auditRunId: scanId,
      url: sd.url,
      items: [],
      contradictions: [],
      extractedAt: new Date().toISOString(),
    }));
    mockState.generateQueries.mockResolvedValue({ queries: ['what is example'] });
    mockState.testMultipleQueries.mockResolvedValue([
      { query: 'what is example', results: [], tested_at: new Date().toISOString() },
    ]);
    mockState.calculateCitationSummary.mockReturnValue({ mention_rate: 0 });
    mockState.reserveUsage.mockResolvedValue({ id: 'res-1' });
    mockState.commitUsage.mockResolvedValue({ userId: 'u', units: 1 });
    mockState.releaseUsage.mockResolvedValue(null);
    mockState.recordEvidenceLedger.mockResolvedValue(null);
    mockState.cacheGet.mockResolvedValue(null);
    mockState.cacheSet.mockResolvedValue(null);
    mockState.isSafeExternalUrl.mockReturnValue(true);
  });

  it('happy path reserves and commits usage and returns snapshot', async () => {
    const svcModule = await loadWithEnv({ QUICK_SNAPSHOT_TIMEOUT_MS: '20000' });
    const { runQuickSnapshot } = svcModule;

    const res = await runQuickSnapshot({ url: 'https://example.com', userId: 'u1' });

    expect(res.degraded).toBe(false);
    expect(res.scan_id).toMatch(/^scan_/);
    expect(res.traceability).toBeDefined();
    expect(mockState.reserveUsage).toHaveBeenCalledTimes(1);
    expect(mockState.commitUsage).toHaveBeenCalledTimes(1);
    expect(mockState.releaseUsage).not.toHaveBeenCalled();
  });

  it('unsafe url returns error and does not reserve usage', async () => {
    mockState.isSafeExternalUrl.mockReturnValue(false);
    const svcModule = await loadWithEnv({ QUICK_SNAPSHOT_TIMEOUT_MS: '20000' });
    const { runQuickSnapshot } = svcModule;

    await expect(runQuickSnapshot({ url: 'javascript:alert(1)' } as any)).rejects.toThrow('unsafe_url');
    expect(mockState.reserveUsage).not.toHaveBeenCalled();
  });

  it('timeout path releases usage and returns degraded snapshot', async () => {
    mockState.testMultipleQueries.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve([{ query: 'slow', results: [], tested_at: new Date().toISOString() }]), 500)),
    );
    const svcModule = await loadWithEnv({ QUICK_SNAPSHOT_TIMEOUT_MS: '100' });
    const { runQuickSnapshot } = svcModule;

    const res = await runQuickSnapshot({ url: 'https://slow.example', userId: 'u2' });

    expect(res.degraded).toBe(true);
    expect(mockState.reserveUsage).toHaveBeenCalledTimes(1);
    expect(mockState.releaseUsage).toHaveBeenCalledTimes(1);
  });
});
