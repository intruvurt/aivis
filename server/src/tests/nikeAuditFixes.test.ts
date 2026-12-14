import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchSameSiteFollow } from '../services/scraper.js';
import { stripBrandDomainArtifacts } from '../services/answerPresenceService.js';

describe('stripBrandDomainArtifacts', () => {
  it('removes domain leftovers from brand names', () => {
    expect(stripBrandDomainArtifacts('Nike com', 'nike.com')).toBe('Nike');
    expect(stripBrandDomainArtifacts('Acme.com', 'acme.com')).toBe('Acme');
    expect(stripBrandDomainArtifacts('www.Acme.io', 'acme.io')).toBe('Acme');
  });

  it('keeps real names that only look like TLDs', () => {
    expect(stripBrandDomainArtifacts('Comcast', 'comcast.com')).toBe('Comcast');
    expect(stripBrandDomainArtifacts('Nike', 'nike.com')).toBe('Nike');
    expect(stripBrandDomainArtifacts('co', 'co.com')).toBe('co');
  });
});

function redirect(location: string, status = 301): Response {
  return new Response(null, { status, headers: { location } });
}

describe('fetchSameSiteFollow', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('follows an apex to www redirect on the same site', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(redirect('https://www.nike.com/robots.txt'))
      .mockResolvedValueOnce(new Response('User-agent: *', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const res = await fetchSameSiteFollow('https://nike.com/robots.txt', {});
    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe('https://www.nike.com/robots.txt');
  });

  it('does not follow a redirect to another site', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(redirect('https://evil.example/robots.txt'));
    vi.stubGlobal('fetch', fetchMock);
    const res = await fetchSameSiteFollow('https://nike.com/robots.txt', {});
    expect(res.status).toBe(301);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not follow a redirect to a private address', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(redirect('http://127.0.0.1/robots.txt'));
    vi.stubGlobal('fetch', fetchMock);
    const res = await fetchSameSiteFollow('https://nike.com/robots.txt', {});
    expect(res.status).toBe(301);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
