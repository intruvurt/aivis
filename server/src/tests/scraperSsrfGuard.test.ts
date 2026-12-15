/**
 * REMEDIATION_PLAN PR-P2-07: the scraper's own SSRF guard used to run only
 * when NODE_ENV=production and only checked the hostname string. It now runs
 * in every environment and resolves DNS, so private targets are refused before
 * any fetch or browser launch.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const fetchSpy = vi.spyOn(globalThis, 'fetch');

const { scrapeWebsite } = await import('../services/scraper.js');

describe('scrapeWebsite SSRF guard', () => {
  const savedEnv = process.env.NODE_ENV;
  const savedBypass = process.env.ALLOW_PRIVATE_ANALYZE_TARGETS;
  afterEach(() => {
    process.env.NODE_ENV = savedEnv;
    if (savedBypass === undefined) delete process.env.ALLOW_PRIVATE_ANALYZE_TARGETS;
    else process.env.ALLOW_PRIVATE_ANALYZE_TARGETS = savedBypass;
    fetchSpy.mockClear();
  });

  it.each([
    'http://127.0.0.1/',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/admin',
    'http://[::1]/',
    'http://localhost:3000/',
  ])('refuses %s outside production too', async (url) => {
    process.env.NODE_ENV = 'development';
    delete process.env.ALLOW_PRIVATE_ANALYZE_TARGETS;
    await expect(scrapeWebsite(url, { ignoreCache: true } as any)).rejects.toThrow(/Blocked URL/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refuses private targets in production even with the dev bypass set', async () => {
    process.env.NODE_ENV = 'production';
    process.env.ALLOW_PRIVATE_ANALYZE_TARGETS = 'true';
    await expect(scrapeWebsite('http://127.0.0.1/', { ignoreCache: true } as any)).rejects.toThrow(/Blocked URL/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
