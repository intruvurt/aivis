import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchSameSiteFollow, fetchSitemap } from '../services/scraper.js';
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

describe('fetchSitemap reads robots.txt Sitemap: lines', () => {
  afterEach(() => vi.unstubAllGlobals());
  const index = '<?xml version="1.0"?><sitemapindex><sitemap><loc>https://www.nike.com/a.xml</loc></sitemap><sitemap><loc>https://www.nike.com/b.xml</loc></sitemap></sitemapindex>';

  it('falls back to a declared sitemap when /sitemap.xml is a 404', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url === 'https://nike.com/sitemap.xml') return redirect('https://www.nike.com/sitemap.xml');
      if (url === 'https://www.nike.com/sitemap.xml') return new Response('<!DOCTYPE html><html>not found</html>', { status: 404 });
      if (url === 'https://www.nike.com/sitemap-v2-pdp-index.xml') return new Response(index, { status: 200 });
      return new Response('', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const r = await fetchSitemap('https://nike.com', ['https://www.nike.com/sitemap-v2-pdp-index.xml']);
    expect(r.present).toBe(true);
    expect(r.source).toBe('robots_directive');
    expect(r.isIndex).toBe(true);
    expect(r.indexCount).toBe(2);
  });

  it('ignores declared sitemaps on other sites and HTML soft-404s', async () => {
    const fetchMock = vi.fn(async () => new Response('<html>home</html>', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await fetchSitemap('https://nike.com', ['https://evil.example/sitemap.xml']);
    expect(r.present).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
